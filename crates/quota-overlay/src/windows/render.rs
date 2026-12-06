use crate::physics::RainParticle;
use base64::Engine;
use quota_core::models::{CatalogItem, ComponentVisibilityConfig};
use std::collections::HashMap;
use std::path::PathBuf;
use tiny_skia::{
    ClipMask, Color, FillRule, FilterQuality, Paint, PathBuilder, Pixmap, PixmapPaint, Rect,
    Stroke, Transform,
};
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject,
    AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION,
    DIB_RGB_COLORS,
};
use windows::Win32::UI::WindowsAndMessaging::{UpdateLayeredWindow, ULW_ALPHA};

pub struct WinSpriteCache {
    items_dir: PathBuf,
    cache: HashMap<String, Option<Pixmap>>,
}

impl WinSpriteCache {
    pub fn new(items_dir: PathBuf) -> Self {
        Self {
            items_dir,
            cache: HashMap::new(),
        }
    }

    pub fn clear(&mut self) {
        self.cache.clear();
    }

    fn decode_rgba_to_pixmap(bytes: &[u8], size: u32) -> Option<Pixmap> {
        let img = image::load_from_memory(bytes).ok()?;
        let resized = img.resize(size, size, image::imageops::FilterType::Triangle);
        let rgba = resized.to_rgba8();
        let mut pixmap = Pixmap::new(size.max(1), size.max(1))?;
        let ox = (size.saturating_sub(rgba.width())) / 2;
        let oy = (size.saturating_sub(rgba.height())) / 2;
        let data = pixmap.data_mut();
        for y in 0..rgba.height() {
            for x in 0..rgba.width() {
                let p = rgba.get_pixel(x, y);
                let a = p[3] as u32;
                let r = (p[0] as u32 * a + 127) / 255;
                let g = (p[1] as u32 * a + 127) / 255;
                let b = (p[2] as u32 * a + 127) / 255;
                let idx = (((y + oy) * size + (x + ox)) * 4) as usize;
                if idx + 3 < data.len() {
                    data[idx] = r as u8;
                    data[idx + 1] = g as u8;
                    data[idx + 2] = b as u8;
                    data[idx + 3] = a as u8;
                }
            }
        }
        Some(pixmap)
    }

    pub fn get_pixmap(&mut self, item: &CatalogItem, size: u32) -> Option<&Pixmap> {
        let size = size.max(1);
        if let Some(stamp_url) = item.stamp_data_url.as_deref() {
            if stamp_url.starts_with("data:image/") {
                let key = format!("stamp:{}:{}:{}", item.id, stamp_url.len(), size);
                if !self.cache.contains_key(&key) {
                    let pm = stamp_url
                        .split_once(',')
                        .and_then(|(_, b64)| {
                            base64::engine::general_purpose::STANDARD.decode(b64).ok()
                        })
                        .and_then(|raw| Self::decode_rgba_to_pixmap(&raw, size));
                    self.cache.insert(key.clone(), pm);
                }
                return self.cache.get(&key).and_then(|o| o.as_ref());
            }
        }

        let item_id = item
            .svg_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or(if item.id.is_empty() {
                "pho-viet"
            } else {
                item.id.as_str()
            });
        let key = format!("png:{item_id}:{size}");
        if !self.cache.contains_key(&key) {
            let mut png_path = self.items_dir.join(format!("{item_id}.png"));
            if !png_path.is_file() {
                png_path = self.items_dir.join("pho-viet.png");
            }
            let pm = std::fs::read(&png_path)
                .ok()
                .and_then(|raw| Self::decode_rgba_to_pixmap(&raw, size));
            self.cache.insert(key.clone(), pm);
        }
        self.cache.get(&key).and_then(|o| o.as_ref())
    }
}

fn color_hex(r: u8, g: u8, b: u8, alpha: f32) -> Color {
    Color::from_rgba(
        r as f32 / 255.0,
        g as f32 / 255.0,
        b as f32 / 255.0,
        alpha.clamp(0.0, 1.0),
    )
    .unwrap_or(Color::TRANSPARENT)
}

fn rounded_rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<tiny_skia::Path> {
    let r = r.min(w * 0.5).min(h * 0.5);
    let k = r * 0.552_284_8;
    let mut pb = PathBuilder::new();
    pb.move_to(x + r, y);
    pb.line_to(x + w - r, y);
    pb.cubic_to(x + w - r + k, y, x + w, y + r - k, x + w, y + r);
    pb.line_to(x + w, y + h - r);
    pb.cubic_to(x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h);
    pb.line_to(x + r, y + h);
    pb.cubic_to(x + r - k, y + h, x, y + h - r + k, x, y + h - r);
    pb.line_to(x, y + r);
    pb.cubic_to(x, y + r - k, x + r - k, y, x + r, y);
    pb.close();
    pb.finish()
}

/// Compact 3x5 pixel glyph bitmap for badge text (`+`, `x`, `0`..`9`).
fn glyph_rows(ch: char) -> [u8; 5] {
    match ch {
        '+' => [0b000, 0b010, 0b111, 0b010, 0b000],
        'x' | 'X' => [0b000, 0b101, 0b010, 0b101, 0b000],
        '0' => [0b111, 0b101, 0b101, 0b101, 0b111],
        '1' => [0b010, 0b110, 0b010, 0b010, 0b111],
        '2' => [0b111, 0b001, 0b111, 0b100, 0b111],
        '3' => [0b111, 0b001, 0b111, 0b001, 0b111],
        '4' => [0b101, 0b101, 0b111, 0b001, 0b001],
        '5' => [0b111, 0b100, 0b111, 0b001, 0b111],
        '6' => [0b111, 0b100, 0b111, 0b101, 0b111],
        '7' => [0b111, 0b001, 0b010, 0b010, 0b010],
        '8' => [0b111, 0b101, 0b111, 0b101, 0b111],
        '9' => [0b111, 0b101, 0b111, 0b001, 0b111],
        _ => [0; 5],
    }
}

fn draw_pixel_text(
    pixmap: &mut Pixmap,
    text: &str,
    start_x: f32,
    start_y: f32,
    scale: f32,
    color: Color,
    transform: Transform,
) {
    let mut paint = Paint::default();
    paint.set_color(color);
    let mut cursor_x = start_x;
    for ch in text.chars() {
        let rows = glyph_rows(ch);
        for (ry, row) in rows.iter().enumerate() {
            for rx in 0..3 {
                if (row & (1 << (2 - rx))) != 0 {
                    if let Some(rect) = Rect::from_xywh(
                        cursor_x + rx as f32 * scale,
                        start_y + ry as f32 * scale,
                        scale,
                        scale,
                    ) {
                        pixmap.fill_rect(rect, &paint, transform, None);
                    }
                }
            }
        }
        cursor_x += 4.0 * scale;
    }
}

#[allow(clippy::too_many_arguments)]
pub fn render_icon_pixmap(
    sprites: &mut WinSpriteCache,
    item: &CatalogItem,
    comps: &ComponentVisibilityConfig,
    show_count_badge_global: bool,
    art_size: u32,
    win_size: u32,
    opacity: f32,
    fill_ratio: f32,
    count: u64,
    hovered_or_dragging: bool,
    pulsing: bool,
    reduced_fx: bool,
) -> Option<Pixmap> {
    let mut pixmap = Pixmap::new(win_size.max(1), win_size.max(1))?;
    let cx = win_size as f32 / 2.0;
    let cy = win_size as f32 / 2.0;
    let scale = if pulsing && !reduced_fx { 1.12 } else { 1.0 };
    let art_f = art_size as f32;
    let half = art_f / 2.0;

    let base_xf = Transform::from_translate(cx, cy).pre_scale(scale, scale);

    if comps.show_hover_ring && hovered_or_dragging {
        if let Some(circle) = PathBuilder::from_circle(0.0, 0.0, half + 3.0) {
            let mut fill_p = Paint::default();
            fill_p.anti_alias = true;
            fill_p.set_color(color_hex(0xFF, 0xFC, 0xF5, 0.16 * opacity));
            pixmap.fill_path(&circle, &fill_p, FillRule::Winding, base_xf, None);

            let mut stroke_p = Paint::default();
            stroke_p.anti_alias = true;
            stroke_p.set_color(color_hex(0xE5, 0xB3, 0x3A, 0.92 * opacity));
            let stroke = Stroke {
                width: 2.0,
                ..Stroke::default()
            };
            pixmap.stroke_path(&circle, &stroke_p, &stroke, base_xf, None);
        }
    }

    if let Some(sprite) = sprites.get_pixmap(item, art_size) {
        let sprite_xf = base_xf.pre_translate(-half, -half);
        if comps.show_faded_base {
            let paint = PixmapPaint {
                opacity: 0.24 * opacity,
                quality: FilterQuality::Bilinear,
                ..PixmapPaint::default()
            };
            pixmap.draw_pixmap(0, 0, sprite.as_ref(), &paint, sprite_xf, None);
        }

        let clip_h = art_f * fill_ratio.clamp(0.0, 0.9999);
        if clip_h > 0.5 {
            if let Some(mut mask) = ClipMask::new() {
                if let Some(rect) = Rect::from_xywh(-half, half - clip_h, art_f, clip_h) {
                    let clip_path = PathBuilder::from_rect(rect);
                    mask.set_path(
                        win_size,
                        win_size,
                        &clip_path,
                        FillRule::Winding,
                        true,
                    );
                    // Transform the clip rect manually into window coordinates
                    let top_left = Rect::from_xywh(
                        cx - half * scale,
                        cy + (half - clip_h) * scale,
                        art_f * scale,
                        clip_h * scale,
                    );
                    if let Some(tr) = top_left {
                        let tp = PathBuilder::from_rect(tr);
                        mask.set_path(win_size, win_size, &tp, FillRule::Winding, true);
                    }
                    let paint = PixmapPaint {
                        opacity,
                        quality: FilterQuality::Bilinear,
                        ..PixmapPaint::default()
                    };
                    pixmap.draw_pixmap(0, 0, sprite.as_ref(), &paint, sprite_xf, Some(&mask));
                }
            }
        } else if !comps.show_faded_base {
            let paint = PixmapPaint {
                opacity: 0.35 * opacity,
                quality: FilterQuality::Bilinear,
                ..PixmapPaint::default()
            };
            pixmap.draw_pixmap(0, 0, sprite.as_ref(), &paint, sprite_xf, None);
        }
    }

    if comps.show_count_badge && show_count_badge_global && count > 0 {
        let txt = format!("+{count}");
        let px_scale = 1.6_f32;
        let text_w = (txt.len() as f32 * 4.0 - 1.0) * px_scale;
        let bw = (text_w + 8.0).max(20.0);
        let bh = 16.0_f32;
        let bx = win_size as f32 - bw - 2.0;
        let by = 2.0_f32;

        if let Some(path) = rounded_rect_path(bx, by, bw, bh, 6.0) {
            let mut fill_p = Paint::default();
            fill_p.anti_alias = true;
            fill_p.set_color(color_hex(0xF7, 0xDA, 0x7E, 0.98 * opacity));
            pixmap.fill_path(&path, &fill_p, FillRule::Winding, Transform::identity(), None);

            let mut stroke_p = Paint::default();
            stroke_p.anti_alias = true;
            stroke_p.set_color(color_hex(0x24, 0x1C, 0x14, 0.98 * opacity));
            let stroke = Stroke {
                width: 1.6,
                ..Stroke::default()
            };
            pixmap.stroke_path(&path, &stroke_p, &stroke, Transform::identity(), None);
        }
        draw_pixel_text(
            &mut pixmap,
            &txt,
            bx + (bw - text_w) * 0.5,
            by + (bh - 5.0 * px_scale) * 0.5,
            px_scale,
            color_hex(0x24, 0x1C, 0x14, opacity),
            Transform::identity(),
        );
    }

    Some(pixmap)
}

pub fn render_rain_pixmap(
    sprites: &mut WinSpriteCache,
    particles: &[RainParticle],
    width: u32,
    height: u32,
) -> Option<Pixmap> {
    let mut pixmap = Pixmap::new(width.max(1), height.max(1))?;

    for p in particles {
        let alpha = p.alpha as f32;
        let r = p.radius as f32;
        let xf = Transform::from_translate(p.x as f32, p.y as f32)
            .pre_rotate(p.angle.to_degrees() as f32);

        if p.batch_count > 1 {
            if let Some(card) = rounded_rect_path(-r, -r, r * 2.0, r * 2.0, 9.0) {
                let mut fill_p = Paint::default();
                fill_p.anti_alias = true;
                fill_p.set_color(color_hex(0xF7, 0xDA, 0x7E, alpha));
                pixmap.fill_path(&card, &fill_p, FillRule::Winding, xf, None);

                let mut stroke_p = Paint::default();
                stroke_p.anti_alias = true;
                stroke_p.set_color(color_hex(0x24, 0x1C, 0x14, alpha));
                let stroke = Stroke {
                    width: 2.4,
                    ..Stroke::default()
                };
                pixmap.stroke_path(&card, &stroke_p, &stroke, xf, None);
            }
        }

        let surf_sz = ((r * 1.85) as u32).max(8);
        if let Some(sprite) = sprites.get_pixmap(&p.item, surf_sz) {
            let paint = PixmapPaint {
                opacity: alpha,
                quality: FilterQuality::Bilinear,
                ..PixmapPaint::default()
            };
            let s_xf = xf.pre_translate(-(surf_sz as f32) * 0.5, -(surf_sz as f32) * 0.5);
            pixmap.draw_pixmap(0, 0, sprite.as_ref(), &paint, s_xf, None);
        }

        if p.batch_count > 1 {
            let badge = format!("x{}", p.batch_count);
            let px_scale = 1.5_f32;
            let text_w = (badge.len() as f32 * 4.0 - 1.0) * px_scale;
            let bw = text_w + 8.0;
            let bh = 15.0_f32;
            let bx = r - bw + 3.0;
            let by = r - bh + 3.0;
            if let Some(bp) = rounded_rect_path(bx, by, bw, bh, 5.0) {
                let mut fill_p = Paint::default();
                fill_p.anti_alias = true;
                fill_p.set_color(color_hex(0xE5, 0xB3, 0x3A, alpha));
                pixmap.fill_path(&bp, &fill_p, FillRule::Winding, xf, None);

                let mut stroke_p = Paint::default();
                stroke_p.anti_alias = true;
                stroke_p.set_color(color_hex(0x24, 0x1C, 0x14, alpha));
                let stroke = Stroke {
                    width: 1.5,
                    ..Stroke::default()
                };
                pixmap.stroke_path(&bp, &stroke_p, &stroke, xf, None);
            }
            draw_pixel_text(
                &mut pixmap,
                &badge,
                bx + (bw - text_w) * 0.5,
                by + (bh - 5.0 * px_scale) * 0.5,
                px_scale,
                color_hex(0x24, 0x1C, 0x14, alpha),
                xf,
            );
        }
    }

    Some(pixmap)
}

/// Uploads a premultiplied RGBA `tiny_skia::Pixmap` to a Win32 `WS_EX_LAYERED` window
/// using premultiplied BGRA `AC_SRC_ALPHA` via `UpdateLayeredWindow`.
pub fn present_pixmap_to_layered_window(hwnd: HWND, pixmap: &Pixmap, x: i32, y: i32) {
    let w = pixmap.width() as i32;
    let h = pixmap.height() as i32;
    if w <= 0 || h <= 0 {
        return;
    }

    unsafe {
        let screen_dc = GetDC(None);
        let mem_dc = CreateCompatibleDC(Some(screen_dc));

        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h, // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bits_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
        let Ok(hbmp) = CreateDIBSection(
            Some(screen_dc),
            &bmi,
            DIB_RGB_COLORS,
            &mut bits_ptr,
            None,
            0,
        ) else {
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(None, screen_dc);
            return;
        };

        if !bits_ptr.is_null() {
            let src = pixmap.data();
            let dst = std::slice::from_raw_parts_mut(bits_ptr as *mut u8, src.len());
            for (s, d) in src.chunks_exact(4).zip(dst.chunks_exact_mut(4)) {
                // tiny-skia premultiplied RGBA -> Win32 premultiplied BGRA
                d[0] = s[2];
                d[1] = s[1];
                d[2] = s[0];
                d[3] = s[3];
            }
        }

        let old_obj = SelectObject(mem_dc, hbmp.into());
        let dst_pt = POINT { x, y };
        let size = SIZE { cx: w, cy: h };
        let src_pt = POINT { x: 0, y: 0 };
        let blend = BLENDFUNCTION {
            BlendOp: AC_SRC_OVER as u8,
            BlendFlags: 0,
            SourceConstantAlpha: 255,
            AlphaFormat: AC_SRC_ALPHA as u8,
        };

        let _ = UpdateLayeredWindow(
            hwnd,
            Some(screen_dc),
            Some(&dst_pt),
            Some(&size),
            Some(mem_dc),
            Some(&src_pt),
            COLORREF(0),
            Some(&blend),
            ULW_ALPHA,
        );

        let _ = SelectObject(mem_dc, old_obj);
        let _ = DeleteObject(hbmp.into());
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);
    }
}

use base64::Engine;
use gtk::cairo::{Context, Format, ImageSurface};
use gtk::gdk::prelude::GdkContextExt;
use gtk::gdk_pixbuf::prelude::PixbufLoaderExt;
use gtk::gdk_pixbuf::{InterpType, Pixbuf, PixbufLoader};
use quota_core::models::CatalogItem;
use std::collections::HashMap;
use std::path::PathBuf;

pub struct SpriteCache {
    items_dir: PathBuf,
    cache: HashMap<String, Option<ImageSurface>>,
}

impl SpriteCache {
    pub fn new(items_dir: PathBuf) -> Self {
        Self {
            items_dir,
            cache: HashMap::new(),
        }
    }

    pub fn clear(&mut self) {
        self.cache.clear();
    }

    fn pixbuf_to_surface(pb: &Pixbuf, size: i32) -> Option<ImageSurface> {
        let size = size.max(1);
        let scaled = pb.scale_simple(size, size, InterpType::Bilinear)?;
        let surf = ImageSurface::create(Format::ARgb32, size, size).ok()?;
        let ctx = Context::new(&surf).ok()?;
        let ox = (size - scaled.width()) as f64 / 2.0;
        let oy = (size - scaled.height()) as f64 / 2.0;
        ctx.set_source_pixbuf(&scaled, ox, oy);
        let _ = ctx.paint();
        Some(surf)
    }

    pub fn get_surface(&mut self, item: &CatalogItem, size: i32) -> Option<ImageSurface> {
        let size = size.max(1);
        if let Some(stamp_url) = item.stamp_data_url.as_deref() {
            if stamp_url.starts_with("data:image/") {
                let key = format!("stamp:{}:{}:{}", item.id, stamp_url.len(), size);
                if let Some(cached) = self.cache.get(&key) {
                    return cached.clone();
                }
                let surf = (|| {
                    let (_, b64) = stamp_url.split_once(',')?;
                    let raw = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
                    let loader = PixbufLoader::new();
                    loader.write(&raw).ok()?;
                    loader.close().ok()?;
                    let pb = loader.pixbuf()?;
                    Self::pixbuf_to_surface(&pb, size)
                })();
                self.cache.insert(key, surf.clone());
                return surf;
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
        if let Some(cached) = self.cache.get(&key) {
            return cached.clone();
        }

        let mut png_path = self.items_dir.join(format!("{item_id}.png"));
        if !png_path.is_file() {
            png_path = self.items_dir.join("pho-viet.png");
        }
        let surf = if png_path.is_file() {
            Pixbuf::from_file_at_scale(&png_path, size, size, true)
                .ok()
                .and_then(|pb| {
                    let surf = ImageSurface::create(Format::ARgb32, size, size).ok()?;
                    let ctx = Context::new(&surf).ok()?;
                    let ox = (size - pb.width()) as f64 / 2.0;
                    let oy = (size - pb.height()) as f64 / 2.0;
                    ctx.set_source_pixbuf(&pb, ox, oy);
                    let _ = ctx.paint();
                    Some(surf)
                })
        } else {
            None
        };

        self.cache.insert(key, surf.clone());
        surf
    }
}

pub mod layer_shell;
pub mod sprites;

use crate::linux::layer_shell::{Edge, KeyboardMode, Layer};
use crate::linux::sprites::SpriteCache;
use crate::physics::{
    plan_batches, spawn_particle, spawn_screen_particle, step_particles, RainParticle,
};
use crate::state::{
    clamp_anchor, OverlayAction, OverlayDaemonState, RainTarget, PINNED_DESKTOP_ADDR,
};
use gtk::cairo::{Context, FontSlant, FontWeight, Operator, Region};
use gtk::gdk;
use gtk::glib;
use gtk::prelude::*;
use quota_audio::FoleyAudioPlayer;
use quota_core::data::default_items;
use quota_core::i18n::{get_lang, item_name, tr};
use quota_core::ipc::{get_ipc_endpoint, is_overlay_running, IpcServer};
use quota_core::models::{
    DailySummaryPayload, HyprlandWindowInfo, LanguageCode, QuotaScope, RainScope, RelativeAnchor,
    ThemeMode, TrackedAppId,
};
use quota_core::pricing_math::{format_compact_tokens, format_money};
use quota_core::storage::{get_data_dir, get_overlay_pid_path, resolve_plugin_root};
use quota_core::window_matcher::{get_hyprland_monitors, scan_active_ai_windows};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::f64::consts::{FRAC_PI_2, PI, TAU};
use std::io::Read;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

static QUIT_REQUESTED: AtomicBool = AtomicBool::new(false);

extern "C" fn handle_term_signal(_sig: libc::c_int) {
    QUIT_REQUESTED.store(true, Ordering::Relaxed);
}

#[derive(Clone)]
struct ResolvedMonitor {
    mon_id: i64,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    active_ws: i64,
    focused: bool,
    gdk_monitor: Option<gdk::Monitor>,
}

fn hex_rgba(hex: &str, alpha: f64) -> (f64, f64, f64, f64) {
    let h = hex.trim_start_matches('#');
    if h.len() < 6 {
        return (0.0, 0.0, 0.0, alpha);
    }
    let r = u8::from_str_radix(&h[0..2], 16).unwrap_or(0) as f64 / 255.0;
    let g = u8::from_str_radix(&h[2..4], 16).unwrap_or(0) as f64 / 255.0;
    let b = u8::from_str_radix(&h[4..6], 16).unwrap_or(0) as f64 / 255.0;
    (r, g, b, alpha)
}

fn rounded_rect(ctx: &Context, x: f64, y: f64, w: f64, h: f64, r: f64) {
    let r = r.min(w / 2.0).min(h / 2.0);
    ctx.new_sub_path();
    ctx.arc(x + w - r, y + r, r, -FRAC_PI_2, 0.0);
    ctx.arc(x + w - r, y + h - r, r, 0.0, FRAC_PI_2);
    ctx.arc(x + r, y + h - r, r, FRAC_PI_2, PI);
    ctx.arc(x + r, y + r, r, PI, 3.0 * FRAC_PI_2);
    ctx.close_path();
}

fn apply_click_through(window: &gtk::Window) {
    let empty = Region::create();
    window.input_shape_combine_region(Some(&empty));
    if let Some(gdk_win) = window.window() {
        gdk_win.input_shape_combine_region(&empty, 0, 0);
        gdk_win.set_pass_through(true);
    }
}

struct RainBurstInner {
    win: gtk::Window,
    area: gtk::DrawingArea,
    width: f64,
    height: f64,
    fall_distance_px: u32,
    particles: Vec<RainParticle>,
    pending_batches: usize,
    last_ts: Instant,
    destroyed: bool,
}

struct WindowIconInner {
    win: gtk::Window,
    area: gtk::DrawingArea,
    win_info: HyprlandWindowInfo,
    monitor: ResolvedMonitor,
    win_size: i32,
    art_size: i32,
    margin_left: i32,
    margin_top: i32,
    hovered: bool,
    dragging: bool,
    drag_start_x: f64,
    drag_start_y: f64,
    pulse_until: Option<Instant>,
}

impl WindowIconInner {
    fn window_local_bounds(&self) -> (i32, i32, i32, i32) {
        let lx = self.win_info.x - self.monitor.x;
        let ly = self.win_info.y - self.monitor.y;
        (
            lx,
            ly,
            self.win_info.width.max(self.win_size),
            self.win_info.height.max(self.win_size),
        )
    }

    fn relative_anchor(&self) -> RelativeAnchor {
        let (lx, ly, ww, wh) = self.window_local_bounds();
        let avail_w = (ww - self.win_size).max(1) as f64;
        let avail_h = (wh - self.win_size).max(1) as f64;
        clamp_anchor(
            (self.margin_left - lx) as f64 / avail_w,
            (self.margin_top - ly) as f64 / avail_h,
        )
    }

    fn icon_center_in_window(&self) -> (f64, f64) {
        let (lx, ly, _, _) = self.window_local_bounds();
        (
            (self.margin_left - lx) as f64 + self.win_size as f64 / 2.0,
            (self.margin_top - ly) as f64 + self.win_size as f64 / 2.0,
        )
    }

    fn reposition(
        &mut self,
        win_info: HyprlandWindowInfo,
        monitor: ResolvedMonitor,
        anchor: RelativeAnchor,
    ) {
        let monitor_changed = self.monitor.mon_id != monitor.mon_id;
        self.win_info = win_info;
        self.monitor = monitor;
        if monitor_changed && layer_shell::is_supported() {
            if let Some(gm) = self.monitor.gdk_monitor.as_ref() {
                layer_shell::set_monitor(&self.win, Some(gm));
            }
        }
        if self.dragging {
            return;
        }
        let (lx, ly, ww, wh) = self.window_local_bounds();
        let avail_w = (ww - self.win_size).max(0) as f64;
        let avail_h = (wh - self.win_size).max(0) as f64;
        let target_x = (lx as f64 + avail_w * anchor.rel_x.clamp(0.0, 1.0)) as i32;
        let target_y = (ly as f64 + avail_h * anchor.rel_y.clamp(0.0, 1.0)) as i32;
        let target_x = target_x.max(0);
        let target_y = target_y.max(0);

        if target_x != self.margin_left || target_y != self.margin_top {
            self.margin_left = target_x;
            self.margin_top = target_y;
            if layer_shell::is_supported() {
                layer_shell::set_margin(&self.win, Edge::Left, self.margin_left);
                layer_shell::set_margin(&self.win, Edge::Top, self.margin_top);
            }
        }
    }

    fn sync_size(&mut self, art_size: i32, win_size: i32, anchor: RelativeAnchor) {
        if win_size != self.win_size || art_size != self.art_size {
            self.art_size = art_size;
            self.win_size = win_size;
            self.win.set_default_size(win_size, win_size);
            self.win.set_size_request(win_size, win_size);
            self.win.resize(win_size, win_size);
            self.area.set_size_request(win_size, win_size);
        }
        let wi = self.win_info.clone();
        let mon = self.monitor.clone();
        self.reposition(wi, mon, anchor);
        self.area.queue_draw();
    }
}

struct DaemonInner {
    state: OverlayDaemonState,
    audio: FoleyAudioPlayer,
    sprites: SpriteCache,
    ipc_server: Option<IpcServer>,
    hypr_sock: Option<UnixStream>,
    watcher_proc: Option<Child>,
    monitors_by_id: HashMap<i64, ResolvedMonitor>,
    icon_widgets: HashMap<String, Rc<RefCell<WindowIconInner>>>,
    active_rain_bursts: Vec<Rc<RefCell<RainBurstInner>>>,
    quick_popup: Option<gtk::Window>,
    popup_anchor_addr: Option<String>,
    popup_css_provider: Option<gtk::CssProvider>,
    daily_toast: Option<gtk::Window>,
    daily_toast_css: Option<gtk::CssProvider>,
    pid_path: PathBuf,
}

impl DaemonInner {
    fn new() -> Self {
        let data_dir = get_data_dir();
        let plugin_root = resolve_plugin_root().unwrap_or_else(|| PathBuf::from("."));
        let items_dir = plugin_root.join("ui").join("items");
        let mut state = OverlayDaemonState::new(data_dir, plugin_root);
        state.hydrate_in_process();

        Self {
            state,
            audio: FoleyAudioPlayer::new(),
            sprites: SpriteCache::new(items_dir),
            ipc_server: None,
            hypr_sock: None,
            watcher_proc: None,
            monitors_by_id: HashMap::new(),
            icon_widgets: HashMap::new(),
            active_rain_bursts: Vec::new(),
            quick_popup: None,
            popup_anchor_addr: None,
            popup_css_provider: None,
            daily_toast: None,
            daily_toast_css: None,
            pid_path: get_overlay_pid_path(),
        }
    }

    fn refresh_monitors(&mut self) {
        let raw_mons = get_hyprland_monitors();
        let mut gdk_mons: Vec<(gdk::Rectangle, gdk::Monitor)> = Vec::new();
        if let Some(disp) = gdk::Display::default() {
            for i in 0..disp.n_monitors() {
                if let Some(m) = disp.monitor(i) {
                    gdk_mons.push((m.geometry(), m));
                }
            }
        }
        let mut new_map = HashMap::new();
        for rm in raw_mons {
            let mut matched_gdk = gdk_mons
                .iter()
                .find(|(rect, _)| rect.x() == rm.x && rect.y() == rm.y)
                .map(|(_, m)| m.clone());
            if matched_gdk.is_none() && !gdk_mons.is_empty() {
                let idx = (rm.id.max(0) as usize).min(gdk_mons.len() - 1);
                matched_gdk = Some(gdk_mons[idx].1.clone());
            }
            new_map.insert(
                rm.id,
                ResolvedMonitor {
                    mon_id: rm.id,
                    x: rm.x,
                    y: rm.y,
                    width: rm.width.max(1),
                    height: rm.height.max(1),
                    active_ws: rm.active_workspace_id,
                    focused: rm.focused,
                    gdk_monitor: matched_gdk,
                },
            );
        }
        self.monitors_by_id = new_map;
    }

    fn close_quick_popup(&mut self) {
        if let Some(win) = self.quick_popup.take() {
            win.close();
        }
        self.popup_anchor_addr = None;
    }

    fn close_daily_toast(&mut self) {
        if let Some(win) = self.daily_toast.take() {
            win.close();
        }
    }

    fn start_hypr_socket(&mut self) {
        let (Ok(sig), Ok(runtime)) = (
            std::env::var("HYPRLAND_INSTANCE_SIGNATURE"),
            std::env::var("XDG_RUNTIME_DIR"),
        ) else {
            return;
        };
        let sock_path = PathBuf::from(runtime)
            .join("hypr")
            .join(sig)
            .join(".socket2.sock");
        if !sock_path.exists() {
            return;
        }
        if let Ok(stream) = UnixStream::connect(&sock_path) {
            let _ = stream.set_nonblocking(true);
            self.hypr_sock = Some(stream);
        }
    }

    fn poll_hypr_socket(&mut self) -> bool {
        let Some(sock) = self.hypr_sock.as_mut() else {
            return false;
        };
        let mut buf = [0u8; 8192];
        let mut should_sync = false;
        loop {
            match sock.read(&mut buf) {
                Ok(0) => {
                    self.hypr_sock = None;
                    break;
                }
                Ok(n) => {
                    let text = String::from_utf8_lossy(&buf[..n]);
                    const TRIGGERS: [&str; 7] = [
                        "workspace>>",
                        "focusedmon>>",
                        "openwindow>>",
                        "closewindow>>",
                        "movewindow>>",
                        "changefloatingmode>>",
                        "fullscreen>>",
                    ];
                    if TRIGGERS.iter().any(|t| text.contains(t)) {
                        should_sync = true;
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => break,
                Err(_) => {
                    self.hypr_sock = None;
                    break;
                }
            }
        }
        should_sync
    }

    fn start_multi_app_watcher(&mut self) {
        let Some(bin) = OverlayDaemonState::resolve_sibling_binary("quota-meme") else {
            return;
        };
        let mut cmd = Command::new(bin);
        cmd.arg("watch")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .env("QUOTA_MEMES_PLUGIN_ROOT", &self.state.plugin_root)
            .env("QUOTA_MEMES_HOME", &self.state.data_dir)
            .env("QUOTA_MEMES_WATCH_PARENT_PID", std::process::id().to_string());
        unsafe {
            cmd.pre_exec(|| {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
                Ok(())
            });
        }
        if let Ok(child) = cmd.spawn() {
            self.watcher_proc = Some(child);
        }
    }

    fn launch_studio(&self) {
        let Some(bin) = OverlayDaemonState::resolve_sibling_binary("quota-meme-studio") else {
            return;
        };
        let _ = Command::new(bin)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .env("QUOTA_MEMES_PLUGIN_ROOT", &self.state.plugin_root)
            .env("QUOTA_MEMES_HOME", &self.state.data_dir)
            .spawn();
    }

    fn cleanup(&mut self) {
        self.close_quick_popup();
        self.close_daily_toast();
        let bursts = std::mem::take(&mut self.active_rain_bursts);
        for b in bursts {
            let mut br = b.borrow_mut();
            if !br.destroyed {
                br.destroyed = true;
                br.win.close();
            }
        }
        let icons: Vec<_> = self.icon_widgets.drain().collect();
        for (_, w) in icons {
            w.borrow().win.close();
        }
        if let Some(mut child) = self.watcher_proc.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.hypr_sock = None;
        self.ipc_server = None;
        let _ = std::fs::remove_file(&self.pid_path);
    }
}

fn create_icon_widget(
    daemon: Rc<RefCell<DaemonInner>>,
    win_info: HyprlandWindowInfo,
    monitor: ResolvedMonitor,
) -> Rc<RefCell<WindowIconInner>> {
    let (art_size, win_size, anchor) = {
        let d = daemon.borrow();
        let (a, w, _) = d.state.icon_metrics();
        let anc = d.state.anchor_for_window(&win_info.address);
        (a, w, anc)
    };

    let win = gtk::Window::new(gtk::WindowType::Toplevel);
    win.set_decorated(false);
    win.set_app_paintable(true);
    win.set_accept_focus(false);
    win.set_focus_on_map(false);
    win.set_size_request(win_size, win_size);
    win.set_default_size(win_size, win_size);

    if let Some(screen) = gtk::prelude::GtkWindowExt::screen(&win) {
        if let Some(visual) = screen.rgba_visual() {
            if screen.is_composited() {
                win.set_visual(Some(&visual));
            }
        }
    }

    if layer_shell::is_supported() {
        layer_shell::init_for_window(&win);
        layer_shell::set_layer(&win, Layer::Overlay);
        let suffix: String = win_info
            .address
            .chars()
            .rev()
            .take(6)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        layer_shell::set_namespace(&win, &format!("quota-memes-icon-{suffix}"));
        layer_shell::set_keyboard_mode(&win, KeyboardMode::None);
        layer_shell::set_exclusive_zone(&win, -1);
        if let Some(gm) = monitor.gdk_monitor.as_ref() {
            layer_shell::set_monitor(&win, Some(gm));
        }
        layer_shell::set_anchor(&win, Edge::Top, true);
        layer_shell::set_anchor(&win, Edge::Left, true);
    }

    let area = gtk::DrawingArea::new();
    area.set_size_request(win_size, win_size);
    area.add_events(
        gdk::EventMask::BUTTON_PRESS_MASK
            | gdk::EventMask::BUTTON_RELEASE_MASK
            | gdk::EventMask::POINTER_MOTION_MASK
            | gdk::EventMask::ENTER_NOTIFY_MASK
            | gdk::EventMask::LEAVE_NOTIFY_MASK,
    );
    win.add(&area);

    let inner = Rc::new(RefCell::new(WindowIconInner {
        win: win.clone(),
        area: area.clone(),
        win_info: win_info.clone(),
        monitor: monitor.clone(),
        win_size,
        art_size,
        margin_left: -1,
        margin_top: -1,
        hovered: false,
        dragging: false,
        drag_start_x: 0.0,
        drag_start_y: 0.0,
        pulse_until: None,
    }));
    inner.borrow_mut().reposition(win_info, monitor, anchor);

    // Draw handler
    {
        let daemon_c = daemon.clone();
        let inner_c = inner.clone();
        area.connect_draw(move |_area, ctx| {
            ctx.set_operator(Operator::Source);
            ctx.set_source_rgba(0.0, 0.0, 0.0, 0.0);
            let _ = ctx.paint();
            ctx.set_operator(Operator::Over);

            let (addr, app_id, hovered, dragging, pulsing) = {
                let w = inner_c.borrow();
                let is_pulsing = w
                    .pulse_until
                    .map(|until| Instant::now() < until)
                    .unwrap_or(false);
                (
                    w.win_info.address.clone(),
                    w.win_info.app_id,
                    w.hovered,
                    w.dragging,
                    is_pulsing,
                )
            };

            let mut d = daemon_c.borrow_mut();
            let (art_size, win_size, opacity) = d.state.icon_metrics();
            let (fill_ratio, count) = d.state.fill_and_count_for(&addr, app_id);
            let comps = d.state.config.components.clone();
            let show_badge = comps.show_count_badge && d.state.config.show_count_badge && count > 0;
            let reduced_fx = d.state.reduced_fx;
            let item = d.state.item.clone();
            let surf = d.sprites.get_surface(&item, art_size);
            drop(d);

            let cx = win_size as f64 / 2.0;
            let cy = win_size as f64 / 2.0;
            let scale = if pulsing && !reduced_fx { 1.12 } else { 1.0 };
            let art_f = art_size as f64;
            let half = art_f / 2.0;

            let _ = ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);

            if comps.show_hover_ring && (hovered || dragging) {
                ctx.arc(0.0, 0.0, half + 3.0, 0.0, TAU);
                let (r, g, b, a) = hex_rgba("#FFFCF5", 0.16 * opacity);
                ctx.set_source_rgba(r, g, b, a);
                let _ = ctx.fill_preserve();
                let (r, g, b, a) = hex_rgba("#E5B33A", 0.92 * opacity);
                ctx.set_source_rgba(r, g, b, a);
                ctx.set_line_width(2.0);
                let _ = ctx.stroke();
            }

            if let Some(ref s) = surf {
                if comps.show_faded_base {
                    let _ = ctx.set_source_surface(s, -half, -half);
                    let _ = ctx.paint_with_alpha(0.24 * opacity);
                }
                let clip_h = art_f * fill_ratio;
                if clip_h > 0.5 {
                    let _ = ctx.save();
                    ctx.rectangle(-half, half - clip_h, art_f, clip_h);
                    ctx.clip();
                    let _ = ctx.set_source_surface(s, -half, -half);
                    let _ = ctx.paint_with_alpha(opacity);
                    let _ = ctx.restore();
                } else if !comps.show_faded_base {
                    let _ = ctx.set_source_surface(s, -half, -half);
                    let _ = ctx.paint_with_alpha(0.35 * opacity);
                }
            }
            let _ = ctx.restore();

            if show_badge {
                let txt = format!("+{count}");
                ctx.select_font_face("Sans", FontSlant::Normal, FontWeight::Bold);
                ctx.set_font_size(10.5);
                if let Ok(ext) = ctx.text_extents(&txt) {
                    let bw = (ext.width() + 9.0).max(20.0);
                    let bh = 16.0;
                    let bx = win_size as f64 - bw - 2.0;
                    let by = 2.0;
                    rounded_rect(ctx, bx, by, bw, bh, 6.0);
                    let (r, g, b, a) = hex_rgba("#F7DA7E", 0.98 * opacity);
                    ctx.set_source_rgba(r, g, b, a);
                    let _ = ctx.fill_preserve();
                    let (r, g, b, a) = hex_rgba("#241C14", 0.98 * opacity);
                    ctx.set_source_rgba(r, g, b, a);
                    ctx.set_line_width(1.6);
                    let _ = ctx.stroke();
                    let (r, g, b, a) = hex_rgba("#241C14", opacity);
                    ctx.set_source_rgba(r, g, b, a);
                    ctx.move_to(bx + (bw - ext.width()) / 2.0 - ext.x_bearing(), by + 12.0);
                    let _ = ctx.show_text(&txt);
                }
            }

            glib::Propagation::Proceed
        });
    }

    // Enter / Leave
    {
        let inner_c = inner.clone();
        area.connect_enter_notify_event(move |area, _| {
            inner_c.borrow_mut().hovered = true;
            area.queue_draw();
            glib::Propagation::Proceed
        });
    }
    {
        let inner_c = inner.clone();
        area.connect_leave_notify_event(move |area, _| {
            let mut w = inner_c.borrow_mut();
            if !w.dragging {
                w.hovered = false;
                area.queue_draw();
            }
            glib::Propagation::Proceed
        });
    }

    // Button press (1=drag, 3=quick popup)
    {
        let daemon_c = daemon.clone();
        let inner_c = inner.clone();
        area.connect_button_press_event(move |area, ev| {
            let btn = ev.button();
            if btn == 1 {
                let (x, y) = ev.position();
                let mut w = inner_c.borrow_mut();
                w.dragging = true;
                w.drag_start_x = x;
                w.drag_start_y = y;
                area.queue_draw();
                return glib::Propagation::Stop;
            }
            if btn == 3 {
                let is_open = daemon_c.borrow().quick_popup.is_some();
                if is_open {
                    daemon_c.borrow_mut().close_quick_popup();
                } else {
                    open_quick_popup(daemon_c.clone(), inner_c.clone());
                }
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
    }

    // Motion drag
    {
        let inner_c = inner.clone();
        area.connect_motion_notify_event(move |_area, ev| {
            let mut w = inner_c.borrow_mut();
            if !w.dragging {
                return glib::Propagation::Proceed;
            }
            let (x, y) = ev.position();
            let dx = (x - w.drag_start_x).round() as i32;
            let dy = (y - w.drag_start_y).round() as i32;
            if dx == 0 && dy == 0 {
                return glib::Propagation::Stop;
            }
            let (lx, ly, ww, wh) = w.window_local_bounds();
            let min_x = lx.max(0);
            let max_x = (lx + ww - w.win_size).max(0);
            let min_y = ly.max(0);
            let max_y = (ly + wh - w.win_size).max(0);
            w.margin_left = (w.margin_left + dx).clamp(min_x, max_x.max(min_x));
            w.margin_top = (w.margin_top + dy).clamp(min_y, max_y.max(min_y));
            if layer_shell::is_supported() {
                layer_shell::set_margin(&w.win, Edge::Left, w.margin_left);
                layer_shell::set_margin(&w.win, Edge::Top, w.margin_top);
            }
            glib::Propagation::Stop
        });
    }

    // Button release (persist drag offset)
    {
        let daemon_c = daemon.clone();
        let inner_c = inner.clone();
        area.connect_button_release_event(move |area, ev| {
            if ev.button() == 1 {
                let (was_dragging, addr, anchor) = {
                    let mut w = inner_c.borrow_mut();
                    if !w.dragging {
                        return glib::Propagation::Proceed;
                    }
                    w.dragging = false;
                    (true, w.win_info.address.clone(), w.relative_anchor())
                };
                if was_dragging {
                    let mut d = daemon_c.borrow_mut();
                    let key = d.state.offset_key_for(&addr);
                    d.state.save_window_offset(&key, anchor);
                    area.queue_draw();
                    return glib::Propagation::Stop;
                }
            }
            glib::Propagation::Proceed
        });
    }

    win.show_all();
    inner
}

fn trigger_widget_pulse(widget: &Rc<RefCell<WindowIconInner>>) {
    {
        let mut w = widget.borrow_mut();
        w.pulse_until = Some(Instant::now() + Duration::from_millis(350));
        w.area.queue_draw();
    }
    let widget_c = widget.clone();
    glib::timeout_add_local_once(Duration::from_millis(380), move || {
        widget_c.borrow().area.queue_draw();
    });
}

fn sync_windows(daemon: Rc<RefCell<DaemonInner>>) {
    let mut d = daemon.borrow_mut();
    d.refresh_monitors();
    let clients = scan_active_ai_windows();
    let mut visible_addrs: HashSet<String> = HashSet::new();
    let mut to_create: Vec<(HyprlandWindowInfo, ResolvedMonitor)> = Vec::new();

    for c in clients {
        let Some(mon) = d.monitors_by_id.get(&c.monitor_id).cloned() else {
            continue;
        };
        if c.workspace_id != mon.active_ws {
            continue;
        }
        if c.width < 100 || c.height < 80 {
            continue;
        }
        if !d.state.should_show_window(&c.address, c.app_id) {
            continue;
        }
        visible_addrs.insert(c.address.clone());
        let anchor = d.state.anchor_for_window(&c.address);
        if let Some(existing) = d.icon_widgets.get(&c.address) {
            existing.borrow_mut().reposition(c, mon, anchor);
        } else {
            to_create.push((c, mon));
        }
    }

    // Always-show fallback when no AI window is visible
    if d.state.config.always_show_icon
        && visible_addrs.is_empty()
        && !d.monitors_by_id.is_empty()
        && !d.state.is_window_hidden(PINNED_DESKTOP_ADDR)
    {
        if let Some(primary_mon) = d.monitors_by_id.values().next().cloned() {
            let pinned_info = HyprlandWindowInfo {
                address: PINNED_DESKTOP_ADDR.to_string(),
                pid: std::process::id(),
                workspace_id: primary_mon.active_ws,
                monitor_id: primary_mon.mon_id,
                x: primary_mon.x,
                y: primary_mon.y,
                width: primary_mon.width,
                height: primary_mon.height,
                class_name: "desktop".to_string(),
                title: "Quota Memes".to_string(),
                app_id: Some(quota_core::models::TrackedAppId::AntigravityDesktop),
                cwd: None,
            };
            visible_addrs.insert(PINNED_DESKTOP_ADDR.to_string());
            let anchor = d.state.anchor_for_window(PINNED_DESKTOP_ADDR);
            if let Some(existing) = d.icon_widgets.get(PINNED_DESKTOP_ADDR) {
                existing
                    .borrow_mut()
                    .reposition(pinned_info, primary_mon, anchor);
            } else {
                to_create.push((pinned_info, primary_mon));
            }
        }
    }

    // Destroy closed / non-visible icons
    let stale_addrs: Vec<String> = d
        .icon_widgets
        .keys()
        .filter(|addr| !visible_addrs.contains(*addr))
        .cloned()
        .collect();
    for addr in stale_addrs {
        if let Some(w) = d.icon_widgets.remove(&addr) {
            w.borrow().win.close();
        }
    }
    drop(d);

    for (info, mon) in to_create {
        let addr = info.address.clone();
        let w = create_icon_widget(daemon.clone(), info, mon);
        daemon.borrow_mut().icon_widgets.insert(addr, w);
    }
}

fn spawn_rain_for_target(
    daemon: Rc<RefCell<DaemonInner>>,
    target: RainTarget,
    spawn_count: u32,
) {
    if target == RainTarget::Skip {
        return;
    }

    let (item, fall_px, mon, lx, ly, ww, wh, ox, oy, screen_wide, pulse_target) = {
        let mut d = daemon.borrow_mut();
        if d.state.reduced_fx
            || spawn_count == 0
            || !d.state.config.components.show_rain_effect
        {
            return;
        }
        let fall_px = d.state.config.fall_distance_px;
        let item = d.state.item.clone();

        match target {
            RainTarget::Skip => return,
            RainTarget::Window(ref addr) => {
                if d.state.is_window_hidden(addr) {
                    return;
                }
                let Some(w_rc) = d.icon_widgets.get(addr).cloned() else {
                    return;
                };
                let w = w_rc.borrow();
                let (lx, ly, ww, wh) = w.window_local_bounds();
                let (ox, oy) = w.icon_center_in_window();
                let mon = w.monitor.clone();
                (item, fall_px, mon, lx, ly, ww, wh, ox, oy, false, Some(w_rc.clone()))
            }
            RainTarget::FocusedMonitor => {
                d.refresh_monitors();
                let Some(mon) = d
                    .monitors_by_id
                    .values()
                    .find(|m| m.focused)
                    .or_else(|| d.monitors_by_id.values().next())
                    .cloned()
                else {
                    return;
                };
                let ww = mon.width.max(120);
                let wh = mon.height.max(120);
                (item, fall_px, mon, 0, 0, ww, wh, ww as f64 / 2.0, 36.0, true, None)
            }
        }
    };

    if let Some(w_rc) = pulse_target {
        trigger_widget_pulse(&w_rc);
    }

    let width = ww.max(120);
    let height = wh.max(120);

    let win = gtk::Window::new(gtk::WindowType::Toplevel);
    win.set_decorated(false);
    win.set_app_paintable(true);
    win.set_accept_focus(false);
    win.set_focus_on_map(false);
    win.set_size_request(width, height);
    win.set_default_size(width, height);

    if let Some(screen) = gtk::prelude::GtkWindowExt::screen(&win) {
        if let Some(visual) = screen.rgba_visual() {
            if screen.is_composited() {
                win.set_visual(Some(&visual));
            }
        }
    }

    if layer_shell::is_supported() {
        layer_shell::init_for_window(&win);
        layer_shell::set_layer(&win, Layer::Overlay);
        layer_shell::set_namespace(&win, "quota-memes-rain");
        layer_shell::set_keyboard_mode(&win, KeyboardMode::None);
        layer_shell::set_exclusive_zone(&win, -1);
        if let Some(gm) = mon.gdk_monitor.as_ref() {
            layer_shell::set_monitor(&win, Some(gm));
        }
        layer_shell::set_anchor(&win, Edge::Top, true);
        layer_shell::set_anchor(&win, Edge::Left, true);
        layer_shell::set_margin(&win, Edge::Left, lx.max(0));
        layer_shell::set_margin(&win, Edge::Top, ly.max(0));
    }

    let area = gtk::DrawingArea::new();
    area.set_sensitive(false);
    win.add(&area);

    win.connect_realize(apply_click_through);
    win.connect_map_event(|w, _| {
        apply_click_through(w);
        glib::Propagation::Proceed
    });
    win.connect_size_allocate(|w, _| apply_click_through(w));

    let batches = plan_batches(spawn_count);
    let burst = Rc::new(RefCell::new(RainBurstInner {
        win: win.clone(),
        area: area.clone(),
        width: width as f64,
        height: height as f64,
        fall_distance_px: fall_px,
        particles: Vec::new(),
        pending_batches: batches.len(),
        last_ts: Instant::now(),
        destroyed: false,
    }));

    // Draw particles
    {
        let daemon_c = daemon.clone();
        let burst_c = burst.clone();
        area.connect_draw(move |_area, ctx| {
            ctx.set_operator(Operator::Source);
            ctx.set_source_rgba(0.0, 0.0, 0.0, 0.0);
            let _ = ctx.paint();
            ctx.set_operator(Operator::Over);

            let particles = burst_c.borrow().particles.clone();
            let mut d = daemon_c.borrow_mut();

            for p in &particles {
                let _ = ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(p.angle);
                let r = p.radius;

                if p.batch_count > 1 {
                    rounded_rect(ctx, -r, -r, r * 2.0, r * 2.0, 9.0);
                    let (cr, cg, cb, ca) = hex_rgba("#F7DA7E", p.alpha);
                    ctx.set_source_rgba(cr, cg, cb, ca);
                    let _ = ctx.fill_preserve();
                    let (cr, cg, cb, ca) = hex_rgba("#241C14", p.alpha);
                    ctx.set_source_rgba(cr, cg, cb, ca);
                    ctx.set_line_width(2.4);
                    let _ = ctx.stroke();
                }

                let surf_sz = (r * 1.85) as i32;
                if let Some(surf) = d.sprites.get_surface(&p.item, surf_sz) {
                    let _ = ctx.set_source_surface(&surf, -surf_sz as f64 / 2.0, -surf_sz as f64 / 2.0);
                    let _ = ctx.paint_with_alpha(p.alpha);
                }

                if p.batch_count > 1 {
                    let badge = format!("x{}", p.batch_count);
                    ctx.select_font_face("Sans", FontSlant::Normal, FontWeight::Bold);
                    ctx.set_font_size(11.0);
                    if let Ok(ext) = ctx.text_extents(&badge) {
                        let bw = ext.width() + 10.0;
                        let bh = 15.0;
                        let bx = r - bw + 3.0;
                        let by = r - bh + 3.0;
                        rounded_rect(ctx, bx, by, bw, bh, 5.0);
                        let (cr, cg, cb, ca) = hex_rgba("#E5B33A", p.alpha);
                        ctx.set_source_rgba(cr, cg, cb, ca);
                        let _ = ctx.fill_preserve();
                        let (cr, cg, cb, ca) = hex_rgba("#241C14", p.alpha);
                        ctx.set_source_rgba(cr, cg, cb, ca);
                        ctx.set_line_width(1.5);
                        let _ = ctx.stroke();
                        let (cr, cg, cb, ca) = hex_rgba("#241C14", p.alpha);
                        ctx.set_source_rgba(cr, cg, cb, ca);
                        ctx.move_to(bx + 5.0, by + 11.5);
                        let _ = ctx.show_text(&badge);
                    }
                }
                let _ = ctx.restore();
            }

            glib::Propagation::Proceed
        });
    }

    win.show_all();
    apply_click_through(&win);
    let win_idle = win.clone();
    glib::idle_add_local_once(move || {
        apply_click_through(&win_idle);
    });

    daemon.borrow_mut().active_rain_bursts.push(burst.clone());

    // Emit batches staggered every 45ms
    for (idx, b_count) in batches.into_iter().enumerate() {
        let burst_c = burst.clone();
        let item_c = item.clone();
        let emit_fn = move || {
            let mut b = burst_c.borrow_mut();
            if b.destroyed {
                return;
            }
            let p = if screen_wide {
                spawn_screen_particle(item_c, b_count, b.width, b.height, b.fall_distance_px)
            } else {
                spawn_particle(
                    item_c,
                    b_count,
                    ox,
                    oy,
                    b.width,
                    b.height,
                    b.fall_distance_px,
                )
            };
            b.particles.push(p);
            b.pending_batches = b.pending_batches.saturating_sub(1);
        };
        if idx == 0 {
            emit_fn();
        } else {
            glib::timeout_add_local_once(Duration::from_millis((idx as u64) * 45), emit_fn);
        }
    }

    // 16ms physics tick
    let daemon_c = daemon.clone();
    let burst_c = burst.clone();
    glib::timeout_add_local(Duration::from_millis(16), move || {
        let (bounced, finished) = {
            let mut b = burst_c.borrow_mut();
            if b.destroyed {
                return glib::ControlFlow::Break;
            }
            let now = Instant::now();
            let dt = now.duration_since(b.last_ts).as_secs_f64().clamp(0.004, 0.04);
            b.last_ts = now;
            let w = b.width;
            let h = b.height;
            let fall = b.fall_distance_px;
            let bounced = step_particles(&mut b.particles, dt, w, h, fall);
            b.area.queue_draw();
            let done = b.particles.is_empty() && b.pending_batches == 0;
            (bounced, done)
        };

        if !bounced.is_empty() {
            let d = daemon_c.borrow();
            for batch in bounced {
                d.audio.play_bounce(batch, &d.state.config.audio);
            }
        }

        if finished {
            {
                let mut b = burst_c.borrow_mut();
                if !b.destroyed {
                    b.destroyed = true;
                    b.win.close();
                }
            }
            let mut d = daemon_c.borrow_mut();
            d.active_rain_bursts.retain(|x| !Rc::ptr_eq(x, &burst_c));
            return glib::ControlFlow::Break;
        }
        glib::ControlFlow::Continue
    });
}

fn open_quick_popup(daemon: Rc<RefCell<DaemonInner>>, widget: Rc<RefCell<WindowIconInner>>) {
    let (
        comps,
        lang,
        is_dark,
        audio_cfg,
        fall_px,
        cur_rain_scope,
        cur_item_id,
        custom_items,
        mon,
        margin_left,
        margin_top,
        win_size,
        addr,
    ) = {
        let mut d = daemon.borrow_mut();
        d.close_quick_popup();
        let w = widget.borrow();
        let addr = w.win_info.address.clone();
        d.popup_anchor_addr = Some(addr.clone());

        if let Some(screen) = gdk::Screen::default() {
            if let Some(old_css) = d.popup_css_provider.take() {
                gtk::StyleContext::remove_provider_for_screen(&screen, &old_css);
            }
        }

        (
            d.state.config.components.clone(),
            get_lang(&d.state.config),
            d.state.config.theme == ThemeMode::Dark,
            d.state.config.audio.clone(),
            d.state.config.fall_distance_px,
            d.state.config.rain_scope,
            d.state.item.id.clone(),
            d.state.custom_items.clone(),
            w.monitor.clone(),
            w.margin_left,
            w.margin_top,
            w.win_size,
            addr,
        )
    };

    let css = gtk::CssProvider::new();
    let css_data = if is_dark {
        r#"
        window.qm-popup { background-color: #1A1612; background-image: none; border: 2px solid #D4A548; border-radius: 10px; }
        window.qm-popup scrolledwindow, window.qm-popup viewport, window.qm-popup flowbox { background-color: #1A1612; background-image: none; }
        .qm-title { color: #F3CA68; font-weight: 800; font-size: 12px; }
        .qm-label { color: #F4EDE0; font-weight: 700; font-size: 11px; }
        button.qm-btn { background-color: #231E18; background-image: none; color: #F4EDE0; border: 1.5px solid #5A4A35; border-radius: 6px; padding: 3px 7px; font-weight: 700; font-size: 11px; text-shadow: none; box-shadow: none; }
        button.qm-btn:hover { background-color: #2F271E; border-color: #D4A548; }
        button.qm-btn-close { background-color: #351715; background-image: none; color: #F87171; border: 1.5px solid #D4A548; border-radius: 6px; padding: 2px 8px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
        button.qm-btn-close:hover { background-color: #C93B2B; color: #FFFCF5; }
        button.qm-btn-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 4px 8px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        button.qm-btn-active { background-color: #F7DA7E; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        scale trough { background-color: #2F271E; background-image: none; border: 1px solid #5A4A35; border-radius: 6px; min-height: 6px; }
        scale highlight { background-color: #E5B33A; background-image: none; border-radius: 6px; }
        scale slider { background-color: #F7DA7E; background-image: none; border: 1.5px solid #241C14; border-radius: 50%; min-width: 14px; min-height: 14px; }
        "#
    } else {
        r#"
        window.qm-popup { background-color: #FFFCF5; background-image: none; border: 2px solid #241C14; border-radius: 10px; }
        window.qm-popup scrolledwindow, window.qm-popup viewport, window.qm-popup flowbox { background-color: #FFFCF5; background-image: none; }
        .qm-title { color: #8F5E08; font-weight: 800; font-size: 12px; }
        .qm-label { color: #241C14; font-weight: 700; font-size: 11px; }
        button.qm-btn { background-color: #F7F0E0; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 700; font-size: 11px; text-shadow: none; box-shadow: none; }
        button.qm-btn:hover { background-color: #EDE1C9; }
        button.qm-btn-close { background-color: #FDECE8; background-image: none; color: #8F2318; border: 1.5px solid #241C14; border-radius: 6px; padding: 2px 8px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
        button.qm-btn-close:hover { background-color: #C93B2B; color: #FFFCF5; }
        button.qm-btn-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 4px 8px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        button.qm-btn-active { background-color: #F7DA7E; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 6px; padding: 3px 7px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        scale trough { background-color: #EDE1C9; background-image: none; border: 1px solid #241C14; border-radius: 6px; min-height: 6px; }
        scale highlight { background-color: #E5B33A; background-image: none; border-radius: 6px; }
        scale slider { background-color: #F7DA7E; background-image: none; border: 1.5px solid #241C14; border-radius: 50%; min-width: 14px; min-height: 14px; }
        "#
    };
    let _ = css.load_from_data(css_data.as_bytes());
    if let Some(screen) = gdk::Screen::default() {
        gtk::StyleContext::add_provider_for_screen(
            &screen,
            &css,
            gtk::STYLE_PROVIDER_PRIORITY_USER,
        );
        daemon.borrow_mut().popup_css_provider = Some(css);
    }

    let pop_w = 296;
    let pop_h = 444;
    let win = gtk::Window::new(gtk::WindowType::Toplevel);
    win.style_context().add_class("qm-popup");
    win.set_decorated(false);
    win.set_size_request(pop_w, -1);
    win.set_default_size(pop_w, pop_h);

    let px = (margin_left - pop_w + win_size)
        .max(8)
        .min((mon.width - pop_w - 8).max(8));
    let mut py = (margin_top - pop_h - 6)
        .max(8)
        .min((mon.height - pop_h - 8).max(8));
    if margin_top < pop_h + 12 {
        py = (margin_top + win_size + 6)
            .max(8)
            .min((mon.height - pop_h - 8).max(8));
    }

    if layer_shell::is_supported() {
        layer_shell::init_for_window(&win);
        layer_shell::set_layer(&win, Layer::Overlay);
        layer_shell::set_namespace(&win, "quota-memes-popup");
        layer_shell::set_keyboard_mode(&win, KeyboardMode::OnDemand);
        layer_shell::set_exclusive_zone(&win, -1);
        if let Some(gm) = mon.gdk_monitor.as_ref() {
            layer_shell::set_monitor(&win, Some(gm));
        }
        layer_shell::set_anchor(&win, Edge::Top, true);
        layer_shell::set_anchor(&win, Edge::Left, true);
        layer_shell::set_margin(&win, Edge::Left, px);
        layer_shell::set_margin(&win, Edge::Top, py);
    }

    let vbox = gtk::Box::new(gtk::Orientation::Vertical, 6);
    vbox.set_margin_top(10);
    vbox.set_margin_bottom(10);
    vbox.set_margin_start(10);
    vbox.set_margin_end(10);

    // Header + Close
    let hdr = gtk::Box::new(gtk::Orientation::Horizontal, 6);
    let title = gtk::Label::new(Some(tr(lang, "popup_title")));
    title.style_context().add_class("qm-title");
    title.set_xalign(0.0);
    hdr.pack_start(&title, true, true, 0);

    let btn_close = gtk::Button::with_label("×");
    btn_close.style_context().add_class("qm-btn-close");
    {
        let daemon_c = daemon.clone();
        btn_close.connect_clicked(move |_| {
            daemon_c.borrow_mut().close_quick_popup();
        });
    }
    hdr.pack_end(&btn_close, false, false, 0);
    vbox.pack_start(&hdr, false, false, 0);

    // Audio section
    if comps.show_quick_popup_audio {
        let cur_vol = audio_cfg.master_volume;
        let muted = audio_cfg.muted;
        let vol_hdr = gtk::Box::new(gtk::Orientation::Horizontal, 6);
        let vol_text = if muted {
            format!("{}: {}", tr(lang, "volume"), tr(lang, "muted"))
        } else {
            format!("{}: {}%", tr(lang, "volume"), cur_vol)
        };
        let vol_lbl = gtk::Label::new(Some(&vol_text));
        vol_lbl.style_context().add_class("qm-label");
        vol_lbl.set_xalign(0.0);
        vol_hdr.pack_start(&vol_lbl, true, true, 0);

        let btn_mute =
            gtk::Button::with_label(if muted { tr(lang, "unmute") } else { tr(lang, "mute") });
        btn_mute.style_context().add_class("qm-btn");
        {
            let daemon_c = daemon.clone();
            let vol_lbl_c = vol_lbl.clone();
            btn_mute.connect_clicked(move |btn| {
                let mut d = daemon_c.borrow_mut();
                let next_m = !d.state.config.audio.muted;
                d.state.set_muted(next_m);
                let v = d.state.config.audio.master_volume;
                btn.set_label(if next_m { tr(lang, "unmute") } else { tr(lang, "mute") });
                let txt = if next_m {
                    format!("{}: {}", tr(lang, "volume"), tr(lang, "muted"))
                } else {
                    format!("{}: {}%", tr(lang, "volume"), v)
                };
                vol_lbl_c.set_label(&txt);
            });
        }
        vol_hdr.pack_end(&btn_mute, false, false, 0);
        vbox.pack_start(&vol_hdr, false, false, 0);

        let adj = gtk::Adjustment::new(cur_vol as f64, 0.0, 100.0, 1.0, 10.0, 0.0);
        let scale = gtk::Scale::new(gtk::Orientation::Horizontal, Some(&adj));
        scale.set_draw_value(false);
        scale.set_hexpand(true);
        {
            let daemon_c = daemon.clone();
            let vol_lbl_c = vol_lbl.clone();
            let btn_mute_c = btn_mute.clone();
            scale.connect_value_changed(move |sc| {
                let val = sc.value().round() as u32;
                let mut d = daemon_c.borrow_mut();
                d.state.config.audio.master_volume = val;
                if val > 0 {
                    d.state.config.audio.muted = false;
                    btn_mute_c.set_label(tr(lang, "mute"));
                }
                vol_lbl_c.set_label(&format!("{}: {}%", tr(lang, "volume"), val));
            });
        }
        {
            let daemon_c = daemon.clone();
            scale.connect_button_release_event(move |sc, _| {
                let val = sc.value().round() as u32;
                let mut d = daemon_c.borrow_mut();
                d.state.set_volume(val);
                d.audio.play_ui(&d.state.config.audio);
                glib::Propagation::Proceed
            });
        }
        vbox.pack_start(&scale, false, false, 0);

        // Sound bundles FlowBox
        let t_grid = gtk::FlowBox::new();
        t_grid.set_max_children_per_line(4);
        t_grid.set_selection_mode(gtk::SelectionMode::None);
        let cur_bundle = audio_cfg
            .active_bundle_id
            .clone()
            .unwrap_or_else(|| audio_cfg.timbre.as_str().to_string());
        let bundle_btns: Rc<RefCell<Vec<(String, gtk::Button)>>> = Rc::new(RefCell::new(Vec::new()));

        let mut bundle_entries: Vec<(String, String)> = vec![
            ("water".to_string(), tr(lang, "timbre_water").to_string()),
            ("wood-paper".to_string(), tr(lang, "timbre_wood").to_string()),
            ("arcade-8bit".to_string(), tr(lang, "timbre_8bit").to_string()),
            ("minimal".to_string(), tr(lang, "timbre_minimal").to_string()),
        ];
        if let Some(ref map) = audio_cfg.sound_bundles {
            for (cid, bdata) in map {
                if !bundle_entries.iter().any(|(id, _)| id == cid) {
                    let label: String = bdata.name.chars().take(10).collect();
                    bundle_entries.push((cid.clone(), label));
                }
            }
        }

        for (bid, blabel) in bundle_entries {
            let b = gtk::Button::with_label(&blabel);
            b.style_context().add_class(if cur_bundle == bid {
                "qm-btn-active"
            } else {
                "qm-btn"
            });
            bundle_btns.borrow_mut().push((bid.clone(), b.clone()));
            let daemon_c = daemon.clone();
            let btns_c = bundle_btns.clone();
            let bid_c = bid.clone();
            b.connect_clicked(move |_| {
                {
                    let mut d = daemon_c.borrow_mut();
                    d.state.set_sound_bundle(&bid_c);
                    d.audio.play_stamp(&d.state.config.audio);
                }
                for (k, btn_ref) in btns_c.borrow().iter() {
                    let sc = btn_ref.style_context();
                    sc.remove_class("qm-btn-active");
                    sc.remove_class("qm-btn");
                    sc.add_class(if k == &bid_c { "qm-btn-active" } else { "qm-btn" });
                }
            });
            t_grid.add(&b);
        }
        vbox.pack_start(&t_grid, false, false, 0);
    }

    // Fall height section
    if comps.show_quick_popup_fall {
        let f_lbl = gtk::Label::new(Some(tr(lang, "fall_height")));
        f_lbl.style_context().add_class("qm-label");
        f_lbl.set_xalign(0.0);
        vbox.pack_start(&f_lbl, false, false, 0);

        let f_row = gtk::Box::new(gtk::Orientation::Horizontal, 4);
        let fall_btns: Rc<RefCell<Vec<(u32, gtk::Button)>>> = Rc::new(RefCell::new(Vec::new()));
        let fall_opts = [
            (160u32, "160px"),
            (300u32, "300px"),
            (500u32, "500px"),
            (0u32, tr(lang, "fall_bottom")),
        ];
        for (fval, flbl) in fall_opts {
            let b = gtk::Button::with_label(flbl);
            b.style_context().add_class(if fall_px == fval {
                "qm-btn-active"
            } else {
                "qm-btn"
            });
            fall_btns.borrow_mut().push((fval, b.clone()));
            let daemon_c = daemon.clone();
            let btns_c = fall_btns.clone();
            b.connect_clicked(move |_| {
                daemon_c.borrow_mut().state.set_fall_distance(fval);
                for (k, btn_ref) in btns_c.borrow().iter() {
                    let sc = btn_ref.style_context();
                    sc.remove_class("qm-btn-active");
                    sc.remove_class("qm-btn");
                    sc.add_class(if *k == fval { "qm-btn-active" } else { "qm-btn" });
                }
            });
            f_row.pack_start(&b, true, true, 0);
        }
        vbox.pack_start(&f_row, false, false, 0);
    }

    // Rain display scope section (CLI window only vs All screens)
    {
        let r_lbl = gtk::Label::new(Some(tr(lang, "rain_scope")));
        r_lbl.style_context().add_class("qm-label");
        r_lbl.set_xalign(0.0);
        vbox.pack_start(&r_lbl, false, false, 0);

        let r_row = gtk::Box::new(gtk::Orientation::Horizontal, 4);
        let rain_btns: Rc<RefCell<Vec<(RainScope, gtk::Button)>>> =
            Rc::new(RefCell::new(Vec::new()));
        let rain_opts = [
            (RainScope::CliWindow, tr(lang, "rain_scope_cli")),
            (RainScope::Everywhere, tr(lang, "rain_scope_everywhere")),
        ];
        for (rval, rlbl) in rain_opts {
            let b = gtk::Button::with_label(rlbl);
            b.style_context().add_class(if cur_rain_scope == rval {
                "qm-btn-active"
            } else {
                "qm-btn"
            });
            rain_btns.borrow_mut().push((rval, b.clone()));
            let daemon_c = daemon.clone();
            let btns_c = rain_btns.clone();
            b.connect_clicked(move |_| {
                daemon_c.borrow_mut().state.set_rain_scope(rval);
                for (k, btn_ref) in btns_c.borrow().iter() {
                    let sc = btn_ref.style_context();
                    sc.remove_class("qm-btn-active");
                    sc.remove_class("qm-btn");
                    sc.add_class(if *k == rval {
                        "qm-btn-active"
                    } else {
                        "qm-btn"
                    });
                }
            });
            r_row.pack_start(&b, true, true, 0);
        }
        vbox.pack_start(&r_row, false, false, 0);
    }

    // Item switcher section
    if comps.show_quick_popup_items {
        let i_lbl = gtk::Label::new(Some(tr(lang, "pick_item")));
        i_lbl.style_context().add_class("qm-label");
        i_lbl.set_xalign(0.0);
        vbox.pack_start(&i_lbl, false, false, 0);

        let scroll = gtk::ScrolledWindow::new(gtk::Adjustment::NONE, gtk::Adjustment::NONE);
        scroll.set_policy(gtk::PolicyType::Never, gtk::PolicyType::Automatic);
        scroll.set_min_content_height(96);

        let item_grid = gtk::FlowBox::new();
        item_grid.set_max_children_per_line(2);
        item_grid.set_selection_mode(gtk::SelectionMode::None);
        let item_btns: Rc<RefCell<Vec<(String, gtk::Button)>>> = Rc::new(RefCell::new(Vec::new()));

        let mut all_entries: Vec<(String, String)> = default_items()
            .into_iter()
            .map(|it| {
                let name = item_name(lang, &it.id, Some(&it.name));
                (it.id, name)
            })
            .collect();
        for cust in custom_items {
            let cname: String = cust.name.chars().take(14).collect();
            all_entries.push((cust.id, cname));
        }

        for (iid, ilabel) in all_entries {
            let b = gtk::Button::with_label(&ilabel);
            b.style_context().add_class(if iid == cur_item_id {
                "qm-btn-active"
            } else {
                "qm-btn"
            });
            item_btns.borrow_mut().push((iid.clone(), b.clone()));
            let daemon_c = daemon.clone();
            let btns_c = item_btns.clone();
            let iid_c = iid.clone();
            b.connect_clicked(move |_| {
                {
                    let mut d = daemon_c.borrow_mut();
                    d.state.set_selected_item(&iid_c);
                    d.sprites.clear();
                    for w in d.icon_widgets.values() {
                        w.borrow().area.queue_draw();
                    }
                }
                for (k, btn_ref) in btns_c.borrow().iter() {
                    let sc = btn_ref.style_context();
                    sc.remove_class("qm-btn-active");
                    sc.remove_class("qm-btn");
                    sc.add_class(if k == &iid_c { "qm-btn-active" } else { "qm-btn" });
                }
            });
            item_grid.add(&b);
        }
        scroll.add(&item_grid);
        vbox.pack_start(&scroll, true, true, 0);
    }

    // Open Studio button
    let btn_studio = gtk::Button::with_label(tr(lang, "open_studio"));
    btn_studio.style_context().add_class("qm-btn-gold");
    {
        let daemon_c = daemon.clone();
        btn_studio.connect_clicked(move |_| {
            let mut d = daemon_c.borrow_mut();
            d.close_quick_popup();
            d.launch_studio();
        });
    }
    vbox.pack_start(&btn_studio, false, false, 0);

    // Action row: Spam / Reset / Save pos
    let act_row = gtk::Box::new(gtk::Orientation::Horizontal, 4);
    {
        let btn_spam = gtk::Button::with_label(tr(lang, "test_drop"));
        btn_spam.style_context().add_class("qm-btn");
        let daemon_c = daemon.clone();
        let addr_c = addr.clone();
        btn_spam.connect_clicked(move |_| {
            {
                let d = daemon_c.borrow();
                d.audio.play_stamp(&d.state.config.audio);
            }
            spawn_rain_for_target(daemon_c.clone(), RainTarget::Window(addr_c.clone()), 1);
        });
        act_row.pack_start(&btn_spam, true, true, 0);
    }
    {
        let btn_reset = gtk::Button::with_label(tr(lang, "reset"));
        btn_reset.style_context().add_class("qm-btn");
        let daemon_c = daemon.clone();
        let widget_c = widget.clone();
        let addr_c = addr.clone();
        btn_reset.connect_clicked(move |_| {
            let app_id = widget_c.borrow().win_info.app_id;
            daemon_c
                .borrow_mut()
                .state
                .reset_window_session(&addr_c, app_id);
            sync_windows(daemon_c.clone());
            for w in daemon_c.borrow().icon_widgets.values() {
                w.borrow().area.queue_draw();
            }
        });
        act_row.pack_start(&btn_reset, true, true, 0);
    }
    {
        let btn_save = gtk::Button::with_label(tr(lang, "save_anchor"));
        btn_save.style_context().add_class("qm-btn");
        let daemon_c = daemon.clone();
        let widget_c = widget.clone();
        btn_save.connect_clicked(move |_| {
            let anchor = widget_c.borrow().relative_anchor();
            daemon_c.borrow_mut().state.save_default_anchor(anchor);
            sync_windows(daemon_c.clone());
        });
        act_row.pack_start(&btn_save, true, true, 0);
    }
    vbox.pack_start(&act_row, false, false, 0);

    // Visibility row: Hide this icon / Quit all
    let vis_row = gtk::Box::new(gtk::Orientation::Horizontal, 4);
    {
        let btn_hide = gtk::Button::with_label(tr(lang, "hide_icon"));
        btn_hide.style_context().add_class("qm-btn");
        let daemon_c = daemon.clone();
        let widget_c = widget.clone();
        btn_hide.connect_clicked(move |_| {
            let (addr, label) = {
                let w = widget_c.borrow();
                let addr = w.win_info.address.clone();
                let label = if addr == PINNED_DESKTOP_ADDR {
                    "Desktop (Pinned)".to_string()
                } else {
                    let cls = if !w.win_info.class_name.is_empty() {
                        w.win_info.class_name.as_str()
                    } else {
                        "window"
                    };
                    let ttl: String = w.win_info.title.trim().chars().take(28).collect();
                    if ttl.is_empty() {
                        cls.to_string()
                    } else {
                        format!("{cls} · {ttl}")
                    }
                };
                (addr, label)
            };
            {
                let mut d = daemon_c.borrow_mut();
                let key = d.state.offset_key_for(&addr);
                d.state.hide_window_icon(&key, &label);
                d.close_quick_popup();
            }
            sync_windows(daemon_c.clone());
        });
        vis_row.pack_start(&btn_hide, true, true, 0);
    }
    {
        let btn_quit = gtk::Button::with_label(tr(lang, "quit"));
        btn_quit.style_context().add_class("qm-btn");
        btn_quit.connect_clicked(|_| {
            gtk::main_quit();
        });
        vis_row.pack_start(&btn_quit, true, true, 0);
    }
    vbox.pack_start(&vis_row, false, false, 0);

    win.add(&vbox);
    {
        let daemon_c = daemon.clone();
        win.connect_key_press_event(move |_w, kev| {
            if kev.keyval() == gdk::keys::constants::Escape {
                daemon_c.borrow_mut().close_quick_popup();
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
    }
    win.show_all();
    daemon.borrow_mut().quick_popup = Some(win);
}

fn handle_config_reload(daemon: Rc<RefCell<DaemonInner>>) {
    let reopen_addr = {
        let mut d = daemon.borrow_mut();
        d.sprites.clear();
        d.popup_anchor_addr.clone()
    };
    sync_windows(daemon.clone());

    let reopen_widget = {
        let d = daemon.borrow();
        let (art_size, win_size, _) = d.state.icon_metrics();
        for (addr, w) in &d.icon_widgets {
            let anchor = d.state.anchor_for_window(addr);
            w.borrow_mut().sync_size(art_size, win_size, anchor);
        }
        reopen_addr.and_then(|a| {
            if d.quick_popup.is_some() {
                d.icon_widgets.get(&a).cloned()
            } else {
                None
            }
        })
    };

    if let Some(w_rc) = reopen_widget {
        open_quick_popup(daemon, w_rc);
    } else if daemon.borrow().quick_popup.is_some() {
        daemon.borrow_mut().close_quick_popup();
    }
}

fn dispatch_action(daemon: Rc<RefCell<DaemonInner>>, action: OverlayAction) {
    match action {
        OverlayAction::None => {}
        OverlayAction::Quit => {
            gtk::main_quit();
        }
        OverlayAction::ConfigUpdated => {
            handle_config_reload(daemon);
        }
        OverlayAction::SyncAndRedraw { address } => {
            sync_windows(daemon.clone());
            let d = daemon.borrow();
            if let Some(addr) = address {
                if let Some(w) = d.icon_widgets.get(&addr) {
                    w.borrow().area.queue_draw();
                }
            } else {
                for w in d.icon_widgets.values() {
                    w.borrow().area.queue_draw();
                }
            }
        }
        OverlayAction::TurnDelta {
            address,
            app_id,
            spawn_count,
            fill_ratio,
        } => {
            sync_windows(daemon.clone());
            let rain_target = {
                let d = daemon.borrow();
                let is_per_cli = d.state.config.quota_scope == QuotaScope::PerCli;
                if is_per_cli && app_id.is_some() {
                    for (w_addr, w) in &d.icon_widgets {
                        if w.borrow().win_info.app_id == app_id
                            || address.as_deref() == Some(w_addr.as_str())
                        {
                            w.borrow().area.queue_draw();
                        }
                    }
                } else if let Some(ref addr) = address {
                    if let Some(w) = d.icon_widgets.get(addr) {
                        w.borrow().area.queue_draw();
                    }
                }
                let visible_widgets: Vec<(String, Option<TrackedAppId>)> = d
                    .icon_widgets
                    .iter()
                    .map(|(k, w)| (k.clone(), w.borrow().win_info.app_id))
                    .collect();
                let target = d.state.resolve_turn_delta_rain_target(
                    address.as_deref(),
                    app_id,
                    &visible_widgets,
                );
                match &target {
                    RainTarget::Window(_) => {
                        if spawn_count > 0 {
                            d.audio.play_stamp(&d.state.config.audio);
                        } else {
                            d.audio.play_progress(fill_ratio as f32, &d.state.config.audio);
                        }
                    }
                    RainTarget::FocusedMonitor => {
                        if spawn_count > 0 {
                            d.audio.play_stamp(&d.state.config.audio);
                        }
                    }
                    RainTarget::Skip => {}
                }
                target
            };
            if spawn_count > 0 && rain_target != RainTarget::Skip {
                spawn_rain_for_target(daemon, rain_target, spawn_count);
            }
        }
        OverlayAction::TestRain {
            address,
            spawn_count,
        } => {
            sync_windows(daemon.clone());
            let rain_target = {
                let d = daemon.borrow();
                let visible_widgets: Vec<(String, Option<TrackedAppId>)> = d
                    .icon_widgets
                    .iter()
                    .map(|(k, w)| (k.clone(), w.borrow().win_info.app_id))
                    .collect();
                d.audio.play_stamp(&d.state.config.audio);
                d.state
                    .resolve_test_rain_target(address.as_deref(), &visible_widgets)
            };
            spawn_rain_for_target(daemon, rain_target, spawn_count);
        }
        OverlayAction::ShowDailySummary(summary) => {
            show_daily_summary_toast(daemon, *summary);
        }
    }
}

fn show_daily_summary_toast(daemon: Rc<RefCell<DaemonInner>>, summary: DailySummaryPayload) {
    let (lang, is_dark, currency, vnd_rate, primary_gdk_mon) = {
        let mut d = daemon.borrow_mut();
        d.close_daily_toast();
        if let Some(screen) = gdk::Screen::default() {
            if let Some(old_css) = d.daily_toast_css.take() {
                gtk::StyleContext::remove_provider_for_screen(&screen, &old_css);
            }
        }
        if d.monitors_by_id.is_empty() {
            d.refresh_monitors();
        }
        let gdk_mon = d
            .monitors_by_id
            .values()
            .next()
            .and_then(|m| m.gdk_monitor.clone());
        (
            get_lang(&d.state.config),
            d.state.config.theme == ThemeMode::Dark,
            d.state.config.currency,
            d.state.config.vnd_rate,
            gdk_mon,
        )
    };

    let css = gtk::CssProvider::new();
    let css_data = if is_dark {
        r#"
        window.qm-toast { background-color: #1A1612; background-image: none; border: 2px solid #D4A548; border-radius: 12px; }
        .qm-toast-title { color: #F3CA68; font-weight: 800; font-size: 12px; }
        .qm-toast-main { color: #F4EDE0; font-weight: 800; font-size: 13px; }
        .qm-toast-sub { color: #C4B49A; font-weight: 600; font-size: 11px; }
        .qm-toast-pill { background-color: #2F271E; color: #F7DA7E; border: 1px solid #5A4A35; border-radius: 6px; padding: 2px 7px; font-weight: 700; font-size: 10px; }
        button.qm-toast-close { background-color: #351715; background-image: none; color: #F87171; border: 1.5px solid #D4A548; border-radius: 6px; padding: 1px 7px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
        button.qm-toast-close:hover { background-color: #C93B2B; color: #FFFCF5; }
        button.qm-toast-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 7px; padding: 5px 10px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        "#
    } else {
        r#"
        window.qm-toast { background-color: #FFFCF5; background-image: none; border: 2px solid #241C14; border-radius: 12px; }
        .qm-toast-title { color: #8F5E08; font-weight: 800; font-size: 12px; }
        .qm-toast-main { color: #241C14; font-weight: 800; font-size: 13px; }
        .qm-toast-sub { color: #5C4E3C; font-weight: 600; font-size: 11px; }
        .qm-toast-pill { background-color: #F7DA7E; color: #241C14; border: 1px solid #241C14; border-radius: 6px; padding: 2px 7px; font-weight: 700; font-size: 10px; }
        button.qm-toast-close { background-color: #FDECE8; background-image: none; color: #8F2318; border: 1.5px solid #241C14; border-radius: 6px; padding: 1px 7px; font-weight: 800; font-size: 12px; text-shadow: none; box-shadow: none; }
        button.qm-toast-close:hover { background-color: #C93B2B; color: #FFFCF5; }
        button.qm-toast-gold { background-color: #E5B33A; background-image: none; color: #241C14; border: 1.5px solid #241C14; border-radius: 7px; padding: 5px 10px; font-weight: 800; font-size: 11px; text-shadow: none; box-shadow: none; }
        "#
    };
    let _ = css.load_from_data(css_data.as_bytes());
    if let Some(screen) = gdk::Screen::default() {
        gtk::StyleContext::add_provider_for_screen(
            &screen,
            &css,
            gtk::STYLE_PROVIDER_PRIORITY_USER,
        );
        daemon.borrow_mut().daily_toast_css = Some(css);
    }

    let win = gtk::Window::new(gtk::WindowType::Toplevel);
    win.style_context().add_class("qm-toast");
    win.set_decorated(false);
    win.set_accept_focus(false);
    win.set_focus_on_map(false);
    win.set_size_request(340, -1);

    if layer_shell::is_supported() {
        layer_shell::init_for_window(&win);
        layer_shell::set_layer(&win, Layer::Overlay);
        layer_shell::set_namespace(&win, "quota-memes-daily-summary");
        layer_shell::set_keyboard_mode(&win, KeyboardMode::None);
        layer_shell::set_exclusive_zone(&win, -1);
        if let Some(gm) = primary_gdk_mon.as_ref() {
            layer_shell::set_monitor(&win, Some(gm));
        }
        layer_shell::set_anchor(&win, Edge::Bottom, true);
        layer_shell::set_anchor(&win, Edge::Right, true);
        layer_shell::set_margin(&win, Edge::Bottom, 18);
        layer_shell::set_margin(&win, Edge::Right, 18);
    }

    let vbox = gtk::Box::new(gtk::Orientation::Vertical, 8);
    vbox.set_margin_top(12);
    vbox.set_margin_bottom(12);
    vbox.set_margin_start(12);
    vbox.set_margin_end(12);

    // Header
    let hdr = gtk::Box::new(gtk::Orientation::Horizontal, 6);
    let title_str = match (lang, summary.is_catchup) {
        (LanguageCode::Vi, true) => format!("Tổng kết ngày hôm qua · {}", summary.date),
        (LanguageCode::Vi, false) => format!("Tổng kết cuối ngày · {}", summary.date),
        (LanguageCode::En, true) => format!("Yesterday's Summary · {}", summary.date),
        (LanguageCode::En, false) => format!("Daily Summary · {}", summary.date),
    };
    let title_lbl = gtk::Label::new(Some(&title_str));
    title_lbl.style_context().add_class("qm-toast-title");
    title_lbl.set_xalign(0.0);
    hdr.pack_start(&title_lbl, true, true, 0);

    let btn_close = gtk::Button::with_label("×");
    btn_close.style_context().add_class("qm-toast-close");
    {
        let daemon_c = daemon.clone();
        btn_close.connect_clicked(move |_| {
            daemon_c.borrow_mut().close_daily_toast();
        });
    }
    hdr.pack_end(&btn_close, false, false, 0);
    vbox.pack_start(&hdr, false, false, 0);

    // Body: Sprite + Stats
    let body = gtk::Box::new(gtk::Orientation::Horizontal, 10);
    let sprite_area = gtk::DrawingArea::new();
    sprite_area.set_size_request(44, 44);
    {
        let daemon_c = daemon.clone();
        let item_c = summary.item.clone();
        sprite_area.connect_draw(move |_area, ctx| {
            let mut d = daemon_c.borrow_mut();
            if let Some(surf) = d.sprites.get_surface(&item_c, 40) {
                let _ = ctx.set_source_surface(&surf, 2.0, 2.0);
                let _ = ctx.paint();
            }
            glib::Propagation::Proceed
        });
    }
    body.pack_start(&sprite_area, false, false, 0);

    let stats_box = gtk::Box::new(gtk::Orientation::Vertical, 4);
    let item_label = item_name(lang, &summary.item.id, Some(&summary.item.name));
    let conv_text = format!(
        "{:.2} {} · +{}",
        summary.exact_units, item_label, summary.whole_count
    );
    let conv_lbl = gtk::Label::new(Some(&conv_text));
    conv_lbl.style_context().add_class("qm-toast-main");
    conv_lbl.set_xalign(0.0);
    conv_lbl.set_line_wrap(true);
    stats_box.pack_start(&conv_lbl, false, false, 0);

    let money_str = format_money(summary.total_spent_usd, currency, vnd_rate);
    let tok_str = format_compact_tokens(summary.total_tokens as f64);
    let sub_text = format!("{money_str} · {tok_str} tokens");
    let sub_lbl = gtk::Label::new(Some(&sub_text));
    sub_lbl.style_context().add_class("qm-toast-sub");
    sub_lbl.set_xalign(0.0);
    stats_box.pack_start(&sub_lbl, false, false, 0);

    if let Some((top_app, top_usd, _)) = summary.top_apps.first() {
        let top_money = format_money(*top_usd, currency, vnd_rate);
        let pill_text = format!("Top CLI: {top_app} · {top_money}");
        let pill = gtk::Label::new(Some(&pill_text));
        pill.style_context().add_class("qm-toast-pill");
        pill.set_halign(gtk::Align::Start);
        stats_box.pack_start(&pill, false, false, 0);
    }

    body.pack_start(&stats_box, true, true, 0);
    vbox.pack_start(&body, false, false, 0);

    // Studio history button
    let studio_lbl = if lang == LanguageCode::Vi {
        "Xem lịch sử (Studio)"
    } else {
        "View History (Studio)"
    };
    let btn_studio = gtk::Button::with_label(studio_lbl);
    btn_studio.style_context().add_class("qm-toast-gold");
    {
        let daemon_c = daemon.clone();
        btn_studio.connect_clicked(move |_| {
            let mut d = daemon_c.borrow_mut();
            d.close_daily_toast();
            d.launch_studio();
        });
    }
    vbox.pack_start(&btn_studio, false, false, 0);

    win.add(&vbox);
    win.show_all();

    let win_ref = win.clone();
    daemon.borrow_mut().daily_toast = Some(win);

    // Auto-dismiss after 18s without stealing keyboard focus
    let daemon_c = daemon.clone();
    glib::timeout_add_local_once(Duration::from_secs(18), move || {
        let mut d = daemon_c.borrow_mut();
        let is_same = d
            .daily_toast
            .as_ref()
            .map(|w| w == &win_ref)
            .unwrap_or(false);
        if is_same {
            d.close_daily_toast();
        }
    });
}

pub fn run() {
    // Single-instance check
    let endpoint = get_ipc_endpoint();
    if is_overlay_running(Some(&endpoint)) {
        return;
    }

    if gtk::init().is_err() {
        eprintln!("quota-meme-overlay: failed to initialize GTK3");
        return;
    }

    let daemon = Rc::new(RefCell::new(DaemonInner::new()));
    {
        let mut d = daemon.borrow_mut();
        match IpcServer::bind(&endpoint) {
            Ok(server) => {
                d.ipc_server = Some(server);
                let _ = std::fs::write(&d.pid_path, std::process::id().to_string());
            }
            Err(e) => {
                eprintln!("quota-meme-overlay: failed to bind IPC server: {e}");
                return;
            }
        }
        d.start_hypr_socket();
        d.start_multi_app_watcher();
    }

    // Clean SIGTERM / SIGINT exit
    QUIT_REQUESTED.store(false, Ordering::Relaxed);
    unsafe {
        libc::signal(libc::SIGTERM, handle_term_signal as *const () as libc::sighandler_t);
        libc::signal(libc::SIGINT, handle_term_signal as *const () as libc::sighandler_t);
    }

    sync_windows(daemon.clone());

    // 40ms IPC + Hyprland socket poll + signal check
    {
        let daemon_c = daemon.clone();
        glib::timeout_add_local(Duration::from_millis(40), move || {
            if QUIT_REQUESTED.load(Ordering::Relaxed) {
                gtk::main_quit();
                return glib::ControlFlow::Break;
            }
            let (events, hypr_dirty) = {
                let mut d = daemon_c.borrow_mut();
                let evs = d
                    .ipc_server
                    .as_mut()
                    .map(|s| s.poll_events())
                    .unwrap_or_default();
                let dirty = d.poll_hypr_socket();
                (evs, dirty)
            };
            if hypr_dirty {
                sync_windows(daemon_c.clone());
            }
            for ev in events {
                let action = daemon_c.borrow_mut().state.apply_ipc_event(&ev);
                dispatch_action(daemon_c.clone(), action);
            }
            glib::ControlFlow::Continue
        });
    }

    // 500ms disk config safety net
    {
        let daemon_c = daemon.clone();
        glib::timeout_add_local(Duration::from_millis(500), move || {
            let changed = daemon_c.borrow_mut().state.poll_disk_config();
            if changed {
                handle_config_reload(daemon_c.clone());
            }
            glib::ControlFlow::Continue
        });
    }

    // 1200ms fallback window sync
    {
        let daemon_c = daemon.clone();
        glib::timeout_add_local(Duration::from_millis(1200), move || {
            sync_windows(daemon_c.clone());
            glib::ControlFlow::Continue
        });
    }

    gtk::main();
    daemon.borrow_mut().cleanup();
}

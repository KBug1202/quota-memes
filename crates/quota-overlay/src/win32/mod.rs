pub mod render;
pub mod tray;

use crate::physics::{
    plan_batches, spawn_particle, spawn_screen_particle, step_particles, RainParticle,
};
use crate::state::{
    clamp_anchor, OverlayAction, OverlayDaemonState, RainTarget, PINNED_DESKTOP_ADDR,
};
use crate::win32::render::{
    present_pixmap_to_layered_window, render_icon_pixmap, render_rain_pixmap, WinSpriteCache,
};
use crate::win32::tray::{
    add_tray_icon, is_windows_startup_enabled, remove_tray_icon, set_windows_startup_enabled,
    show_daily_summary_balloon, show_tray_context_menu, to_wide, CMD_TRAY_OPEN_STUDIO,
    CMD_TRAY_QUIT, CMD_TRAY_SYNC_PRICES, CMD_TRAY_TEST_RAIN, CMD_TRAY_TOGGLE_MUTE,
    CMD_TRAY_TOGGLE_STARTUP, WM_TRAY_ICON,
};
use quota_audio::FoleyAudioPlayer;
use quota_core::data::default_items;
use quota_core::i18n::{get_lang, item_name, tr};
use quota_core::ipc::{get_ipc_endpoint, is_overlay_running, IpcServer};
use quota_core::models::{
    CatalogItem, HyprlandWindowInfo, QuotaScope, RainScope, RelativeAnchor, TrackedAppId,
};
use quota_core::price_registry::maybe_auto_sync_pricing;
use quota_core::recalculate::{recalculate_all_costs, RecalculateOptions};
use quota_core::storage::{get_data_dir, get_overlay_pid_path, resolve_plugin_root};
use quota_core::window_matcher::scan_active_ai_windows;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use windows::core::{PCWSTR, w};
use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{ReleaseCapture, SetCapture};
use windows::Win32::UI::Shell::NIN_BALLOONUSERCLICK;
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
    DispatchMessageW, GetCursorPos, GetForegroundWindow, GetMessageW, GetSystemMetrics, KillTimer,
    PostQuitMessage, RegisterClassW, SetForegroundWindow, SetTimer, ShowWindow, TrackPopupMenu,
    TranslateMessage, MF_CHECKED, MF_POPUP, MF_SEPARATOR, MF_STRING, MF_UNCHECKED, MSG,
    HMENU, SM_CXSCREEN, SM_CYSCREEN, SW_SHOWNOACTIVATE, TPM_BOTTOMALIGN, TPM_LEFTALIGN, TPM_RETURNCMD,
    TPM_RIGHTBUTTON, WM_COMMAND, WM_DESTROY, WM_LBUTTONDBLCLK, WM_LBUTTONDOWN, WM_LBUTTONUP,
    WM_MOUSEMOVE, WM_RBUTTONUP, WM_TIMER, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const TIMER_IPC: usize = 1;
const TIMER_SYNC: usize = 2;
const TIMER_DISK: usize = 3;
const TIMER_RAIN: usize = 4;

const CMD_MUTE: usize = 3001;
const CMD_STUDIO: usize = 3002;
const CMD_SPAM: usize = 3003;
const CMD_RESET: usize = 3004;
const CMD_SAVE_ANCHOR: usize = 3005;
const CMD_HIDE: usize = 3006;
const CMD_QUIT: usize = 3007;
const CMD_RAIN_SCOPE_CLI: usize = 3008;
const CMD_RAIN_SCOPE_EVERYWHERE: usize = 3009;
const CMD_FALL_BASE: usize = 3100;
const CMD_BUNDLE_BASE: usize = 3200;
const CMD_ITEM_BASE: usize = 3300;
const FALL_VALS: [u32; 4] = [160, 300, 500, 0];

const CLASS_CONTROLLER: PCWSTR = w!("QuotaMemesControllerWnd");
const CLASS_ICON: PCWSTR = w!("QuotaMemesIconWnd");
const CLASS_RAIN: PCWSTR = w!("QuotaMemesRainWnd");

/// Icon popup menu plus the id tables needed to decode the chosen command.
struct IconQuickMenu {
    hmenu: HMENU,
    bundle_ids: Vec<(String, String)>,
    item_ids: Vec<(String, String)>,
}

struct WinIconWidget {
    hwnd: HWND,
    win_info: HyprlandWindowInfo,
    win_size: i32,
    art_size: i32,
    pos_x: i32,
    pos_y: i32,
    hovered: bool,
    dragging: bool,
    drag_offset_x: i32,
    drag_offset_y: i32,
    pulse_until: Option<Instant>,
}

impl WinIconWidget {
    fn relative_anchor(&self) -> RelativeAnchor {
        let ww = self.win_info.width.max(self.win_size);
        let wh = self.win_info.height.max(self.win_size);
        let avail_w = (ww - self.win_size).max(1) as f64;
        let avail_h = (wh - self.win_size).max(1) as f64;
        clamp_anchor(
            (self.pos_x - self.win_info.x) as f64 / avail_w,
            (self.pos_y - self.win_info.y) as f64 / avail_h,
        )
    }

    fn icon_center_in_window(&self) -> (f64, f64) {
        (
            (self.pos_x - self.win_info.x) as f64 + self.win_size as f64 / 2.0,
            (self.pos_y - self.win_info.y) as f64 + self.win_size as f64 / 2.0,
        )
    }
}

struct WinRainBurst {
    hwnd: HWND,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    origin_x: f64,
    origin_y: f64,
    screen_wide: bool,
    item: CatalogItem,
    fall_distance_px: u32,
    queued_batches: Vec<(Instant, u32)>,
    particles: Vec<RainParticle>,
    last_ts: Instant,
}

fn focused_monitor_rect() -> (i32, i32, i32, i32) {
    unsafe {
        let fg = GetForegroundWindow();
        let hmon = MonitorFromWindow(fg, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
            let r = mi.rcMonitor;
            return (
                r.left,
                r.top,
                (r.right - r.left).max(120),
                (r.bottom - r.top).max(120),
            );
        }
        let sw = GetSystemMetrics(SM_CXSCREEN).max(120);
        let sh = GetSystemMetrics(SM_CYSCREEN).max(120);
        (0, 0, sw, sh)
    }
}

struct WinDaemon {
    hinstance: HINSTANCE,
    ctrl_hwnd: HWND,
    state: OverlayDaemonState,
    audio: FoleyAudioPlayer,
    sprites: WinSpriteCache,
    ipc_server: Option<IpcServer>,
    watcher_proc: Option<Child>,
    icons: HashMap<String, WinIconWidget>,
    hwnd_to_addr: HashMap<isize, String>,
    rain_bursts: Vec<WinRainBurst>,
    pid_path: PathBuf,
    last_studio_launch: Option<Instant>,
}

thread_local! {
    static DAEMON: RefCell<Option<WinDaemon>> = const { RefCell::new(None) };
}

impl WinDaemon {
    fn new(hinstance: HINSTANCE, ctrl_hwnd: HWND, ipc_server: IpcServer) -> Self {
        let data_dir = get_data_dir();
        let plugin_root = resolve_plugin_root().unwrap_or_else(|| PathBuf::from("."));
        let items_dir = plugin_root.join("ui").join("items");
        let mut state = OverlayDaemonState::new(data_dir, plugin_root);
        state.hydrate_in_process();

        let mut daemon = Self {
            hinstance,
            ctrl_hwnd,
            state,
            audio: FoleyAudioPlayer::new(),
            sprites: WinSpriteCache::new(items_dir),
            ipc_server: Some(ipc_server),
            watcher_proc: None,
            icons: HashMap::new(),
            hwnd_to_addr: HashMap::new(),
            rain_bursts: Vec::new(),
            pid_path: get_overlay_pid_path(),
            last_studio_launch: None,
        };
        let _ = std::fs::write(&daemon.pid_path, std::process::id().to_string());
        daemon.start_watcher();
        daemon
    }

    fn start_watcher(&mut self) {
        let Some(bin) = OverlayDaemonState::resolve_sibling_binary("quota-meme") else {
            return;
        };
        if let Ok(child) = Command::new(bin)
            .arg("watch")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .env("QUOTA_MEMES_PLUGIN_ROOT", &self.state.plugin_root)
            .env("QUOTA_MEMES_HOME", &self.state.data_dir)
            .env("QUOTA_MEMES_WATCH_PARENT_PID", std::process::id().to_string())
            .spawn()
        {
            self.watcher_proc = Some(child);
        }
    }

    fn launch_studio(&mut self) {
        // A tray double-click delivers UP + DBLCLK + UP; open only one Studio window.
        if self
            .last_studio_launch
            .is_some_and(|t| t.elapsed() < Duration::from_secs(1))
        {
            return;
        }
        self.last_studio_launch = Some(Instant::now());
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

    fn redraw_icon(&mut self, addr: &str) {
        let Some(w) = self.icons.get(addr) else {
            return;
        };
        let (art_size, win_size, opacity) = self.state.icon_metrics();
        let (fill_ratio, count) = self.state.fill_and_count_for(addr, w.win_info.app_id);
        let pulsing = w
            .pulse_until
            .map(|until| Instant::now() < until)
            .unwrap_or(false);
        let hovered_or_dragging = w.hovered || w.dragging;
        let hwnd = w.hwnd;
        let px = w.pos_x;
        let py = w.pos_y;

        if let Some(pm) = render_icon_pixmap(
            &mut self.sprites,
            &self.state.item,
            &self.state.config.components,
            self.state.config.show_count_badge,
            art_size as u32,
            win_size as u32,
            opacity as f32,
            fill_ratio as f32,
            count,
            hovered_or_dragging,
            pulsing,
            self.state.reduced_fx,
        ) {
            present_pixmap_to_layered_window(hwnd, &pm, px, py);
        }
    }

    fn redraw_all_icons(&mut self) {
        let addrs: Vec<String> = self.icons.keys().cloned().collect();
        for addr in addrs {
            self.redraw_icon(&addr);
        }
    }

    fn sync_windows(&mut self) {
        let clients = scan_active_ai_windows();
        let (art_size, win_size, _) = self.state.icon_metrics();
        let mut visible: HashSet<String> = HashSet::new();
        let mut windows_to_apply: Vec<HyprlandWindowInfo> = Vec::new();

        for c in clients {
            if c.width < 100 || c.height < 80 {
                continue;
            }
            if !self.state.should_show_window(&c.address, c.app_id) {
                continue;
            }
            visible.insert(c.address.clone());
            windows_to_apply.push(c);
        }

        if self.state.config.always_show_icon
            && visible.is_empty()
            && !self.state.is_window_hidden(PINNED_DESKTOP_ADDR)
        {
            let (sw, sh) = unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
            visible.insert(PINNED_DESKTOP_ADDR.to_string());
            windows_to_apply.push(HyprlandWindowInfo {
                address: PINNED_DESKTOP_ADDR.to_string(),
                pid: std::process::id(),
                workspace_id: 1,
                monitor_id: 0,
                x: 0,
                y: 0,
                width: sw.max(800),
                height: sh.max(600),
                class_name: "desktop".to_string(),
                title: "Quota Memes".to_string(),
                app_id: Some(quota_core::models::TrackedAppId::AntigravityDesktop),
                cwd: None,
            });
        }

        // Remove stale windows
        let stale: Vec<String> = self
            .icons
            .keys()
            .filter(|a| !visible.contains(*a))
            .cloned()
            .collect();
        for addr in stale {
            if let Some(w) = self.icons.remove(&addr) {
                self.hwnd_to_addr.remove(&(w.hwnd.0 as isize));
                unsafe {
                    let _ = DestroyWindow(w.hwnd);
                }
            }
        }

        // Create or reposition
        for info in windows_to_apply {
            let anchor = self.state.anchor_for_window(&info.address);
            let ww = info.width.max(win_size);
            let wh = info.height.max(win_size);
            let avail_w = (ww - win_size).max(0) as f64;
            let avail_h = (wh - win_size).max(0) as f64;
            let target_x = info.x + (avail_w * anchor.rel_x.clamp(0.0, 1.0)) as i32;
            let target_y = info.y + (avail_h * anchor.rel_y.clamp(0.0, 1.0)) as i32;

            if let Some(existing) = self.icons.get_mut(&info.address) {
                existing.win_info = info.clone();
                existing.art_size = art_size;
                existing.win_size = win_size;
                if !existing.dragging {
                    existing.pos_x = target_x;
                    existing.pos_y = target_y;
                }
                let addr = info.address.clone();
                self.redraw_icon(&addr);
            } else {
                let hwnd = unsafe {
                    CreateWindowExW(
                        WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                        CLASS_ICON,
                        w!("QuotaMemesIcon"),
                        WS_POPUP,
                        target_x,
                        target_y,
                        win_size,
                        win_size,
                        None,
                        None,
                        Some(self.hinstance),
                        None,
                    )
                };
                if let Ok(hwnd) = hwnd {
                    unsafe {
                        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    }
                    self.hwnd_to_addr
                        .insert(hwnd.0 as isize, info.address.clone());
                    let addr = info.address.clone();
                    self.icons.insert(
                        addr.clone(),
                        WinIconWidget {
                            hwnd,
                            win_info: info,
                            win_size,
                            art_size,
                            pos_x: target_x,
                            pos_y: target_y,
                            hovered: false,
                            dragging: false,
                            drag_offset_x: 0,
                            drag_offset_y: 0,
                            pulse_until: None,
                        },
                    );
                    self.redraw_icon(&addr);
                }
            }
        }
    }

    fn visible_widgets(&self) -> Vec<(String, Option<TrackedAppId>)> {
        self.icons
            .iter()
            .map(|(k, w)| (k.clone(), w.win_info.app_id))
            .collect()
    }

    fn spawn_rain(&mut self, target: RainTarget, spawn_count: u32) {
        if target == RainTarget::Skip
            || self.state.reduced_fx
            || spawn_count == 0
            || !self.state.config.components.show_rain_effect
        {
            return;
        }

        let (rx, ry, rw, rh, ox, oy, screen_wide) = match target {
            RainTarget::Skip => return,
            RainTarget::Window(ref addr) => {
                if self.state.is_window_hidden(addr) {
                    return;
                }
                if let Some(w) = self.icons.get_mut(addr) {
                    w.pulse_until = Some(Instant::now() + Duration::from_millis(350));
                    let (cx, cy) = w.icon_center_in_window();
                    let res = (
                        w.win_info.x,
                        w.win_info.y,
                        w.win_info.width.max(120),
                        w.win_info.height.max(120),
                        cx,
                        cy,
                        false,
                    );
                    self.redraw_icon(addr);
                    res
                } else {
                    return;
                }
            }
            RainTarget::FocusedMonitor => {
                let (mx, my, mw, mh) = focused_monitor_rect();
                (mx, my, mw, mh, mw as f64 / 2.0, 36.0, true)
            }
        };

        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_TRANSPARENT
                    | WS_EX_TOPMOST
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOOLWINDOW,
                CLASS_RAIN,
                w!("QuotaMemesRain"),
                WS_POPUP,
                rx,
                ry,
                rw,
                rh,
                None,
                None,
                Some(self.hinstance),
                None,
            )
        };
        let Ok(hwnd) = hwnd else {
            return;
        };
        unsafe {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }

        let now = Instant::now();
        let queued_batches: Vec<(Instant, u32)> = plan_batches(spawn_count)
            .into_iter()
            .enumerate()
            .map(|(idx, b)| (now + Duration::from_millis((idx as u64) * 45), b))
            .collect();

        self.rain_bursts.push(WinRainBurst {
            hwnd,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            origin_x: ox,
            origin_y: oy,
            screen_wide,
            item: self.state.item.clone(),
            fall_distance_px: self.state.config.fall_distance_px,
            queued_batches,
            particles: Vec::new(),
            last_ts: now,
        });
    }

    fn tick_rain(&mut self) {
        if self.rain_bursts.is_empty() {
            return;
        }
        let now = Instant::now();
        let mut finished_hwnds = Vec::new();
        let mut all_bounced = Vec::new();

        for burst in &mut self.rain_bursts {
            let mut remaining = Vec::new();
            for (due, batch) in burst.queued_batches.drain(..) {
                if now >= due {
                    let p = if burst.screen_wide {
                        spawn_screen_particle(
                            burst.item.clone(),
                            batch,
                            burst.width as f64,
                            burst.height as f64,
                            burst.fall_distance_px,
                        )
                    } else {
                        spawn_particle(
                            burst.item.clone(),
                            batch,
                            burst.origin_x,
                            burst.origin_y,
                            burst.width as f64,
                            burst.height as f64,
                            burst.fall_distance_px,
                        )
                    };
                    burst.particles.push(p);
                } else {
                    remaining.push((due, batch));
                }
            }
            burst.queued_batches = remaining;

            let dt = now
                .duration_since(burst.last_ts)
                .as_secs_f64()
                .clamp(0.004, 0.04);
            burst.last_ts = now;
            let bounced = step_particles(
                &mut burst.particles,
                dt,
                burst.width as f64,
                burst.height as f64,
                burst.fall_distance_px,
            );
            all_bounced.extend(bounced);

            if let Some(pm) = render_rain_pixmap(
                &mut self.sprites,
                &burst.particles,
                burst.width as u32,
                burst.height as u32,
            ) {
                present_pixmap_to_layered_window(burst.hwnd, &pm, burst.x, burst.y);
            }

            if burst.particles.is_empty() && burst.queued_batches.is_empty() {
                finished_hwnds.push(burst.hwnd);
            }
        }

        for batch in all_bounced {
            self.audio.play_bounce(batch, &self.state.config.audio);
        }

        if !finished_hwnds.is_empty() {
            self.rain_bursts.retain(|b| !finished_hwnds.contains(&b.hwnd));
            for hwnd in finished_hwnds {
                unsafe {
                    let _ = DestroyWindow(hwnd);
                }
            }
        }
    }

    fn dispatch_action(&mut self, action: OverlayAction) {
        match action {
            OverlayAction::None => {}
            OverlayAction::Quit => unsafe {
                PostQuitMessage(0);
            },
            OverlayAction::ConfigUpdated => {
                self.sprites.clear();
                self.sync_windows();
                self.redraw_all_icons();
            }
            OverlayAction::SyncAndRedraw { address } => {
                self.sync_windows();
                if let Some(addr) = address {
                    self.redraw_icon(&addr);
                } else {
                    self.redraw_all_icons();
                }
            }
            OverlayAction::TurnDelta {
                address,
                app_id,
                spawn_count,
                fill_ratio,
            } => {
                self.sync_windows();
                let is_per_cli = self.state.config.quota_scope == QuotaScope::PerCli;
                if is_per_cli && app_id.is_some() {
                    let matching: Vec<String> = self
                        .icons
                        .iter()
                        .filter(|(w_addr, w)| {
                            w.win_info.app_id == app_id
                                || address.as_deref() == Some(w_addr.as_str())
                        })
                        .map(|(k, _)| k.clone())
                        .collect();
                    for m_addr in matching {
                        self.redraw_icon(&m_addr);
                    }
                } else if let Some(ref addr) = address {
                    self.redraw_icon(addr);
                }

                let visible = self.visible_widgets();
                let target = self.state.resolve_turn_delta_rain_target(
                    address.as_deref(),
                    app_id,
                    &visible,
                );
                match target {
                    RainTarget::Window(_) => {
                        if spawn_count > 0 {
                            self.audio.play_stamp(&self.state.config.audio);
                            self.spawn_rain(target, spawn_count);
                        } else {
                            self.audio
                                .play_progress(fill_ratio as f32, &self.state.config.audio);
                        }
                    }
                    RainTarget::FocusedMonitor => {
                        if spawn_count > 0 {
                            self.audio.play_stamp(&self.state.config.audio);
                            self.spawn_rain(target, spawn_count);
                        }
                    }
                    RainTarget::Skip => {}
                }
            }
            OverlayAction::TestRain {
                address,
                spawn_count,
            } => {
                self.sync_windows();
                let visible = self.visible_widgets();
                let target = self
                    .state
                    .resolve_test_rain_target(address.as_deref(), &visible);
                self.audio.play_stamp(&self.state.config.audio);
                self.spawn_rain(target, spawn_count);
            }
            OverlayAction::ShowDailySummary(summary) => {
                show_daily_summary_balloon(
                    self.ctrl_hwnd,
                    get_lang(&self.state.config),
                    &summary,
                    self.state.config.currency,
                    self.state.config.vnd_rate,
                );
            }
        }
    }

    fn build_icon_quick_menu(&self) -> Option<IconQuickMenu> {
        let lang = get_lang(&self.state.config);
        let muted = self.state.config.audio.muted;
        let cur_fall = self.state.config.fall_distance_px;
        let cur_rain_scope = self.state.config.rain_scope;
        let cur_item = self.state.item.id.clone();
        let cur_bundle = self
            .state
            .config
            .audio
            .active_bundle_id
            .clone()
            .unwrap_or_else(|| self.state.config.audio.timbre.as_str().to_string());

        let mut bundle_ids: Vec<(String, String)> = vec![
            ("water".to_string(), tr(lang, "timbre_water").to_string()),
            ("wood-paper".to_string(), tr(lang, "timbre_wood").to_string()),
            ("arcade-8bit".to_string(), tr(lang, "timbre_8bit").to_string()),
            ("minimal".to_string(), tr(lang, "timbre_minimal").to_string()),
        ];
        if let Some(ref map) = self.state.config.audio.sound_bundles {
            for (cid, bdata) in map {
                if !bundle_ids.iter().any(|(id, _)| id == cid) {
                    bundle_ids.push((cid.clone(), bdata.name.clone()));
                }
            }
        }

        let mut item_ids: Vec<(String, String)> = default_items()
            .into_iter()
            .map(|it| (it.id.clone(), item_name(lang, &it.id, Some(&it.name))))
            .collect();
        for cust in &self.state.custom_items {
            item_ids.push((cust.id.clone(), cust.name.clone()));
        }

        let comps = self.state.config.components.clone();
        let hmenu = unsafe {
            let Ok(hmenu) = CreatePopupMenu() else {
                return None;
            };
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_STUDIO,
                PCWSTR(to_wide(tr(lang, "open_studio")).as_ptr()),
            );

            if comps.show_quick_popup_audio {
                let _ = AppendMenuW(
                    hmenu,
                    MF_STRING,
                    CMD_MUTE,
                    PCWSTR(
                        to_wide(if muted { tr(lang, "unmute") } else { tr(lang, "mute") })
                            .as_ptr(),
                    ),
                );

                if let Ok(sub_bundles) = CreatePopupMenu() {
                    for (i, (bid, blbl)) in bundle_ids.iter().enumerate() {
                        let _ = AppendMenuW(
                            sub_bundles,
                            MF_STRING | if *bid == cur_bundle { MF_CHECKED } else { MF_UNCHECKED },
                            CMD_BUNDLE_BASE + i,
                            PCWSTR(to_wide(blbl).as_ptr()),
                        );
                    }
                    let _ = AppendMenuW(
                        hmenu,
                        MF_POPUP,
                        sub_bundles.0 as usize,
                        PCWSTR(to_wide(tr(lang, "volume")).as_ptr()),
                    );
                }
            }

            if comps.show_quick_popup_fall {
                if let Ok(sub_fall) = CreatePopupMenu() {
                    for (i, &fv) in FALL_VALS.iter().enumerate() {
                        let lbl = if fv == 0 {
                            tr(lang, "fall_bottom").to_string()
                        } else {
                            format!("{fv}px")
                        };
                        let _ = AppendMenuW(
                            sub_fall,
                            MF_STRING | if fv == cur_fall { MF_CHECKED } else { MF_UNCHECKED },
                            CMD_FALL_BASE + i,
                            PCWSTR(to_wide(&lbl).as_ptr()),
                        );
                    }
                    let _ = AppendMenuW(
                        hmenu,
                        MF_POPUP,
                        sub_fall.0 as usize,
                        PCWSTR(to_wide(tr(lang, "fall_height")).as_ptr()),
                    );
                }
            }

            if let Ok(sub_rain) = CreatePopupMenu() {
                let _ = AppendMenuW(
                    sub_rain,
                    MF_STRING
                        | if cur_rain_scope == RainScope::CliWindow {
                            MF_CHECKED
                        } else {
                            MF_UNCHECKED
                        },
                    CMD_RAIN_SCOPE_CLI,
                    PCWSTR(to_wide(tr(lang, "rain_scope_cli")).as_ptr()),
                );
                let _ = AppendMenuW(
                    sub_rain,
                    MF_STRING
                        | if cur_rain_scope == RainScope::Everywhere {
                            MF_CHECKED
                        } else {
                            MF_UNCHECKED
                        },
                    CMD_RAIN_SCOPE_EVERYWHERE,
                    PCWSTR(to_wide(tr(lang, "rain_scope_everywhere")).as_ptr()),
                );
                let _ = AppendMenuW(
                    hmenu,
                    MF_POPUP,
                    sub_rain.0 as usize,
                    PCWSTR(to_wide(tr(lang, "rain_scope")).as_ptr()),
                );
            }

            if comps.show_quick_popup_items {
                if let Ok(sub_items) = CreatePopupMenu() {
                    for (i, (iid, ilbl)) in item_ids.iter().enumerate() {
                        let _ = AppendMenuW(
                            sub_items,
                            MF_STRING | if *iid == cur_item { MF_CHECKED } else { MF_UNCHECKED },
                            CMD_ITEM_BASE + i,
                            PCWSTR(to_wide(ilbl).as_ptr()),
                        );
                    }
                    let _ = AppendMenuW(
                        hmenu,
                        MF_POPUP,
                        sub_items.0 as usize,
                        PCWSTR(to_wide(tr(lang, "pick_item")).as_ptr()),
                    );
                }
            }

            let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, PCWSTR::null());
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_SPAM,
                PCWSTR(to_wide(tr(lang, "test_drop")).as_ptr()),
            );
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_RESET,
                PCWSTR(to_wide(tr(lang, "reset")).as_ptr()),
            );
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_SAVE_ANCHOR,
                PCWSTR(to_wide(tr(lang, "save_anchor")).as_ptr()),
            );
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_HIDE,
                PCWSTR(to_wide(tr(lang, "hide_icon")).as_ptr()),
            );
            let _ = AppendMenuW(hmenu, MF_SEPARATOR, 0, PCWSTR::null());
            let _ = AppendMenuW(
                hmenu,
                MF_STRING,
                CMD_QUIT,
                PCWSTR(to_wide(tr(lang, "quit")).as_ptr()),
            );
            hmenu
        };

        Some(IconQuickMenu {
            hmenu,
            bundle_ids,
            item_ids,
        })
    }

    fn handle_icon_menu_command(&mut self, addr: &str, cmd_id: usize, menu: &IconQuickMenu) {
        let IconQuickMenu {
            bundle_ids,
            item_ids,
            ..
        } = menu;
        match cmd_id {
            0 => {}
            CMD_STUDIO => self.launch_studio(),
            CMD_MUTE => {
                let next = !self.state.config.audio.muted;
                self.state.set_muted(next);
            }
            CMD_SPAM => {
                self.audio.play_stamp(&self.state.config.audio);
                self.spawn_rain(RainTarget::Window(addr.to_string()), 1);
            }
            CMD_RAIN_SCOPE_CLI => {
                self.state.set_rain_scope(RainScope::CliWindow);
            }
            CMD_RAIN_SCOPE_EVERYWHERE => {
                self.state.set_rain_scope(RainScope::Everywhere);
            }
            CMD_RESET => {
                let app_id = self.icons.get(addr).and_then(|w| w.win_info.app_id);
                self.state.reset_window_session(addr, app_id);
                self.sync_windows();
                self.redraw_all_icons();
            }
            CMD_SAVE_ANCHOR => {
                if let Some(w) = self.icons.get(addr) {
                    let anc = w.relative_anchor();
                    self.state.save_default_anchor(anc);
                    self.sync_windows();
                }
            }
            CMD_HIDE => {
                let label = self
                    .icons
                    .get(addr)
                    .map(|w| {
                        if addr == PINNED_DESKTOP_ADDR {
                            "Desktop (Pinned)".to_string()
                        } else {
                            let ttl: String = w.win_info.title.trim().chars().take(28).collect();
                            if ttl.is_empty() {
                                w.win_info.class_name.clone()
                            } else {
                                format!("{} · {}", w.win_info.class_name, ttl)
                            }
                        }
                    })
                    .unwrap_or_else(|| addr.to_string());
                let key = self.state.offset_key_for(addr);
                self.state.hide_window_icon(&key, &label);
                self.sync_windows();
            }
            CMD_QUIT => unsafe {
                PostQuitMessage(0);
            },
            c if (CMD_FALL_BASE..CMD_FALL_BASE + FALL_VALS.len()).contains(&c) => {
                self.state.set_fall_distance(FALL_VALS[c - CMD_FALL_BASE]);
            }
            c if (CMD_BUNDLE_BASE..CMD_BUNDLE_BASE + bundle_ids.len()).contains(&c) => {
                let bid = &bundle_ids[c - CMD_BUNDLE_BASE].0;
                self.state.set_sound_bundle(bid);
                self.audio.play_stamp(&self.state.config.audio);
            }
            c if (CMD_ITEM_BASE..CMD_ITEM_BASE + item_ids.len()).contains(&c) => {
                let iid = &item_ids[c - CMD_ITEM_BASE].0;
                self.state.set_selected_item(iid);
                self.sprites.clear();
                self.redraw_all_icons();
            }
            _ => {}
        }
    }

    fn cleanup(&mut self) {
        remove_tray_icon(self.ctrl_hwnd);
        for burst in self.rain_bursts.drain(..) {
            unsafe {
                let _ = DestroyWindow(burst.hwnd);
            }
        }
        for (_, icon) in self.icons.drain() {
            unsafe {
                let _ = DestroyWindow(icon.hwnd);
            }
        }
        if let Some(mut child) = self.watcher_proc.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.ipc_server = None;
        let _ = std::fs::remove_file(&self.pid_path);
    }
}

/// Shows the icon popup menu. `TrackPopupMenu` runs a nested message loop that keeps
/// dispatching our `WM_TIMER`s, so `DAEMON` must NOT be borrowed while the menu is open.
fn show_icon_quick_menu(addr: &str) {
    let built = DAEMON.with(|cell| {
        let borrow = cell.borrow();
        let d = borrow.as_ref()?;
        Some((d.build_icon_quick_menu()?, d.ctrl_hwnd))
    });
    let Some((menu, ctrl_hwnd)) = built else {
        return;
    };

    let cmd_id = unsafe {
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let _ = SetForegroundWindow(ctrl_hwnd);
        let chosen = TrackPopupMenu(
            menu.hmenu,
            TPM_LEFTALIGN | TPM_BOTTOMALIGN | TPM_RIGHTBUTTON | TPM_RETURNCMD,
            pt.x,
            pt.y,
            Some(0),
            ctrl_hwnd,
            None,
        );
        let _ = DestroyMenu(menu.hmenu);
        chosen.0 as usize
    };

    DAEMON.with(|cell| {
        if let Some(d) = cell.borrow_mut().as_mut() {
            d.handle_icon_menu_command(addr, cmd_id, &menu);
        }
    });
}

unsafe extern "system" fn controller_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_TIMER => {
            DAEMON.with(|cell| {
                let mut borrow = cell.borrow_mut();
                let Some(d) = borrow.as_mut() else {
                    return;
                };
                match wparam.0 {
                    TIMER_IPC => {
                        let events = d
                            .ipc_server
                            .as_mut()
                            .map(|s| s.poll_events())
                            .unwrap_or_default();
                        for ev in events {
                            let act = d.state.apply_ipc_event(&ev);
                            d.dispatch_action(act);
                        }
                        let has_hovered = d.icons.values().any(|w| w.hovered && !w.dragging);
                        if has_hovered {
                            let mut pt = POINT::default();
                            if GetCursorPos(&mut pt).is_ok() {
                                let mut to_redraw = Vec::new();
                                for (addr, w) in d.icons.iter_mut() {
                                    if w.hovered && !w.dragging {
                                        let inside = pt.x >= w.pos_x
                                            && pt.x < w.pos_x + w.win_size
                                            && pt.y >= w.pos_y
                                            && pt.y < w.pos_y + w.win_size;
                                        if !inside {
                                            w.hovered = false;
                                            to_redraw.push(addr.clone());
                                        }
                                    }
                                }
                                for addr in to_redraw {
                                    d.redraw_icon(&addr);
                                }
                            }
                        }
                    }
                    TIMER_SYNC => {
                        d.sync_windows();
                    }
                    TIMER_DISK => {
                        if d.state.poll_disk_config() {
                            d.sprites.clear();
                            d.sync_windows();
                            d.redraw_all_icons();
                        }
                    }
                    TIMER_RAIN => {
                        d.tick_rain();
                    }
                    _ => {}
                }
            });
            LRESULT(0)
        }
        WM_TRAY_ICON => {
            let ev = (lparam.0 & 0xFFFF) as u32;
            match ev {
                WM_LBUTTONUP | WM_LBUTTONDBLCLK | NIN_BALLOONUSERCLICK => {
                    DAEMON.with(|cell| {
                        if let Some(d) = cell.borrow_mut().as_mut() {
                            d.launch_studio();
                        }
                    });
                }
                WM_RBUTTONUP => {
                    // Release the borrow first: the menu's nested message loop dispatches WM_TIMER.
                    let menu_cfg = DAEMON.with(|cell| {
                        cell.borrow()
                            .as_ref()
                            .map(|d| (get_lang(&d.state.config), d.state.config.audio.muted))
                    });
                    if let Some((lang, muted)) = menu_cfg {
                        show_tray_context_menu(hwnd, lang, muted);
                    }
                }
                _ => {}
            }
            LRESULT(0)
        }
        WM_COMMAND => {
            let cmd = wparam.0 & 0xFFFF;
            DAEMON.with(|cell| {
                let mut borrow = cell.borrow_mut();
                let Some(d) = borrow.as_mut() else {
                    return;
                };
                match cmd {
                    CMD_TRAY_OPEN_STUDIO => d.launch_studio(),
                    CMD_TRAY_TEST_RAIN => {
                        let visible = d.visible_widgets();
                        let target = d.state.resolve_test_rain_target(None, &visible);
                        d.audio.play_stamp(&d.state.config.audio);
                        d.spawn_rain(target, 3);
                    }
                    CMD_TRAY_SYNC_PRICES => {
                        let data_dir = d.state.data_dir.clone();
                        std::thread::spawn(move || {
                            if maybe_auto_sync_pricing(&data_dir, true).is_some() {
                                let _ = recalculate_all_costs(
                                    &data_dir,
                                    &RecalculateOptions::default(),
                                );
                            }
                        });
                    }
                    CMD_TRAY_TOGGLE_MUTE => {
                        let next = !d.state.config.audio.muted;
                        d.state.set_muted(next);
                    }
                    CMD_TRAY_TOGGLE_STARTUP => {
                        let cur = is_windows_startup_enabled();
                        set_windows_startup_enabled(!cur);
                    }
                    CMD_TRAY_QUIT => {
                        PostQuitMessage(0);
                    }
                    _ => {}
                }
            });
            LRESULT(0)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

unsafe extern "system" fn icon_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_LBUTTONDOWN => {
            let mut pt = POINT::default();
            let _ = GetCursorPos(&mut pt);
            SetCapture(hwnd);
            DAEMON.with(|cell| {
                let mut borrow = cell.borrow_mut();
                let Some(d) = borrow.as_mut() else {
                    return;
                };
                let Some(addr) = d.hwnd_to_addr.get(&(hwnd.0 as isize)).cloned() else {
                    return;
                };
                if let Some(w) = d.icons.get_mut(&addr) {
                    w.dragging = true;
                    w.hovered = true;
                    w.drag_offset_x = pt.x - w.pos_x;
                    w.drag_offset_y = pt.y - w.pos_y;
                }
                d.redraw_icon(&addr);
            });
            LRESULT(0)
        }
        WM_MOUSEMOVE => {
            let mut pt = POINT::default();
            let _ = GetCursorPos(&mut pt);
            DAEMON.with(|cell| {
                let mut borrow = cell.borrow_mut();
                let Some(d) = borrow.as_mut() else {
                    return;
                };
                let Some(addr) = d.hwnd_to_addr.get(&(hwnd.0 as isize)).cloned() else {
                    return;
                };
                let mut changed = false;
                if let Some(w) = d.icons.get_mut(&addr) {
                    if !w.hovered {
                        w.hovered = true;
                        changed = true;
                    }
                    if w.dragging {
                        let min_x = w.win_info.x;
                        let max_x = (w.win_info.x + w.win_info.width - w.win_size).max(min_x);
                        let min_y = w.win_info.y;
                        let max_y = (w.win_info.y + w.win_info.height - w.win_size).max(min_y);
                        let nx = (pt.x - w.drag_offset_x).clamp(min_x, max_x);
                        let ny = (pt.y - w.drag_offset_y).clamp(min_y, max_y);
                        if nx != w.pos_x || ny != w.pos_y {
                            w.pos_x = nx;
                            w.pos_y = ny;
                            changed = true;
                        }
                    }
                }
                if changed {
                    d.redraw_icon(&addr);
                }
            });
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let _ = ReleaseCapture();
            DAEMON.with(|cell| {
                let mut borrow = cell.borrow_mut();
                let Some(d) = borrow.as_mut() else {
                    return;
                };
                let Some(addr) = d.hwnd_to_addr.get(&(hwnd.0 as isize)).cloned() else {
                    return;
                };
                let anchor = if let Some(w) = d.icons.get_mut(&addr) {
                    if !w.dragging {
                        return;
                    }
                    w.dragging = false;
                    Some(w.relative_anchor())
                } else {
                    None
                };
                if let Some(anc) = anchor {
                    let key = d.state.offset_key_for(&addr);
                    d.state.save_window_offset(&key, anc);
                }
                d.redraw_icon(&addr);
            });
            LRESULT(0)
        }
        WM_RBUTTONUP => {
            let addr = DAEMON.with(|cell| {
                cell.borrow()
                    .as_ref()
                    .and_then(|d| d.hwnd_to_addr.get(&(hwnd.0 as isize)).cloned())
            });
            if let Some(addr) = addr {
                show_icon_quick_menu(&addr);
            }
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

unsafe extern "system" fn rain_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

pub fn run() {
    let endpoint = get_ipc_endpoint();
    if is_overlay_running(Some(&endpoint)) {
        return;
    }

    let Ok(ipc_server) = IpcServer::bind(&endpoint) else {
        return;
    };

    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let hinstance = HINSTANCE(GetModuleHandleW(PCWSTR::null()).unwrap_or_default().0);

        let _ = RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(controller_wnd_proc),
            hInstance: hinstance,
            lpszClassName: CLASS_CONTROLLER,
            ..Default::default()
        });
        let _ = RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(icon_wnd_proc),
            hInstance: hinstance,
            lpszClassName: CLASS_ICON,
            ..Default::default()
        });
        let _ = RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(rain_wnd_proc),
            hInstance: hinstance,
            lpszClassName: CLASS_RAIN,
            ..Default::default()
        });

        let Ok(ctrl_hwnd) = CreateWindowExW(
            WS_EX_TOOLWINDOW,
            CLASS_CONTROLLER,
            w!("QuotaMemesOverlayController"),
            WS_POPUP,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(hinstance),
            None,
        ) else {
            return;
        };

        add_tray_icon(ctrl_hwnd, hinstance);

        DAEMON.with(|cell| {
            let mut d = WinDaemon::new(hinstance, ctrl_hwnd, ipc_server);
            d.sync_windows();
            *cell.borrow_mut() = Some(d);
        });

        let _ = SetTimer(Some(ctrl_hwnd), TIMER_IPC, 40, None);
        let _ = SetTimer(Some(ctrl_hwnd), TIMER_SYNC, 450, None);
        let _ = SetTimer(Some(ctrl_hwnd), TIMER_DISK, 500, None);
        let _ = SetTimer(Some(ctrl_hwnd), TIMER_RAIN, 16, None);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        let _ = KillTimer(Some(ctrl_hwnd), TIMER_IPC);
        let _ = KillTimer(Some(ctrl_hwnd), TIMER_SYNC);
        let _ = KillTimer(Some(ctrl_hwnd), TIMER_DISK);
        let _ = KillTimer(Some(ctrl_hwnd), TIMER_RAIN);

        DAEMON.with(|cell| {
            if let Some(mut d) = cell.borrow_mut().take() {
                d.cleanup();
            }
        });
        let _ = DestroyWindow(ctrl_hwnd);
    }
}

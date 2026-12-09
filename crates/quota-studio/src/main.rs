#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod protocol;
mod rpc;

use http::header::CONTENT_TYPE;
use quota_audio::FoleyAudioPlayer;
use quota_core::daily::load_daily_history;
use quota_core::i18n::{get_lang, tr};
use quota_core::ipc::{is_overlay_running, send_overlay_event};
use quota_core::models::{OverlayEvent, StudioCloseBehavior};
use quota_core::price_registry::maybe_auto_sync_pricing;
use quota_core::storage::{
    get_data_dir, load_custom_items, load_plugin_config, load_plugin_state, resolve_plugin_root,
};
use serde_json::{json, Map, Value};
use std::borrow::Cow;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::WebViewBuilder;

#[cfg(target_os = "linux")]
use tao::platform::unix::WindowExtUnix;
#[cfg(target_os = "linux")]
use wry::WebViewBuilderExtUnix;
#[cfg(target_os = "windows")]
use wry::WebViewBuilderExtWindows;

const BRIDGE_COMPAT_SHIM: &str = r#"
(function () {
  if (typeof window === 'undefined') return;
  if (typeof window.ipc !== 'undefined' && typeof window.ipc.postMessage === 'function') {
    if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.quotaBridge) {
      window.webkit = window.webkit || {};
      window.webkit.messageHandlers = window.webkit.messageHandlers || {};
      window.webkit.messageHandlers.quotaBridge = {
        postMessage: function (msg) {
          window.ipc.postMessage(typeof msg === 'string' ? msg : JSON.stringify(msg));
        }
      };
    }
  }
})();
"#;

#[derive(Debug)]
enum UserEvent {
    ResolveJs {
        id: String,
        response: rpc::RpcResponse,
    },
    ExternalUpdate {
        patch: Value,
    },
    SetTitle(String),
    CloseWindow,
}

fn resolve_studio_plugin_root() -> PathBuf {
    if let Some(root) = resolve_plugin_root() {
        return root;
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("plugin").is_dir() {
            return cwd.join("plugin");
        }
        return cwd;
    }
    PathBuf::from(".")
}

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    let data_dir = get_data_dir();
    let plugin_root = resolve_studio_plugin_root();
    let ui_dir = protocol::resolve_ui_dir(&plugin_root);

    // Clear any stale CLI quit signal from before this Studio instance launched
    let _ = std::fs::remove_file(data_dir.join("studio-quit.signal"));

    let initial_cfg = load_plugin_config(&data_dir);
    let initial_title = tr(get_lang(&initial_cfg), "studio_title");

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title(initial_title)
        .with_inner_size(LogicalSize::new(840.0, 620.0))
        .with_min_inner_size(LogicalSize::new(720.0, 520.0))
        .build(&event_loop)
        .expect("Failed to create Studio window");

    let shared_ctx = Arc::new(Mutex::new(rpc::RpcContext::new(
        data_dir.clone(),
        plugin_root.clone(),
        FoleyAudioPlayer::new(),
    )));

    // Background startup pricing auto-sync (non-blocking)
    {
        let sync_data_dir = data_dir.clone();
        let _ = thread::Builder::new()
            .name("quota-studio-price-sync".to_string())
            .spawn(move || {
                let _ = maybe_auto_sync_pricing(&sync_data_dir, false);
            });
    }

    // Background external file & overlay status watcher (2s loop for config/overlay; state throttled to tokenPollIntervalSeconds, dailyHistory to dailyRefreshIntervalMinutes)
    let watcher_stop = Arc::new(AtomicBool::new(false));
    let frontend_ready = Arc::new(AtomicBool::new(false));
    {
        let watch_data_dir = data_dir.clone();
        let watch_ctx = Arc::clone(&shared_ctx);
        let watch_proxy = proxy.clone();
        let watch_stop = Arc::clone(&watcher_stop);

        let _ = thread::Builder::new()
            .name("quota-studio-watcher".to_string())
            .spawn(move || {
                let cfg_path = watch_data_dir.join("config.json");
                let state_path = watch_data_dir.join("state.json");
                let custom_path = watch_data_dir.join("custom-items.json");
                let daily_path = watch_data_dir.join("daily-history.json");

                let mut last_watcher_cfg_mtime = rpc::file_mtime_ns(&cfg_path);
                let mut last_state_mtime = rpc::file_mtime_ns(&state_path);
                let mut last_daily_mtime = rpc::file_mtime_ns(&daily_path);
                let mut last_overlay_running = is_overlay_running(None);
                let init_watch_cfg = load_plugin_config(&watch_data_dir);
                let mut token_poll_interval_secs =
                    init_watch_cfg.token_poll_interval_seconds.clamp(5, 3600);
                let mut daily_refresh_interval_mins =
                    init_watch_cfg.daily_refresh_interval_minutes.clamp(5, 1440);
                let mut last_state_push = Instant::now();
                let mut last_daily_push = Instant::now();

                while !watch_stop.load(Ordering::Relaxed) {
                    thread::sleep(Duration::from_millis(2000));
                    if watch_stop.load(Ordering::Relaxed) {
                        break;
                    }

                    let quit_signal_path = watch_data_dir.join("studio-quit.signal");
                    if quit_signal_path.exists() {
                        let _ = std::fs::remove_file(&quit_signal_path);
                        let _ = watch_proxy.send_event(UserEvent::CloseWindow);
                        break;
                    }

                    let cfg_mt = rpc::file_mtime_ns(&cfg_path);
                    let custom_mt = rpc::file_mtime_ns(&custom_path);
                    let ov_running = is_overlay_running(None);

                    let (cfg_changed, custom_changed) = match watch_ctx.lock() {
                        Ok(mut ctx) => {
                            let c_chg = cfg_mt > 0 && cfg_mt != ctx.last_cfg_mtime;
                            if c_chg {
                                ctx.last_cfg_mtime = cfg_mt;
                            }
                            let ci_chg = custom_mt > 0 && custom_mt != ctx.last_custom_mtime;
                            if ci_chg {
                                ctx.last_custom_mtime = custom_mt;
                            }
                            (c_chg, ci_chg)
                        }
                        Err(_) => (false, false),
                    };

                    let mut patch = Map::new();

                    // Always reload interval settings when config.json changes (even from Studio's own saveConfig)
                    if cfg_mt > 0 && cfg_mt != last_watcher_cfg_mtime {
                        last_watcher_cfg_mtime = cfg_mt;
                        let cfg = load_plugin_config(&watch_data_dir);
                        token_poll_interval_secs = cfg.token_poll_interval_seconds.clamp(5, 3600);
                        daily_refresh_interval_mins =
                            cfg.daily_refresh_interval_minutes.clamp(5, 1440);
                        if cfg_changed {
                            let new_title = tr(get_lang(&cfg), "studio_title").to_string();
                            let _ = watch_proxy.send_event(UserEvent::SetTitle(new_title));
                            if let Ok(v) = serde_json::to_value(&cfg) {
                                patch.insert("config".to_string(), v);
                            }
                        }
                    }

                    if last_state_push.elapsed() >= Duration::from_secs(token_poll_interval_secs) {
                        last_state_push = Instant::now();
                        let state_mt = rpc::file_mtime_ns(&state_path);
                        if state_mt > 0 && state_mt != last_state_mtime {
                            last_state_mtime = state_mt;
                            let st =
                                rpc::slim_state_for_studio(load_plugin_state(&watch_data_dir));
                            if let Ok(v) = serde_json::to_value(&st) {
                                patch.insert("state".to_string(), v);
                            }
                        }
                    }

                    if custom_changed {
                        let ci = load_custom_items(&watch_data_dir);
                        if let Ok(v) = serde_json::to_value(&ci) {
                            patch.insert("customItems".to_string(), v);
                        }
                    }

                    if last_daily_push.elapsed()
                        >= Duration::from_secs(daily_refresh_interval_mins * 60)
                    {
                        last_daily_push = Instant::now();
                        let daily_mt = rpc::file_mtime_ns(&daily_path);
                        if daily_mt > 0 && daily_mt != last_daily_mtime {
                            last_daily_mtime = daily_mt;
                            let dh = load_daily_history(&watch_data_dir);
                            if let Ok(v) = serde_json::to_value(&dh) {
                                patch.insert("dailyHistory".to_string(), v);
                            }
                        }
                    }

                    if ov_running != last_overlay_running {
                        last_overlay_running = ov_running;
                        patch.insert("overlayRunning".to_string(), Value::Bool(ov_running));
                    }

                    if !patch.is_empty() {
                        patch.insert("overlayRunning".to_string(), Value::Bool(ov_running));
                        let _ = watch_proxy.send_event(UserEvent::ExternalUpdate {
                            patch: Value::Object(patch),
                        });
                    }
                }
            });
    }

    let ipc_ctx = Arc::clone(&shared_ctx);
    let ipc_proxy = proxy.clone();
    let ipc_data_dir = data_dir.clone();
    let ipc_frontend_ready = Arc::clone(&frontend_ready);

    #[cfg(target_os = "windows")]
    let studio_url = "https://quota-memes.localhost/studio.html";
    #[cfg(not(target_os = "windows"))]
    let studio_url = "quota-memes://app/studio.html";

    let builder = WebViewBuilder::new()
        .with_background_color((28, 23, 18, 255))
        .with_custom_protocol("quota-memes".into(), move |_webview_id, request| {
            let uri_str = request.uri().to_string();
            match protocol::serve_asset(&ui_dir, &uri_str) {
                Ok((body, mime)) => http::Response::builder()
                    .status(200)
                    .header(CONTENT_TYPE, mime)
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Cache-Control", "no-cache")
                    .body(Cow::Owned(body))
                    .unwrap_or_else(|_| http::Response::new(Cow::Borrowed(&[][..]))),
                Err((status, msg)) => http::Response::builder()
                    .status(status)
                    .header(CONTENT_TYPE, "text/plain; charset=utf-8")
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Cache-Control", "no-cache")
                    .body(Cow::Owned(msg.into_bytes()))
                    .unwrap_or_else(|_| http::Response::new(Cow::Borrowed(&[][..]))),
            }
        })
        .with_initialization_script(BRIDGE_COMPAT_SHIM)
        .with_ipc_handler(move |request| {
            let Ok(req) = serde_json::from_str::<rpc::RpcRequest>(request.body()) else {
                return;
            };
            let req_id = req.id;
            let action = req.action;
            let payload = req.payload;

            match action.as_str() {
                "pickCustomSound" => {
                    let slot = payload
                        .get("slot")
                        .and_then(|v| v.as_str())
                        .unwrap_or("stamp")
                        .to_string();
                    let bundle_id = payload
                        .get("bundleId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let bg_data_dir = ipc_data_dir.clone();
                    let bg_ctx = Arc::clone(&ipc_ctx);
                    let bg_proxy = ipc_proxy.clone();

                    let _ = thread::Builder::new()
                        .name("quota-studio-file-picker".to_string())
                        .spawn(move || {
                            let picked = rfd::FileDialog::new()
                                .add_filter("Audio", rpc::AUDIO_PICKER_EXTENSIONS)
                                .pick_file();

                            let response = match picked {
                                None => rpc::RpcResponse::ok(json!({ "canceled": true })),
                                Some(chosen_path) => match rpc::apply_custom_sound_import(
                                    &bg_data_dir,
                                    &slot,
                                    bundle_id.as_deref(),
                                    &chosen_path,
                                    None,
                                ) {
                                    Ok((resp, new_mtime)) => {
                                        if let Ok(mut ctx) = bg_ctx.lock() {
                                            ctx.last_cfg_mtime = new_mtime;
                                        }
                                        resp
                                    }
                                    Err(err) => rpc::RpcResponse::err(err),
                                },
                            };

                            let _ = bg_proxy.send_event(UserEvent::ResolveJs {
                                id: req_id,
                                response,
                            });
                        });
                }

                "refreshQuota" => {
                    let bg_data_dir = ipc_data_dir.clone();
                    let bg_proxy = ipc_proxy.clone();
                    let _ = thread::Builder::new()
                        .name("quota-studio-refresh-quota".to_string())
                        .spawn(move || {
                            let response = rpc::run_refresh_quota(&bg_data_dir);
                            let _ = bg_proxy.send_event(UserEvent::ResolveJs {
                                id: req_id,
                                response,
                            });
                        });
                }

                "syncPricesNow" => {
                    let recalculate = payload
                        .get("recalculate")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    let bg_data_dir = ipc_data_dir.clone();
                    let bg_ctx = Arc::clone(&ipc_ctx);
                    let bg_proxy = ipc_proxy.clone();
                    let _ = thread::Builder::new()
                        .name("quota-studio-sync-prices".to_string())
                        .spawn(move || {
                            let response = rpc::run_sync_prices_now(&bg_data_dir, recalculate, None);
                            let new_mtime = rpc::file_mtime_ns(&bg_data_dir.join("config.json"));
                            if let Ok(mut ctx) = bg_ctx.lock() {
                                ctx.last_cfg_mtime = new_mtime;
                            }
                            let _ = bg_proxy.send_event(UserEvent::ResolveJs {
                                id: req_id,
                                response,
                            });
                        });
                }

                "recalculateCosts" => {
                    let sync_first = payload
                        .get("syncPrices")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let scan_transcripts = payload
                        .get("scanTranscripts")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    let bg_data_dir = ipc_data_dir.clone();
                    let bg_ctx = Arc::clone(&ipc_ctx);
                    let bg_proxy = ipc_proxy.clone();
                    let _ = thread::Builder::new()
                        .name("quota-studio-recalculate".to_string())
                        .spawn(move || {
                            let response = rpc::run_recalculate_costs(
                                &bg_data_dir,
                                sync_first,
                                scan_transcripts,
                                None,
                            );
                            let new_mtime = rpc::file_mtime_ns(&bg_data_dir.join("config.json"));
                            if let Ok(mut ctx) = bg_ctx.lock() {
                                ctx.last_cfg_mtime = new_mtime;
                            }
                            let _ = bg_proxy.send_event(UserEvent::ResolveJs {
                                id: req_id,
                                response,
                            });
                        });
                }

                _ => {
                    if action == "getInitialData" {
                        ipc_frontend_ready.store(true, Ordering::Relaxed);
                    }
                    let outcome = match ipc_ctx.lock() {
                        Ok(mut ctx) => rpc::dispatch_sync(&mut ctx, &action, &payload),
                        Err(e) => rpc::RpcDispatchOutcome {
                            response: rpc::RpcResponse::err(format!("RPC lock error: {e}")),
                            new_window_title: None,
                            close_window: false,
                        },
                    };

                    if let Some(title) = outcome.new_window_title {
                        let _ = ipc_proxy.send_event(UserEvent::SetTitle(title));
                    }
                    let _ = ipc_proxy.send_event(UserEvent::ResolveJs {
                        id: req_id,
                        response: outcome.response,
                    });
                    if outcome.close_window {
                        let _ = ipc_proxy.send_event(UserEvent::CloseWindow);
                    }
                }
            }
        });

    #[cfg(target_os = "windows")]
    let builder = builder.with_https_scheme(true);

    let builder = builder.with_url(studio_url);

    #[cfg(target_os = "linux")]
    let webview = {
        let vbox = window
            .default_vbox()
            .expect("GTK window default_vbox unavailable");
        builder
            .build_gtk(vbox)
            .expect("Failed to build WebKitGTK WebView")
    };

    #[cfg(not(target_os = "linux"))]
    let webview = builder.build(&window).expect("Failed to build WebView");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                let ov_running = is_overlay_running(None);
                if !ov_running || !frontend_ready.load(Ordering::Relaxed) {
                    watcher_stop.store(true, Ordering::Relaxed);
                    *control_flow = ControlFlow::Exit;
                } else {
                    let cfg = load_plugin_config(&data_dir);
                    match cfg.studio_close_behavior {
                        StudioCloseBehavior::CloseStudioOnly => {
                            watcher_stop.store(true, Ordering::Relaxed);
                            *control_flow = ControlFlow::Exit;
                        }
                        StudioCloseBehavior::QuitAll => {
                            let _ = send_overlay_event(&OverlayEvent::Quit, None, 400);
                            watcher_stop.store(true, Ordering::Relaxed);
                            *control_flow = ControlFlow::Exit;
                        }
                        StudioCloseBehavior::Ask => {
                            let _ = webview.evaluate_script(
                                "window.__quotaStudioCloseRequested && window.__quotaStudioCloseRequested();",
                            );
                        }
                    }
                }
            }
            Event::UserEvent(user_event) => match user_event {
                UserEvent::ResolveJs { id, response } => {
                    if let (Ok(id_json), Ok(resp_json)) = (
                        serde_json::to_string(&id),
                        serde_json::to_string(&response),
                    ) {
                        let script = format!(
                            "window.__quotaStudioResolve && window.__quotaStudioResolve({id_json}, {resp_json});"
                        );
                        let _ = webview.evaluate_script(&script);
                    }
                }
                UserEvent::ExternalUpdate { patch } => {
                    if let Ok(patch_json) = serde_json::to_string(&patch) {
                        let script = format!(
                            "window.__quotaStudioExternalUpdate && window.__quotaStudioExternalUpdate({patch_json});"
                        );
                        let _ = webview.evaluate_script(&script);
                    }
                }
                UserEvent::SetTitle(title) => {
                    window.set_title(&title);
                }
                UserEvent::CloseWindow => {
                    watcher_stop.store(true, Ordering::Relaxed);
                    *control_flow = ControlFlow::Exit;
                }
            },
            _ => {}
        }
    });
}

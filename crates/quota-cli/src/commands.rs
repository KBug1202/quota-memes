use crate::spawn::{sibling_binary_path, spawn_detached};
use quota_core::accumulator::compute_live_item_metrics;
use quota_core::i18n::item_name;
use quota_core::ipc::{
    build_overlay_config_slice, get_ipc_endpoint, is_overlay_running, send_overlay_event,
    IpcEndpoint,
};
use quota_core::models::{
    CatalogItem, CurrencyCode, HyprlandWindowInfo, LanguageCode, OverlayEvent, PluginConfig,
    PluginState, PriceSource, PricingRegistryId, PricingSyncStatus, QuotaScope, RelativeAnchor,
    SessionBucket, ThemeMode,
};
use quota_core::price_registry::{sync_model_prices, SyncOptions};
use quota_core::pricing_math::{format_compact_tokens, format_money, render_progress_bar};
use quota_core::recalculate::{recalculate_all_costs, RecalculateOptions, RecalculateSummary};
use quota_core::storage::{
    get_active_catalog_item, get_all_catalog_items, get_data_dir, load_custom_items,
    load_plugin_config, load_plugin_state, reset_session_state, reset_single_session_state,
    resolve_plugin_root, save_plugin_config, save_plugin_state,
};
use quota_core::usage_quota::{
    fetch_agy_usage_quota, format_quota_summary_line, FetchQuotaOptions,
};
use quota_core::watcher::run_multi_app_watcher;
use quota_core::window_matcher::scan_active_ai_windows;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

pub fn parse_on_off(val: Option<&str>) -> Option<bool> {
    let v = val?.trim().to_lowercase();
    match v.as_str() {
        "on" | "true" | "1" | "bat" | "bật" | "enable" => Some(true),
        "off" | "false" | "0" | "tat" | "tắt" | "disable" => Some(false),
        _ => None,
    }
}

pub fn notify_config_changed(data_dir: &Path) {
    let config = load_plugin_config(data_dir);
    let item = get_active_catalog_item(&config, data_dir);
    let state = load_plugin_state(data_dir);
    let slice = build_overlay_config_slice(&config);
    if let Ok(slice_val) = serde_json::to_value(&slice) {
        let ev = OverlayEvent::ConfigUpdated {
            config: slice_val,
            item,
            custom_items: None,
            state: Some(state),
        };
        let _ = send_overlay_event(&ev, None, 150);
    }
}

fn on_off(lang: LanguageCode, b: bool) -> &'static str {
    match lang {
        LanguageCode::En => {
            if b {
                "On"
            } else {
                "Off"
            }
        }
        LanguageCode::Vi => {
            if b {
                "Bật"
            } else {
                "Tắt"
            }
        }
    }
}

pub fn print_help(lang: LanguageCode) {
    let lines: &[&str] = match lang {
        LanguageCode::En => &[
            "Quota Memes — CLI (quota-meme)",
            "",
            "Usage:",
            "  quota-meme status [--json] [--no-quota] [--refresh-quota]",
            "  quota-meme apps [--json]                       List tracked AI CLI/Desktop windows",
            "  quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]",
            "  quota-meme summary-period <day | month | year> Set default token summary period (default: month)",
            "  quota-meme quota-scope <per-session | per-cli> Switch per-CLI-window vs pooled-per-CLI quota",
            "  quota-meme rain-scope <cli-window | everywhere> Show falling items only in CLI window or on all screens",
            "  quota-meme daily-reset <on | off>              Auto-reset overlay counters at 00:00",
            "  quota-meme daily-summary <on | off | HH:MM>    Toggle or schedule end-of-day summary",
            "  quota-meme item [id | list]                    List or switch active conversion item",
            "  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|bundle|custom <slot> <file|clear>|test|--self-test]",
            "  quota-meme lang <vi | en>                      Switch language (Vietnamese / English)",
            "  quota-meme always-show <on | off>              Always show item on screen (even at 0 tokens)",
            "  quota-meme offline <on | off>                  Offline manual pricing mode (block live sync)",
            "  quota-meme auto-sync <on | off>                Toggle automatic background pricing sync",
            "  quota-meme sync-interval <15-10080>            Set auto-sync interval in minutes",
            "  quota-meme icon-size <44-112>                  Set overlay icon size in pixels",
            "  quota-meme icon-opacity <35-100>               Set overlay icon opacity (%)",
            "  quota-meme icon <list|hide <key>|show <key|all>> Hide or restore individual window icons",
            "  quota-meme component <key> <on | off>          Toggle any visible UI/overlay component",
            "  quota-meme fall <px | bottom>                  Set max fall height (0/bottom = window floor)",
            "  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>",
            "  quota-meme badge|inline|reduced-fx <on | off>  Toggle display flags",
            "  quota-meme theme <light | dark>                Switch Light / Dark theme",
            "  quota-meme currency <usd | vnd>                Switch display currency",
            "  quota-meme sync [--apply] [--source <auto|models-dev|openrouter|litellm>]",
            "  quota-meme recalculate [--sync] [--no-transcripts] [--json]  Re-convert costs with latest per-token rates",
            "  quota-meme lock | unlock                       Lock / unlock pricing",
            "  quota-meme reset [sessionKey | all] [--json]   Reset one or all sessions",
            "  quota-meme studio                              Open native Settings window (Linux / Windows)",
            "  quota-meme overlay start|stop|status|test [N] [windowAddr]",
            "  quota-meme watch                               Run multi-app background transcript watcher",
            "  quota-meme replay <transcriptPath>             Replay a transcript file through hook processor",
            "  quota-meme hook                                Process agy CLI hook JSON from stdin",
        ],
        LanguageCode::Vi => &[
            "Xưởng Quy Đổi Token — CLI (quota-meme)",
            "",
            "Cách dùng:",
            "  quota-meme status [--json] [--no-quota] [--refresh-quota]",
            "  quota-meme apps [--json]                       Liệt kê các cửa sổ AI CLI/Desktop đang mở",
            "  quota-meme daily|summary [month [YYYY-MM]|day [YYYY-MM-DD]|year [YYYY]] [--json]",
            "  quota-meme summary-period <day | month | year> Chọn kỳ tổng hợp mặc định (chuẩn: month)",
            "  quota-meme quota-scope <per-session | per-cli> Chọn tính riêng từng cửa sổ CLI hay gộp theo loại CLI",
            "  quota-meme rain-scope <cli-window | everywhere> Chọn rơi vật phẩm chỉ trong cửa sổ CLI hay trên mọi màn hình",
            "  quota-meme daily-reset <on | off>              Tự động đặt lại overlay lúc 00:00 mỗi ngày",
            "  quota-meme daily-summary <on | off | HH:MM>    Bật / tắt hoặc hẹn giờ tổng kết cuối ngày",
            "  quota-meme item [id | list]                    Xem danh sách hoặc đổi vật phẩm quy đổi",
            "  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|bundle|custom <slot> <file|clear>|test|--self-test]",
            "  quota-meme lang <vi | en>                      Chuyển ngôn ngữ Tiếng Việt / English",
            "  quota-meme always-show <on | off>              Luôn hiện icon trên màn hình (kể cả 0 token)",
            "  quota-meme offline <on | off>                  Chế độ Ngoại tuyến (tắt đồng bộ tự động)",
            "  quota-meme auto-sync <on | off>                Bật / tắt tự động cập nhật bảng giá nền",
            "  quota-meme sync-interval <15-10080>            Đặt chu kỳ đồng bộ giá (phút)",
            "  quota-meme icon-size <44-112>                  Chỉnh kích thước icon Overlay (px)",
            "  quota-meme icon-opacity <35-100>               Chỉnh độ rõ nét icon (%)",
            "  quota-meme icon <list|hide <key>|show <key|all>> Ẩn hoặc hiện lại từng icon riêng lẻ",
            "  quota-meme component <key> <on | off>          Bật / tắt từng component hiển thị",
            "  quota-meme fall <px | bottom>                  Chỉnh độ cao rơi (bottom/0 = chạm đáy)",
            "  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>",
            "  quota-meme badge|inline|reduced-fx <on | off>  Bật / tắt các tùy chọn hiển thị",
            "  quota-meme theme <light | dark>                Đổi giao diện Sáng / Tối",
            "  quota-meme currency <usd | vnd>                Đổi đơn vị tiền tệ hiển thị",
            "  quota-meme sync [--apply] [--source <auto|models-dev|openrouter|litellm>]",
            "  quota-meme recalculate [--sync] [--no-transcripts] [--json]  Quy đổi lại chi phí theo giá Input/Cache/Output",
            "  quota-meme lock | unlock                       Khóa / mở khóa bảng giá",
            "  quota-meme reset [sessionKey | all] [--json]   Đặt lại 1 phiên hoặc toàn bộ phiên",
            "  quota-meme studio                              Mở cửa sổ Cài đặt Native (Linux / Windows)",
            "  quota-meme overlay start|stop|status|test [N] [windowAddr]",
            "  quota-meme watch                               Chạy dịch vụ theo dõi transcript đa ứng dụng",
            "  quota-meme replay <transcriptPath>             Phát lại file transcript qua bộ xử lý hook",
            "  quota-meme hook                                Xử lý sự kiện hook JSON từ stdin của agy CLI",
        ],
    };
    println!("{}", lines.join("\n"));
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusJson<'a> {
    config: &'a PluginConfig,
    state: &'a PluginState,
    item: &'a CatalogItem,
    custom_items: &'a [CatalogItem],
    overlay_running: bool,
}

pub fn handle_status(args: &[String]) -> i32 {
    let as_json = args.iter().any(|a| a == "--json");
    let refresh_quota = args.iter().any(|a| a == "--refresh-quota");
    let no_quota = args.iter().any(|a| a == "--no-quota");

    let data_dir = get_data_dir();
    let config = load_plugin_config(&data_dir);
    let mut state = load_plugin_state(&data_dir);
    let item = get_active_catalog_item(&config, &data_dir);
    let custom_items = load_custom_items(&data_dir);

    let mut quota = state.last_quota_snapshot.clone();
    if !no_quota {
        let fetched = fetch_agy_usage_quota(
            state.last_quota_snapshot.as_ref(),
            &FetchQuotaOptions {
                force_refresh: refresh_quota,
                ..Default::default()
            },
        );
        if let Some(q) = fetched {
            state.last_quota_snapshot = Some(q.clone());
            let _ = save_plugin_state(&state, &data_dir);
            quota = Some(q);
        }
    }

    let overlay_running = is_overlay_running(None);

    if as_json {
        let payload = StatusJson {
            config: &config,
            state: &state,
            item: &item,
            custom_items: &custom_items,
            overlay_running,
        };
        if let Ok(json) = serde_json::to_string_pretty(&payload) {
            println!("{json}");
        }
        return 0;
    }

    let (count, fill_ratio) = if state.total_spent_usd > 0.0 {
        let m = compute_live_item_metrics(state.total_spent_usd, item.price_usd);
        (m.count, m.fill_ratio)
    } else {
        let fr = if item.price_usd > 0.0 {
            (state.accumulated_usd / item.price_usd).min(0.9999)
        } else {
            0.0
        };
        (state.session_count, fr)
    };

    let pct = (fill_ratio * 100.0).round() as u32;
    let bar = render_progress_bar(fill_ratio, 12);
    let is_en = config.language == LanguageCode::En;
    let disp_item_name = item_name(config.language, &item.id, Some(&item.name));
    let quota_line = format_quota_summary_line(quota.as_ref());
    let quota_display = if quota_line.is_empty() {
        if is_en {
            "No agy usage data yet"
        } else {
            "Chưa có dữ liệu agy usage"
        }
    } else {
        &quota_line
    };
    let session_count_active = state.sessions.len();
    let fall_label = if config.fall_distance_px > 0 {
        if is_en {
            format!("{}px (mid-fade)", config.fall_distance_px)
        } else {
            format!("{}px (mờ giữa chừng)", config.fall_distance_px)
        }
    } else if is_en {
        "Window bottom".to_string()
    } else {
        "Chạm đáy cửa sổ".to_string()
    };
    let audio_vol = if config.audio.muted {
        if is_en {
            "Muted".to_string()
        } else {
            "Tắt".to_string()
        }
    } else {
        format!(
            "{}% ({})",
            config.audio.master_volume,
            config.audio.timbre.as_str()
        )
    };

    let has_split_costs = state.total_input_cost_usd > 0.0
        || state.total_cache_write_cost_usd > 0.0
        || state.total_cache_read_cost_usd > 0.0
        || state.total_output_cost_usd > 0.0;
    let cw_part = if state.total_cache_write_tokens > 0 {
        if has_split_costs {
            format!(
                " · CacheW {} ({})",
                format_compact_tokens(state.total_cache_write_tokens as f64),
                format_money(state.total_cache_write_cost_usd, config.currency, config.vnd_rate)
            )
        } else {
            format!(
                " · CacheW {}",
                format_compact_tokens(state.total_cache_write_tokens as f64)
            )
        }
    } else {
        String::new()
    };

    if is_en {
        println!(
            "◆ QUOTA MEMES · {} ({})",
            disp_item_name,
            format_money(item.price_usd, config.currency, config.vnd_rate)
        );
        println!(
            "  Summary:  {} {}% · +{} items · {} sessions",
            bar, pct, count, session_count_active
        );
        if has_split_costs {
            println!(
                "  Cost:     {} · In {} ({}){} · CacheR {} ({}) · Out {} ({})",
                format_money(state.total_spent_usd, config.currency, config.vnd_rate),
                format_compact_tokens(state.total_input_tokens as f64),
                format_money(state.total_input_cost_usd, config.currency, config.vnd_rate),
                cw_part,
                format_compact_tokens(state.total_cache_read_tokens as f64),
                format_money(state.total_cache_read_cost_usd, config.currency, config.vnd_rate),
                format_compact_tokens(
                    (state.total_output_tokens + state.total_thinking_tokens) as f64
                ),
                format_money(state.total_output_cost_usd, config.currency, config.vnd_rate),
            );
        } else {
            println!(
                "  Cost:     {} · In {}{} · Cache {} · Out {}",
                format_money(state.total_spent_usd, config.currency, config.vnd_rate),
                format_compact_tokens(state.total_input_tokens as f64),
                cw_part,
                format_compact_tokens(state.total_cache_read_tokens as f64),
                format_compact_tokens(
                    (state.total_output_tokens + state.total_thinking_tokens) as f64
                ),
            );
        }
        println!("  Quota:    {quota_display}");
        let scope_str = match config.quota_scope {
            QuotaScope::PerSession => "per-session",
            QuotaScope::PerCli => "per-cli",
        };
        println!(
            "  Display:  Overlay {} · Scope: {} · Rain: {} · Fall: {} · Badge: {} · CLI Card: {}",
            if overlay_running { "Running" } else { "Stopped" },
            scope_str,
            config.rain_scope.as_str(),
            fall_label,
            on_off(config.language, config.show_count_badge),
            on_off(config.language, config.inline_card_enabled),
        );
        println!(
            "  Audio:    {} · UI:{} · Stamp:{} · Rain:{}",
            audio_vol,
            on_off(config.language, config.audio.enable_ui_tactile),
            on_off(config.language, config.audio.enable_progress_and_stamp),
            on_off(config.language, config.audio.enable_rain_bounce),
        );
    } else {
        println!(
            "◆ XƯỞNG QUOTA · {} ({})",
            disp_item_name,
            format_money(item.price_usd, config.currency, config.vnd_rate)
        );
        println!(
            "  Tổng hợp: {} {}% · +{} món · {} phiên độc lập",
            bar, pct, count, session_count_active
        );
        if has_split_costs {
            println!(
                "  Chi phí:  {} · In {} ({}){} · CacheR {} ({}) · Out {} ({})",
                format_money(state.total_spent_usd, config.currency, config.vnd_rate),
                format_compact_tokens(state.total_input_tokens as f64),
                format_money(state.total_input_cost_usd, config.currency, config.vnd_rate),
                cw_part,
                format_compact_tokens(state.total_cache_read_tokens as f64),
                format_money(state.total_cache_read_cost_usd, config.currency, config.vnd_rate),
                format_compact_tokens(
                    (state.total_output_tokens + state.total_thinking_tokens) as f64
                ),
                format_money(state.total_output_cost_usd, config.currency, config.vnd_rate),
            );
        } else {
            println!(
                "  Chi phí:  {} · In {}{} · Cache {} · Out {}",
                format_money(state.total_spent_usd, config.currency, config.vnd_rate),
                format_compact_tokens(state.total_input_tokens as f64),
                cw_part,
                format_compact_tokens(state.total_cache_read_tokens as f64),
                format_compact_tokens(
                    (state.total_output_tokens + state.total_thinking_tokens) as f64
                ),
            );
        }
        println!("  Hạn mức:  {quota_display}");
        let scope_str = match config.quota_scope {
            QuotaScope::PerSession => "per-session",
            QuotaScope::PerCli => "per-cli",
        };
        println!(
            "  Hiển thị: Overlay {} · Phạm vi: {} · Đồ rơi: {} · Rơi: {} · Số đếm: {} · Thẻ chữ CLI: {}",
            if overlay_running { "Đang chạy" } else { "Đã tắt" },
            scope_str,
            config.rain_scope.as_str(),
            fall_label,
            on_off(config.language, config.show_count_badge),
            on_off(config.language, config.inline_card_enabled),
        );
        println!(
            "  Âm thanh: {} · UI:{} · Chốt:{} · Mưa:{}",
            audio_vol,
            on_off(config.language, config.audio.enable_ui_tactile),
            on_off(config.language, config.audio.enable_progress_and_stamp),
            on_off(config.language, config.audio.enable_rain_bounce),
        );
    }
    if config.quota_scope == QuotaScope::PerCli && !state.cli_pools.is_empty() {
        let pools_summary: Vec<String> = state
            .cli_pools
            .iter()
            .map(|(app_key, pool)| {
                let m = compute_live_item_metrics(pool.total_spent_usd, item.price_usd);
                let pool_pct = (m.fill_ratio * 100.0).round() as u32;
                format!(
                    "{}: {}% (+{} · {})",
                    app_key,
                    pool_pct,
                    m.count,
                    format_money(pool.total_spent_usd, config.currency, config.vnd_rate)
                )
            })
            .collect();
        println!("  CLI Pool: {}", pools_summary.join(" · "));
    }
    0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppsJson<'a> {
    windows: &'a [HyprlandWindowInfo],
    sessions: &'a BTreeMap<String, SessionBucket>,
    window_to_session: &'a BTreeMap<String, String>,
}

pub fn handle_apps(args: &[String]) -> i32 {
    let as_json = args.iter().any(|a| a == "--json");
    let data_dir = get_data_dir();
    let config = load_plugin_config(&data_dir);
    let state = load_plugin_state(&data_dir);
    let item = get_active_catalog_item(&config, &data_dir);
    let windows = scan_active_ai_windows();

    if as_json {
        let payload = AppsJson {
            windows: &windows,
            sessions: &state.sessions,
            window_to_session: &state.window_to_session,
        };
        if let Ok(json) = serde_json::to_string_pretty(&payload) {
            println!("{json}");
        }
        return 0;
    }

    let is_en = config.language == LanguageCode::En;
    let disp_item_name = item_name(config.language, &item.id, Some(&item.name));

    if windows.is_empty() {
        if is_en {
            println!("No open AI CLI/Desktop windows detected.");
        } else if cfg!(target_os = "windows") {
            println!("Không phát hiện cửa sổ AI CLI/Desktop nào đang mở.");
        } else {
            println!("Không phát hiện cửa sổ AI CLI/Desktop nào đang mở trên Hyprland.");
        }
        if config.quota_scope == QuotaScope::PerCli && !state.cli_pools.is_empty() {
            if is_en {
                println!("CLI Pools (per-cli unified scope):");
            } else {
                println!("CLI Pools (phạm vi gộp per-cli):");
            }
            for (app_key, pool) in &state.cli_pools {
                let m = compute_live_item_metrics(pool.total_spent_usd, item.price_usd);
                let pct = (m.fill_ratio * 100.0).round() as u32;
                println!(
                    "  - [{}] {}% · +{} {} ({})",
                    app_key,
                    pct,
                    m.count,
                    disp_item_name,
                    format_money(pool.total_spent_usd, config.currency, config.vnd_rate)
                );
            }
        }
        return 0;
    }

    if is_en {
        println!("Detected {} open AI window(s):", windows.len());
    } else {
        println!("Phát hiện {} cửa sổ AI đang mở:", windows.len());
    }
    for w in &windows {
        let app_str = w.app_id.map(|a| a.as_str()).unwrap_or("unknown");
        let bucket = if config.quota_scope == QuotaScope::PerCli {
            state.cli_pools.get(app_str)
        } else {
            state
                .window_to_session
                .get(&w.address)
                .and_then(|k| state.sessions.get(k))
                .filter(|b| match w.app_id {
                    Some(aid) => {
                        b.app_id == quota_core::models::TrackedAppId::Unknown || b.app_id == aid
                    }
                    None => true,
                })
        };
        let (pct, count) = match bucket {
            Some(b) if b.total_spent_usd > 0.0 => {
                let m = compute_live_item_metrics(b.total_spent_usd, item.price_usd);
                ((m.fill_ratio * 100.0).round() as u32, m.count)
            }
            Some(b) => {
                let fr = if item.price_usd > 0.0 {
                    (b.accumulated_usd / item.price_usd).min(0.9999)
                } else {
                    0.0
                };
                ((fr * 100.0).round() as u32, b.session_count)
            }
            None => (0, 0),
        };
        println!(
            "  - [{}] {} (ws:{} {}x{}) · {}% · +{} {}",
            app_str, w.address, w.workspace_id, w.width, w.height, pct, count, disp_item_name
        );
    }
    if config.quota_scope == QuotaScope::PerCli && !state.cli_pools.is_empty() {
        if is_en {
            println!("CLI Pools (per-cli unified scope):");
        } else {
            println!("CLI Pools (phạm vi gộp per-cli):");
        }
        for (app_key, pool) in &state.cli_pools {
            let m = compute_live_item_metrics(pool.total_spent_usd, item.price_usd);
            let pct = (m.fill_ratio * 100.0).round() as u32;
            println!(
                "  - [{}] {}% · +{} {} ({})",
                app_key,
                pct,
                m.count,
                disp_item_name,
                format_money(pool.total_spent_usd, config.currency, config.vnd_rate)
            );
        }
    }
    0
}

pub fn handle_item(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut config = load_plugin_config(&data_dir);
    let all = get_all_catalog_items(&data_dir);
    let target = args.first().map(String::as_str);

    let is_en = config.language == LanguageCode::En;

    if target.is_none() || target == Some("list") {
        for it in &all {
            let marker = if it.id == config.selected_item_id {
                "*"
            } else {
                " "
            };
            let money = format_money(it.price_usd, config.currency, config.vnd_rate);
            let disp_name = item_name(config.language, &it.id, Some(&it.name));
            println!("{marker} {:<16} {} ({money})", it.id, disp_name);
        }
        return 0;
    }

    let target_str = target.unwrap();
    let target_lower = target_str.to_lowercase();
    let found = all.iter().find(|it| {
        it.id.to_lowercase() == target_lower
            || it.name.to_lowercase() == target_lower
            || item_name(LanguageCode::En, &it.id, Some(&it.name)).to_lowercase() == target_lower
    });

    let Some(found) = found else {
        if is_en {
            eprintln!(
                "Item \"{target_str}\" not found. Run \"quota-meme item list\" to see available items."
            );
        } else {
            eprintln!(
                "Không tìm thấy vật phẩm \"{target_str}\". Chạy \"quota-meme item list\" để xem danh sách."
            );
        }
        return 1;
    };

    config.selected_item_id = found.id.clone();
    let _ = save_plugin_config(&config, &data_dir);
    notify_config_changed(&data_dir);
    let disp_name = item_name(config.language, &found.id, Some(&found.name));
    if is_en {
        println!(
            "Selected item: {} ({})",
            disp_name,
            format_money(found.price_usd, config.currency, config.vnd_rate)
        );
    } else {
        println!(
            "Đã chọn vật phẩm: {} ({})",
            disp_name,
            format_money(found.price_usd, config.currency, config.vnd_rate)
        );
    }
    0
}

pub fn handle_fall(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut config = load_plugin_config(&data_dir);
    let raw = args.first().map(|s| s.to_lowercase()).unwrap_or_default();

    if raw.is_empty() {
        let label = if config.fall_distance_px > 0 {
            format!("{}px (mờ dần giữa chừng)", config.fall_distance_px)
        } else {
            "Chạm đáy cửa sổ CLI (0)".to_string()
        };
        println!("Độ cao rơi hiện tại: {label}");
        return 0;
    }

    if matches!(raw.as_str(), "bottom" | "full" | "0" | "day" | "đáy") {
        config.fall_distance_px = 0;
    } else {
        let stripped = raw.strip_suffix("px").unwrap_or(&raw);
        let parsed = stripped
            .parse::<u32>()
            .ok()
            .filter(|&px| (80..=1200).contains(&px));
        let Some(px) = parsed else {
            eprintln!("Độ cao rơi phải là \"bottom\" (0) hoặc từ 80 đến 1200 (px).");
            return 1;
        };
        config.fall_distance_px = px;
    }

    let _ = save_plugin_config(&config, &data_dir);
    notify_config_changed(&data_dir);
    let label = if config.fall_distance_px > 0 {
        format!("{}px (mờ dần rồi biến mất)", config.fall_distance_px)
    } else {
        "Chạm đáy cửa sổ CLI".to_string()
    };
    println!("Đã đặt độ cao rơi: {label}.");
    0
}

pub fn handle_position(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut config = load_plugin_config(&data_dir);
    let preset = args.first().map(|s| s.to_lowercase()).unwrap_or_default();

    let bottom_right = RelativeAnchor {
        rel_x: 0.93,
        rel_y: 0.88,
    };

    if preset == "reset" {
        config.default_icon_anchor = bottom_right;
        config.window_icon_offsets.clear();
        let _ = save_plugin_config(&config, &data_dir);
        notify_config_changed(&data_dir);
        println!("Đã đặt lại vị trí icon mặc định (góc dưới phải mỗi cửa sổ).");
        return 0;
    }

    let anchor = match preset.as_str() {
        "top-right" => Some(RelativeAnchor {
            rel_x: 0.93,
            rel_y: 0.08,
        }),
        "bottom-right" => Some(bottom_right),
        "top-left" => Some(RelativeAnchor {
            rel_x: 0.05,
            rel_y: 0.08,
        }),
        "bottom-left" => Some(RelativeAnchor {
            rel_x: 0.05,
            rel_y: 0.88,
        }),
        _ => None,
    };

    let Some(anchor) = anchor else {
        eprintln!("Vị trí hợp lệ: top-right | bottom-right | top-left | bottom-left | reset.");
        return 1;
    };

    config.default_icon_anchor = anchor;
    config.window_icon_offsets.clear();
    let _ = save_plugin_config(&config, &data_dir);
    notify_config_changed(&data_dir);
    println!("Đã đặt vị trí mặc định icon: {preset}.");
    0
}

pub fn handle_toggle_flag(cmd: &str, args: &[String]) -> i32 {
    let Some(flag) = parse_on_off(args.first().map(String::as_str)) else {
        eprintln!("Usage: quota-meme {cmd} on|off");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    match cmd {
        "inline" => cfg.inline_card_enabled = flag,
        "badge" => {
            cfg.show_count_badge = flag;
            cfg.components.show_count_badge = flag;
        }
        "reduced-fx" => cfg.reduced_fx = flag,
        "always-show" => cfg.always_show_icon = flag,
        "offline" => cfg.offline_manual_pricing = flag,
        "auto-sync" => cfg.auto_pricing_sync = flag,
        _ => {}
    }

    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    if cfg.language == LanguageCode::En {
        println!("Set {cmd} = {}.", if flag { "on" } else { "off" });
    } else {
        println!("Đã {} {cmd}.", if flag { "bật" } else { "tắt" });
    }
    0
}

pub fn handle_sync_interval(args: &[String]) -> i32 {
    let parsed = args
        .first()
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&mins| (15..=10_080).contains(&mins));
    let Some(mins) = parsed else {
        eprintln!("Usage: quota-meme sync-interval <15-10080>");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.pricing_sync_interval_minutes = mins;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    if cfg.language == LanguageCode::En {
        println!("Set pricingSyncIntervalMinutes = {mins}.");
    } else {
        println!("Đã đặt chu kỳ đồng bộ giá: {mins} phút.");
    }
    0
}

pub fn handle_lang(args: &[String]) -> i32 {
    let next = args.first().map(|s| s.to_lowercase()).unwrap_or_default();
    let lang = match next.as_str() {
        "vi" => LanguageCode::Vi,
        "en" => LanguageCode::En,
        _ => {
            eprintln!("Usage: quota-meme lang <vi|en>");
            return 1;
        }
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.language = lang;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    if lang == LanguageCode::En {
        println!("Language switched to English.");
    } else {
        println!("Đã chuyển ngôn ngữ sang Tiếng Việt.");
    }
    0
}

pub fn handle_icon(args: &[String]) -> i32 {
    let sub = args
        .first()
        .map(|s| s.to_lowercase())
        .unwrap_or_else(|| "list".to_string());
    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);

    match sub.as_str() {
        "list" => {
            if cfg.hidden_icons.is_empty() {
                if cfg.language == LanguageCode::En {
                    println!("No icons are currently hidden.");
                } else {
                    println!("Hiện không có icon nào bị ẩn.");
                }
            } else {
                for (k, label) in &cfg.hidden_icons {
                    println!("  - {k} ({label})");
                }
            }
            0
        }
        "hide" => {
            let Some(key) = args.get(1).filter(|s| !s.is_empty()) else {
                eprintln!("Usage: quota-meme icon hide <sessionKey|windowAddress> [label]");
                return 1;
            };
            let label = if args.len() > 2 {
                let joined = args[2..].join(" ");
                let trimmed = joined.trim();
                if trimmed.is_empty() {
                    key.clone()
                } else {
                    trimmed.to_string()
                }
            } else {
                key.clone()
            };
            cfg.hidden_icons.insert(key.clone(), label.clone());
            let _ = save_plugin_config(&cfg, &data_dir);
            notify_config_changed(&data_dir);
            if cfg.language == LanguageCode::En {
                println!("Hidden icon: {label} ({key}).");
            } else {
                println!("Đã ẩn riêng icon: {label} ({key}).");
            }
            0
        }
        "show" | "restore" | "unhide" => {
            let target = args.get(1).map(String::as_str).unwrap_or("all");
            if target == "all" {
                cfg.hidden_icons.clear();
            } else {
                cfg.hidden_icons.remove(target);
            }
            let _ = save_plugin_config(&cfg, &data_dir);
            notify_config_changed(&data_dir);
            if target == "all" {
                if cfg.language == LanguageCode::En {
                    println!("Restored all hidden icons.");
                } else {
                    println!("Đã hiện lại toàn bộ icon bị ẩn.");
                }
            } else if cfg.language == LanguageCode::En {
                println!("Restored icon: {target}.");
            } else {
                println!("Đã hiện lại icon: {target}.");
            }
            0
        }
        _ => {
            eprintln!("Usage: quota-meme icon <list|hide <key> [label]|show <key|all>>");
            1
        }
    }
}

pub fn handle_icon_size(args: &[String]) -> i32 {
    let parsed = args
        .first()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|&px| (44..=112).contains(&px));
    let Some(px) = parsed else {
        eprintln!("Usage: quota-meme icon-size <44-112>");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.components.icon_size_px = px;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    println!("iconSizePx = {px}px");
    0
}

pub fn handle_icon_opacity(args: &[String]) -> i32 {
    let parsed = args
        .first()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|&pct| (35..=100).contains(&pct));
    let Some(pct) = parsed else {
        eprintln!("Usage: quota-meme icon-opacity <35-100>");
        return 1;
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.components.icon_opacity = pct;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    println!("iconOpacity = {pct}%");
    0
}

pub fn handle_component(args: &[String]) -> i32 {
    const VALID_KEYS: [&str; 9] = [
        "showCountBadge",
        "showHoverRing",
        "showFadedBase",
        "showRainEffect",
        "showQuickPopupAudio",
        "showQuickPopupFall",
        "showQuickPopupItems",
        "showStudioActiveBar",
        "showStudioQuotaCard",
    ];

    let key = args.first().map(String::as_str).unwrap_or("");
    let flag = parse_on_off(args.get(1).map(String::as_str));

    if !VALID_KEYS.contains(&key) || flag.is_none() {
        eprintln!("Usage: quota-meme component <{}> <on|off>", VALID_KEYS.join("|"));
        return 1;
    }
    let flag = flag.unwrap();

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    match key {
        "showCountBadge" => {
            cfg.components.show_count_badge = flag;
            cfg.show_count_badge = flag;
        }
        "showHoverRing" => cfg.components.show_hover_ring = flag,
        "showFadedBase" => cfg.components.show_faded_base = flag,
        "showRainEffect" => cfg.components.show_rain_effect = flag,
        "showQuickPopupAudio" => cfg.components.show_quick_popup_audio = flag,
        "showQuickPopupFall" => cfg.components.show_quick_popup_fall = flag,
        "showQuickPopupItems" => cfg.components.show_quick_popup_items = flag,
        "showStudioActiveBar" => cfg.components.show_studio_active_bar = flag,
        "showStudioQuotaCard" => cfg.components.show_studio_quota_card = flag,
        _ => {}
    }

    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    println!("component.{key} = {}", if flag { "on" } else { "off" });
    0
}

pub fn handle_theme(args: &[String]) -> i32 {
    let next = args.first().map(|s| s.to_lowercase()).unwrap_or_default();
    let mode = match next.as_str() {
        "light" => ThemeMode::Light,
        "dark" => ThemeMode::Dark,
        _ => {
            eprintln!("Giao diện phải là \"light\" hoặc \"dark\".");
            return 1;
        }
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.theme = mode;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    println!("Đã đổi giao diện sang {next}.");
    0
}

pub fn handle_currency(args: &[String]) -> i32 {
    let next = args.first().map(|s| s.to_uppercase()).unwrap_or_default();
    let code = match next.as_str() {
        "USD" => CurrencyCode::USD,
        "VND" => CurrencyCode::VND,
        _ => {
            eprintln!("Đơn vị tiền tệ phải là \"usd\" hoặc \"vnd\".");
            return 1;
        }
    };

    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.currency = code;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    println!("Đã đổi đơn vị tiền tệ sang {next}.");
    0
}

pub fn handle_lock(locked: bool) -> i32 {
    let data_dir = get_data_dir();
    let mut cfg = load_plugin_config(&data_dir);
    cfg.pricing_locked = locked;
    let _ = save_plugin_config(&cfg, &data_dir);
    notify_config_changed(&data_dir);
    if locked {
        println!("Đã khóa bảng giá.");
    } else {
        println!("Đã mở khóa bảng giá.");
    }
    0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResetJson<'a> {
    state: &'a PluginState,
}

pub fn handle_reset(args: &[String]) -> i32 {
    let as_json = args.iter().any(|a| a == "--json");
    let target = args.iter().find(|a| !a.starts_with("--")).map(String::as_str);

    let data_dir = get_data_dir();
    let cfg = load_plugin_config(&data_dir);
    let item = get_active_catalog_item(&cfg, &data_dir);

    let single_target = target.filter(|&t| t != "all");
    let state = match single_target {
        Some(key) => reset_single_session_state(key, &data_dir),
        None => reset_session_state(&data_dir),
    };

    let ev = OverlayEvent::StateReset {
        session_key: single_target.map(ToString::to_string),
        window_address: None,
        item,
        state: state.clone(),
    };
    let _ = send_overlay_event(&ev, None, 150);

    if as_json {
        if let Ok(json) = serde_json::to_string_pretty(&ResetJson { state: &state }) {
            println!("{json}");
        }
    } else if let Some(key) = single_target {
        println!("Đã đặt lại bộ đếm cho phiên {key}.");
    } else {
        println!("Đã đặt lại bộ đếm tất cả các phiên Xưởng Quota.");
    }
    0
}

pub fn handle_sync(args: &[String]) -> i32 {
    let data_dir = get_data_dir();
    let mut config = load_plugin_config(&data_dir);
    if config.offline_manual_pricing {
        if config.language == LanguageCode::En {
            println!(
                "Offline manual pricing mode is enabled — live sync is blocked. Run \"quota-meme offline off\" to re-enable."
            );
        } else {
            println!(
                "Chế độ Ngoại tuyến đang bật — đã chặn đồng bộ giá trực tuyến. Chạy \"quota-meme offline off\" để bật lại."
            );
        }
        return 0;
    }

    let apply = args.iter().any(|a| a == "--apply");
    let src_idx = args.iter().position(|a| a == "--source");
    let requested_source = if let Some(idx) = src_idx {
        match args.get(idx + 1).map(|s| s.to_lowercase()).as_deref() {
            Some("auto") => PricingRegistryId::Auto,
            Some("models-dev") => PricingRegistryId::ModelsDev,
            Some("openrouter") => PricingRegistryId::OpenRouter,
            Some("litellm") => PricingRegistryId::LiteLlm,
            _ => {
                eprintln!(
                    "Usage: quota-meme sync [--apply] [--source <auto|models-dev|openrouter|litellm>]"
                );
                return 1;
            }
        }
    } else {
        config.pricing_source_id
    };

    let res = sync_model_prices(
        &config.pricing_models,
        &SyncOptions {
            locked: config.pricing_locked,
            offline_only: config.offline_manual_pricing,
            source: requested_source,
            discover_new: true,
            apply_immediately: apply,
            ..Default::default()
        },
    );

    if res.status == PricingSyncStatus::Locked {
        if config.language == LanguageCode::En {
            println!("Pricing is locked. Run \"quota-meme unlock\" before syncing.");
        } else {
            println!("Bảng giá đang khóa. Chạy \"quota-meme unlock\" trước khi đồng bộ.");
        }
        return 0;
    }

    if res.status == PricingSyncStatus::OfflineFallback {
        println!(
            "Không kết nối được nguồn giá ({}) — giữ nguyên Snapshot Chuẩn.",
            res.error_message.as_deref().unwrap_or("offline")
        );
        return 0;
    }

    let src_label = match res.source_used {
        Some(PriceSource::ModelsDev) => "models.dev",
        Some(PriceSource::LiteLlmLive) => "LiteLLM GitHub",
        _ => "OpenRouter",
    };

    if res.diffs.is_empty() && res.added_models.is_empty() {
        config.last_pricing_sync_at = res.synced_at;
        config.last_pricing_source = res.source_used.unwrap_or(PriceSource::ModelsDev);
        let _ = save_plugin_config(&config, &data_dir);
        println!(
            "Đã đồng bộ từ {} · Bảng giá đã mới nhất ({} model).",
            src_label,
            config.pricing_models.len()
        );
        return 0;
    }

    if !res.added_models.is_empty() {
        println!(
            "Phát hiện +{} model mới từ {}:",
            res.added_models.len(),
            src_label
        );
        for m in res.added_models.iter().take(12) {
            println!(
                "  + {} ({:?}): In ${} | CacheW ${} | CacheR ${} | Out ${}",
                m.name, m.provider, m.price_in, m.price_cache_write, m.price_cache_read, m.price_out
            );
        }
    }

    if !res.diffs.is_empty() {
        println!(
            "Phát hiện {} model có biến động giá ({}):",
            res.diffs.len(),
            src_label
        );
        for d in &res.diffs {
            println!(
                "  - {}: In ${} -> ${} | CacheW ${} -> ${} | CacheR ${} -> ${} | Out ${} -> ${}",
                d.model_name,
                d.old_pricing.price_in,
                d.new_pricing.price_in,
                d.old_pricing.price_cache_write,
                d.new_pricing.price_cache_write,
                d.old_pricing.price_cache_read,
                d.new_pricing.price_cache_read,
                d.old_pricing.price_out,
                d.new_pricing.price_out,
            );
        }
    }

    let no_recalc = args.iter().any(|a| a == "--no-recalculate");
    if apply {
        config.pricing_models = res.models;
        config.last_pricing_sync_at = res.synced_at;
        config.last_pricing_source = res.source_used.unwrap_or(PriceSource::ModelsDev);
        config.pricing_source_id = requested_source;
        let _ = save_plugin_config(&config, &data_dir);
        if no_recalc {
            notify_config_changed(&data_dir);
        } else {
            let recalc = recalculate_all_costs(
                &data_dir,
                &RecalculateOptions {
                    sync_prices_first: false,
                    scan_transcripts: true,
                    home_dir_override: None,
                    broadcast_ipc: true,
                    ipc_endpoint_override: None,
                },
            );
            println!(
                "Đã quy đổi lại: {} -> {} ({} phiên, {} ngày).",
                format_money(recalc.summary.old_total_spent_usd, config.currency, config.vnd_rate),
                format_money(recalc.summary.new_total_spent_usd, config.currency, config.vnd_rate),
                recalc.summary.sessions_updated,
                recalc.summary.days_updated
            );
        }
        println!(
            "Đã áp dụng bảng giá mới từ {} ({} model).",
            src_label,
            config.pricing_models.len()
        );
    } else {
        println!("Chưa ghi đè đơn giá. Chạy \"quota-meme sync --apply\" để xác nhận cập nhật.");
    }
    0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RecalculateJson<'a> {
    summary: &'a RecalculateSummary,
    state: &'a PluginState,
}

pub fn handle_recalculate(args: &[String]) -> i32 {
    let as_json = args.iter().any(|a| a == "--json");
    let sync_first = args.iter().any(|a| a == "--sync");
    let scan_transcripts = !args.iter().any(|a| a == "--no-transcripts");
    let data_dir = get_data_dir();

    let res = recalculate_all_costs(
        &data_dir,
        &RecalculateOptions {
            sync_prices_first: sync_first,
            scan_transcripts,
            home_dir_override: None,
            broadcast_ipc: true,
            ipc_endpoint_override: None,
        },
    );

    if as_json {
        let payload = RecalculateJson {
            summary: &res.summary,
            state: &res.state,
        };
        if let Ok(json) = serde_json::to_string_pretty(&payload) {
            println!("{json}");
        }
        return 0;
    }

    let cfg = &res.config;
    let s = &res.summary;
    if cfg.language == LanguageCode::En {
        println!("◆ RE-CONVERTED TOKEN COSTS (Input / Cache Write / Cache Read / Output)");
        println!(
            "  Active: {} -> {} (+{} -> +{} {})",
            format_money(s.old_total_spent_usd, cfg.currency, cfg.vnd_rate),
            format_money(s.new_total_spent_usd, cfg.currency, cfg.vnd_rate),
            s.item_count_before,
            s.item_count_after,
            s.item_name
        );
        println!(
            "  Daily:  {} -> {} ({} days · {} sessions · {} pools · {} models linked)",
            format_money(s.old_daily_total_usd, cfg.currency, cfg.vnd_rate),
            format_money(s.new_daily_total_usd, cfg.currency, cfg.vnd_rate),
            s.days_updated,
            s.sessions_updated,
            s.cli_pools_updated,
            s.synced_models_count
        );
    } else {
        println!("◆ ĐÃ QUY ĐỔI LẠI CHI PHÍ TOKEN (Input / Cache Write / Cache Read / Output)");
        println!(
            "  Phiên hiện tại: {} -> {} (+{} -> +{} {})",
            format_money(s.old_total_spent_usd, cfg.currency, cfg.vnd_rate),
            format_money(s.new_total_spent_usd, cfg.currency, cfg.vnd_rate),
            s.item_count_before,
            s.item_count_after,
            s.item_name
        );
        println!(
            "  Lịch sử ngày:   {} -> {} ({} ngày · {} phiên · {} CLI pool · {} model đã link giá)",
            format_money(s.old_daily_total_usd, cfg.currency, cfg.vnd_rate),
            format_money(s.new_daily_total_usd, cfg.currency, cfg.vnd_rate),
            s.days_updated,
            s.sessions_updated,
            s.cli_pools_updated,
            s.synced_models_count
        );
    }
    0
}

fn format_ipc_endpoint(ep: &IpcEndpoint) -> String {
    match ep {
        IpcEndpoint::Unix(p) => p.to_string_lossy().into_owned(),
        IpcEndpoint::Tcp { host, port } => format!("{host}:{port}"),
    }
}

pub fn handle_overlay(args: &[String]) -> i32 {
    let sub = args.first().map(String::as_str).unwrap_or("status");
    let data_dir = get_data_dir();

    match sub {
        "status" => {
            let running = is_overlay_running(None);
            let ep = format_ipc_endpoint(&get_ipc_endpoint());
            println!(
                "Overlay: {} (socket: {})",
                if running { "Đang chạy" } else { "Đã tắt" },
                ep
            );
            0
        }
        "stop" => {
            let stopped = send_overlay_event(&OverlayEvent::Quit, None, 300);
            if stopped {
                println!("Đã gửi lệnh tắt Overlay.");
            } else {
                println!("Overlay hiện không chạy.");
            }
            0
        }
        "start" => {
            if is_overlay_running(None) {
                println!("Overlay đã đang chạy.");
                return 0;
            }
            let Some(overlay_bin) = sibling_binary_path("quota-meme-overlay") else {
                eprintln!("Không thể xác định đường dẫn quota-meme-overlay.");
                return 1;
            };
            if !overlay_bin.is_file() {
                eprintln!("Không tìm thấy {}", overlay_bin.display());
                return 1;
            }
            let plugin_root = resolve_plugin_root();
            if let Err(err) = spawn_detached(&overlay_bin, &[], &data_dir, plugin_root.as_deref()) {
                eprintln!("Không thể khởi chạy Overlay: {err}");
                return 1;
            }

            let mut ready = false;
            for _ in 0..15 {
                std::thread::sleep(Duration::from_millis(150));
                if is_overlay_running(None) {
                    ready = true;
                    break;
                }
            }
            if ready {
                println!("Đã khởi chạy Native Per-Window Overlay.");
            } else {
                println!("Đã khởi chạy Overlay nền (đang nạp giao diện).");
            }
            0
        }
        "test" => {
            let count = args
                .get(1)
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(3)
                .clamp(1, 200);
            let window_address = args.get(2).cloned();
            let config = load_plugin_config(&data_dir);
            let item = get_active_catalog_item(&config, &data_dir);
            let ev = OverlayEvent::TestRain {
                spawn_count: count,
                session_key: None,
                window_address,
                item: item.clone(),
                config: build_overlay_config_slice(&config),
            };
            if !send_overlay_event(&ev, None, 300) {
                eprintln!("Overlay chưa chạy. Hãy chạy \"quota-meme overlay start\" trước.");
                return 1;
            }
            println!("Đã gửi sự kiện thử mưa +{count} {} tới Overlay.", item.name);
            0
        }
        _ => {
            eprintln!("Lệnh overlay không hợp lệ: \"{sub}\". Dùng start|stop|status|test.");
            1
        }
    }
}

pub fn handle_studio() -> i32 {
    let data_dir = get_data_dir();
    let Some(studio_bin) = sibling_binary_path("quota-meme-studio") else {
        eprintln!("Không thể xác định đường dẫn quota-meme-studio.");
        return 1;
    };
    if !studio_bin.is_file() {
        eprintln!("Không tìm thấy {}", studio_bin.display());
        return 1;
    }
    let plugin_root = resolve_plugin_root();
    if let Err(err) = spawn_detached(&studio_bin, &[], &data_dir, plugin_root.as_deref()) {
        eprintln!("Không thể mở Studio: {err}");
        return 1;
    }

    let cfg = load_plugin_config(&data_dir);
    if cfg.language == LanguageCode::En {
        println!("Opened native Settings window (zero web server).");
    } else {
        println!("Đã mở cửa sổ Cài đặt Native (không chạy web server).");
    }
    0
}

#[cfg(unix)]
static WATCH_STOP_SIGNAL: AtomicBool = AtomicBool::new(false);

#[cfg(unix)]
extern "C" fn on_watch_termination_signal(_sig: i32) {
    WATCH_STOP_SIGNAL.store(true, Ordering::SeqCst);
}

#[cfg(unix)]
extern "C" {
    fn signal(sig: i32, handler: extern "C" fn(i32)) -> usize;
}

pub fn handle_watch() -> i32 {
    let stop_flag = Arc::new(AtomicBool::new(false));

    #[cfg(unix)]
    {
        const SIGINT: i32 = 2;
        const SIGTERM: i32 = 15;
        WATCH_STOP_SIGNAL.store(false, Ordering::SeqCst);
        unsafe {
            signal(SIGINT, on_watch_termination_signal);
            signal(SIGTERM, on_watch_termination_signal);
        }
        let flag_clone = Arc::clone(&stop_flag);
        let _ = std::thread::Builder::new()
            .name("quota-watch-signal-bridge".to_string())
            .spawn(move || {
                while !flag_clone.load(Ordering::Relaxed) {
                    if WATCH_STOP_SIGNAL.load(Ordering::Relaxed) {
                        flag_clone.store(true, Ordering::SeqCst);
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            });
    }

    run_multi_app_watcher(30_000, Arc::clone(&stop_flag));
    stop_flag.store(true, Ordering::Relaxed);
    0
}

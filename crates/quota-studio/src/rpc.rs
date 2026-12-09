use quota_audio::{
    clear_custom_sound, delete_bundle_sounds, import_custom_sound, FoleyAudioPlayer,
};
use quota_core::daily::{load_daily_history, local_date_today};
use quota_core::i18n::{get_lang, tr};
use quota_core::ipc::{
    build_overlay_config_slice, is_overlay_running, send_overlay_event, IpcEndpoint,
};
use quota_core::models::{
    AudioTimbre, OverlayEvent, SoundBundle, SoundBundleFallback, SoundChannel,
};
use quota_core::price_registry::maybe_auto_sync_pricing;
use quota_core::recalculate::{recalculate_all_costs, RecalculateOptions};
use quota_core::sound_bundles::is_built_in_bundle_id;
use quota_core::storage::{
    acquire_state_lock, atomic_write_json, get_active_catalog_item, load_custom_items,
    load_plugin_config, load_plugin_state, reset_session_state, save_plugin_config,
    save_plugin_state,
};
use quota_core::usage_quota::{fetch_agy_usage_quota, FetchQuotaOptions};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::UNIX_EPOCH;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const AUDIO_PICKER_EXTENSIONS: &[&str] = &["wav", "mp3", "ogg", "flac", "m4a", "webm", "opus"];
pub const STUDIO_MAX_SESSIONS: usize = 24;

/// Strips heavy backend-only fields (`cursors`, `recentTurns`, `pendingTurn`, `windowToSession`)
/// and caps `sessions` to the newest `STUDIO_MAX_SESSIONS` entries so WebView IPC payloads stay tiny.
pub fn slim_state_for_studio(
    mut state: quota_core::models::PluginState,
) -> quota_core::models::PluginState {
    state.cursors.clear();
    state.recent_turns.clear();
    state.pending_turn = None;
    state.pending_turns.clear();
    state.window_to_session.clear();

    if state.sessions.len() > STUDIO_MAX_SESSIONS {
        let mut entries: Vec<(String, quota_core::models::SessionBucket)> =
            state.sessions.into_iter().collect();
        entries.sort_by(|a, b| b.1.updated_at.cmp(&a.1.updated_at));
        entries.truncate(STUDIO_MAX_SESSIONS);
        state.sessions = entries.into_iter().collect();
    }

    state
}

#[derive(Debug, Clone, Deserialize)]
pub struct RpcRequest {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RpcResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl RpcResponse {
    pub fn ok(data: Value) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
        }
    }

    pub fn err(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: None,
            error: Some(msg.into()),
        }
    }
}

#[derive(Debug, Clone)]
pub struct RpcDispatchOutcome {
    pub response: RpcResponse,
    pub new_window_title: Option<String>,
    pub close_window: bool,
}

impl RpcDispatchOutcome {
    fn ok(data: Value) -> Self {
        Self {
            response: RpcResponse::ok(data),
            new_window_title: None,
            close_window: false,
        }
    }

    fn err(msg: impl Into<String>) -> Self {
        Self {
            response: RpcResponse::err(msg),
            new_window_title: None,
            close_window: false,
        }
    }
}

pub struct RpcContext {
    pub data_dir: PathBuf,
    pub plugin_root: PathBuf,
    pub audio: FoleyAudioPlayer,
    pub last_cfg_mtime: u128,
    pub last_custom_mtime: u128,
    pub ipc_endpoint_override: Option<IpcEndpoint>,
}

impl RpcContext {
    pub fn new(data_dir: PathBuf, plugin_root: PathBuf, audio: FoleyAudioPlayer) -> Self {
        let last_cfg_mtime = file_mtime_ns(&data_dir.join("config.json"));
        let last_custom_mtime = file_mtime_ns(&data_dir.join("custom-items.json"));
        Self {
            data_dir,
            plugin_root,
            audio,
            last_cfg_mtime,
            last_custom_mtime,
            ipc_endpoint_override: None,
        }
    }
}

pub fn file_mtime_ns(path: &Path) -> u128 {
    std::fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn parse_sound_channel(slot: &str) -> Option<SoundChannel> {
    match slot {
        "ui" => Some(SoundChannel::Ui),
        "progress" => Some(SoundChannel::Progress),
        "stamp" => Some(SoundChannel::Stamp),
        "bounce" => Some(SoundChannel::Bounce),
        _ => None,
    }
}

fn resolve_overlay_binary(plugin_root: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let bin_name = "quota-meme-overlay.exe";
    #[cfg(not(target_os = "windows"))]
    let bin_name = "quota-meme-overlay";

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join(bin_name);
            if sibling.is_file() {
                return Some(sibling);
            }
        }
    }

    let plugin_native = plugin_root.join("native").join(bin_name);
    if plugin_native.is_file() {
        return Some(plugin_native);
    }

    let plugin_bin = plugin_root.join("bin").join(bin_name);
    if plugin_bin.is_file() {
        return Some(plugin_bin);
    }

    None
}

fn spawn_overlay_detached(data_dir: &Path, plugin_root: &Path) -> Result<(), String> {
    let bin = resolve_overlay_binary(plugin_root)
        .unwrap_or_else(|| {
            #[cfg(target_os = "windows")]
            {
                PathBuf::from("quota-meme-overlay.exe")
            }
            #[cfg(not(target_os = "windows"))]
            {
                PathBuf::from("quota-meme-overlay")
            }
        });

    let mut cmd = Command::new(&bin);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .env("QUOTA_MEMES_HOME", data_dir)
        .env("QUOTA_MEMES_PLUGIN_ROOT", plugin_root);

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to spawn overlay ({}): {e}", bin.display()))
}

fn send_config_updated_ipc(
    data_dir: &Path,
    custom_items_opt: Option<Vec<quota_core::models::CatalogItem>>,
    endpoint_override: Option<&IpcEndpoint>,
) {
    let cfg = load_plugin_config(data_dir);
    let item = get_active_catalog_item(&cfg, data_dir);
    let state = load_plugin_state(data_dir);
    let slice = build_overlay_config_slice(&cfg);
    if let Ok(cfg_val) = serde_json::to_value(&slice) {
        let ev = OverlayEvent::ConfigUpdated {
            config: cfg_val,
            item,
            custom_items: custom_items_opt,
            state: Some(state),
        };
        let _ = send_overlay_event(&ev, endpoint_override, 300);
    }
}

/// Dispatch all synchronous Studio RPC actions in-process.
/// Note: `pickCustomSound`, `refreshQuota`, and `syncPricesNow` should be spawned on a
/// background thread by the WebView host, though `refreshQuota` and `syncPricesNow` also have
/// direct helper functions (`run_refresh_quota`, `run_sync_prices_now`) below.
pub fn dispatch_sync(ctx: &mut RpcContext, action: &str, payload: &Value) -> RpcDispatchOutcome {
    match action {
        "getInitialData" => {
            let config = load_plugin_config(&ctx.data_dir);
            let state = slim_state_for_studio(load_plugin_state(&ctx.data_dir));
            let custom_items = load_custom_items(&ctx.data_dir);
            let item = get_active_catalog_item(&config, &ctx.data_dir);
            let overlay_running = is_overlay_running(ctx.ipc_endpoint_override.as_ref());
            let daily_history = load_daily_history(&ctx.data_dir);

            RpcDispatchOutcome::ok(json!({
                "config": config,
                "state": state,
                "item": item,
                "customItems": custom_items,
                "overlayRunning": overlay_running,
                "dailyHistory": daily_history,
            }))
        }

        "getDailyHistory" => {
            let history = load_daily_history(&ctx.data_dir);
            let today = local_date_today();
            RpcDispatchOutcome::ok(json!({
                "history": history,
                "today": today,
            }))
        }

        "saveConfig" => {
            let mut new_title = None;
            if let Some(cfg_val) = payload.get("config").filter(|v| v.is_object()) {
                let cfg_path = ctx.data_dir.join("config.json");
                if let Err(e) = atomic_write_json(&cfg_path, cfg_val) {
                    return RpcDispatchOutcome::err(format!("Failed to save config.json: {e}"));
                }
                ctx.last_cfg_mtime = file_mtime_ns(&cfg_path);
                let cfg = load_plugin_config(&ctx.data_dir);
                new_title = Some(tr(get_lang(&cfg), "studio_title").to_string());
                let custom_items = load_custom_items(&ctx.data_dir);
                send_config_updated_ipc(
                    &ctx.data_dir,
                    Some(custom_items),
                    ctx.ipc_endpoint_override.as_ref(),
                );
            }
            RpcDispatchOutcome {
                response: RpcResponse::ok(json!({ "saved": true })),
                new_window_title: new_title,
                close_window: false,
            }
        }

        "saveCustomItems" => {
            if let Some(items_val) = payload.get("items").filter(|v| v.is_array()) {
                let custom_path = ctx.data_dir.join("custom-items.json");
                if let Err(e) = atomic_write_json(&custom_path, items_val) {
                    return RpcDispatchOutcome::err(format!(
                        "Failed to save custom-items.json: {e}"
                    ));
                }
                ctx.last_custom_mtime = file_mtime_ns(&custom_path);
                let items = load_custom_items(&ctx.data_dir);
                send_config_updated_ipc(
                    &ctx.data_dir,
                    Some(items),
                    ctx.ipc_endpoint_override.as_ref(),
                );
            }
            RpcDispatchOutcome::ok(json!({ "saved": true }))
        }

        "resetSession" => {
            let state = reset_session_state(&ctx.data_dir);
            let cfg = load_plugin_config(&ctx.data_dir);
            let item = get_active_catalog_item(&cfg, &ctx.data_dir);
            let ev = OverlayEvent::StateReset {
                session_key: None,
                window_address: None,
                item,
                state: state.clone(),
            };
            let _ = send_overlay_event(&ev, ctx.ipc_endpoint_override.as_ref(), 300);
            match serde_json::to_value(&state) {
                Ok(v) => RpcDispatchOutcome::ok(v),
                Err(e) => RpcDispatchOutcome::err(e.to_string()),
            }
        }

        "refreshQuota" => RpcDispatchOutcome {
            response: run_refresh_quota(&ctx.data_dir),
            new_window_title: None,
            close_window: false,
        },

        "syncPricesNow" => {
            let recalc = payload
                .get("recalculate")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let resp = run_sync_prices_now(&ctx.data_dir, recalc, ctx.ipc_endpoint_override.as_ref());
            ctx.last_cfg_mtime = file_mtime_ns(&ctx.data_dir.join("config.json"));
            RpcDispatchOutcome {
                response: resp,
                new_window_title: None,
                close_window: false,
            }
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
            let resp = run_recalculate_costs(
                &ctx.data_dir,
                sync_first,
                scan_transcripts,
                ctx.ipc_endpoint_override.as_ref(),
            );
            ctx.last_cfg_mtime = file_mtime_ns(&ctx.data_dir.join("config.json"));
            RpcDispatchOutcome {
                response: resp,
                new_window_title: None,
                close_window: false,
            }
        }

        "overlayStart" => {
            if !is_overlay_running(ctx.ipc_endpoint_override.as_ref()) {
                let _ = spawn_overlay_detached(&ctx.data_dir, &ctx.plugin_root);
            }
            RpcDispatchOutcome::ok(json!({ "running": true }))
        }

        "overlayStop" => {
            let _ = send_overlay_event(
                &OverlayEvent::Quit,
                ctx.ipc_endpoint_override.as_ref(),
                300,
            );
            RpcDispatchOutcome::ok(json!({ "running": false }))
        }

        "overlayStatus" => {
            let running = is_overlay_running(ctx.ipc_endpoint_override.as_ref());
            RpcDispatchOutcome::ok(json!({ "running": running }))
        }

        "testRain" => {
            let raw_count = payload
                .get("spawnCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(3);
            let spawn_count = raw_count.clamp(1, 200) as u64;
            let cfg = load_plugin_config(&ctx.data_dir);
            let item = get_active_catalog_item(&cfg, &ctx.data_dir);
            let slice = build_overlay_config_slice(&cfg);
            let ev = OverlayEvent::TestRain {
                spawn_count,
                session_key: None,
                window_address: None,
                item,
                config: slice,
            };
            let _ = send_overlay_event(&ev, ctx.ipc_endpoint_override.as_ref(), 300);
            RpcDispatchOutcome::ok(json!({ "ok": true }))
        }

        "playSound" => {
            let kind = payload
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or("stamp");
            let cfg = load_plugin_config(&ctx.data_dir);
            let _ = ctx.audio.play_preview_slot(kind, &cfg.audio);
            RpcDispatchOutcome::ok(json!({ "ok": true }))
        }

        "clearCustomSound" => {
            let slot = payload
                .get("slot")
                .and_then(|v| v.as_str())
                .unwrap_or("stamp");
            let mut cfg = load_plugin_config(&ctx.data_dir);
            let bundle_id = resolve_target_bundle_id(payload, &cfg.audio);

            if let Err(e) = clear_custom_sound(slot, &ctx.data_dir, &bundle_id) {
                return RpcDispatchOutcome::err(e);
            }

            if let Some(ch) = parse_sound_channel(slot) {
                if let Some(bundles) = cfg.audio.sound_bundles.as_mut() {
                    if let Some(entry) = bundles.get_mut(&bundle_id) {
                        entry.custom_files.remove(&ch);
                        entry.custom_file_names.remove(&ch);
                    }
                }
            }

            if let Err(e) = save_plugin_config(&cfg, &ctx.data_dir) {
                return RpcDispatchOutcome::err(format!("Failed to save config.json: {e}"));
            }
            ctx.last_cfg_mtime = file_mtime_ns(&ctx.data_dir.join("config.json"));
            send_config_updated_ipc(&ctx.data_dir, None, ctx.ipc_endpoint_override.as_ref());
            RpcDispatchOutcome::ok(json!({ "cleared": true, "bundleId": bundle_id }))
        }

        "deleteSoundBundle" => {
            let bundle_id = payload
                .get("bundleId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if !bundle_id.is_empty() && !is_built_in_bundle_id(bundle_id) {
                if let Err(e) = delete_bundle_sounds(bundle_id, &ctx.data_dir) {
                    return RpcDispatchOutcome::err(e);
                }
            }
            RpcDispatchOutcome::ok(json!({ "deleted": true, "bundleId": bundle_id }))
        }

        "closeStudio" => RpcDispatchOutcome {
            response: RpcResponse::ok(json!({ "closing": true })),
            new_window_title: None,
            close_window: true,
        },

        "quitAll" => {
            let _ = send_overlay_event(
                &OverlayEvent::Quit,
                ctx.ipc_endpoint_override.as_ref(),
                400,
            );
            RpcDispatchOutcome {
                response: RpcResponse::ok(json!({ "closing": true, "overlayStopped": true })),
                new_window_title: None,
                close_window: true,
            }
        }

        "openExternalUrl" => {
            let url = payload.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if url.starts_with("https://") {
                let _ = open::that(url);
            }
            RpcDispatchOutcome::ok(json!({ "ok": true }))
        }

        other => RpcDispatchOutcome::err(format!("Unknown action: {other}")),
    }
}

pub fn resolve_target_bundle_id(
    payload: &Value,
    audio_cfg: &quota_core::models::AudioSettings,
) -> String {
    if let Some(id) = payload
        .get("bundleId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return id.to_string();
    }
    if let Some(id) = audio_cfg
        .active_bundle_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return id.to_string();
    }
    audio_cfg.timbre.as_str().to_string()
}

/// Background-safe quota refresh helper (`refreshQuota`).
pub fn run_refresh_quota(data_dir: &Path) -> RpcResponse {
    let existing = load_plugin_state(data_dir);
    let opts = FetchQuotaOptions {
        force_refresh: true,
        ..Default::default()
    };
    let fetched = fetch_agy_usage_quota(existing.last_quota_snapshot.as_ref(), &opts);
    if let Some(quota) = fetched {
        let _lock = acquire_state_lock(data_dir);
        let mut latest = load_plugin_state(data_dir);
        latest.last_quota_snapshot = Some(quota.clone());
        let _ = save_plugin_state(&latest, data_dir);
        return RpcResponse::ok(json!({ "quota": quota }));
    }
    RpcResponse::ok(json!({ "quota": existing.last_quota_snapshot }))
}

/// Background-safe pricing sync helper (`syncPricesNow`).
pub fn run_sync_prices_now(
    data_dir: &Path,
    recalculate: bool,
    endpoint_override: Option<&IpcEndpoint>,
) -> RpcResponse {
    let res = maybe_auto_sync_pricing(data_dir, true);
    let config = load_plugin_config(data_dir);
    if recalculate && res.is_some() {
        let recalc = recalculate_all_costs(
            data_dir,
            &RecalculateOptions {
                sync_prices_first: false,
                scan_transcripts: true,
                home_dir_override: None,
                broadcast_ipc: true,
                ipc_endpoint_override: endpoint_override.cloned(),
            },
        );
        return RpcResponse::ok(json!({
            "synced": true,
            "result": res,
            "config": recalc.config,
            "state": slim_state_for_studio(recalc.state),
            "dailyHistory": recalc.daily_history,
            "recalculateSummary": recalc.summary,
        }));
    }
    RpcResponse::ok(json!({
        "synced": res.is_some(),
        "result": res,
        "config": config,
    }))
}

/// Background-safe cost re-conversion helper (`recalculateCosts`).
pub fn run_recalculate_costs(
    data_dir: &Path,
    sync_prices_first: bool,
    scan_transcripts: bool,
    endpoint_override: Option<&IpcEndpoint>,
) -> RpcResponse {
    let recalc = recalculate_all_costs(
        data_dir,
        &RecalculateOptions {
            sync_prices_first,
            scan_transcripts,
            home_dir_override: None,
            broadcast_ipc: true,
            ipc_endpoint_override: endpoint_override.cloned(),
        },
    );
    RpcResponse::ok(json!({
        "summary": recalc.summary,
        "config": recalc.config,
        "state": slim_state_for_studio(recalc.state),
        "dailyHistory": recalc.daily_history,
    }))
}

/// Background-safe custom sound import helper called after `rfd::FileDialog` selects a file.
pub fn apply_custom_sound_import(
    data_dir: &Path,
    slot: &str,
    bundle_id_override: Option<&str>,
    source_path: &Path,
    endpoint_override: Option<&IpcEndpoint>,
) -> Result<(RpcResponse, u128), String> {
    let mut cfg = load_plugin_config(data_dir);
    let payload_stub = match bundle_id_override {
        Some(bid) => json!({ "bundleId": bid }),
        None => json!({}),
    };
    let bundle_id = resolve_target_bundle_id(&payload_stub, &cfg.audio);

    let (dest_path, orig_name) = import_custom_sound(slot, source_path, data_dir, &bundle_id)?;
    let dest_str = dest_path.to_string_lossy().to_string();

    let Some(channel) = parse_sound_channel(slot) else {
        return Err(format!("Invalid sound slot: {slot}"));
    };

    let bundles = cfg.audio.sound_bundles.get_or_insert_with(BTreeMap::new);
    let entry = bundles.entry(bundle_id.clone()).or_insert_with(|| {
        let base_style = AudioTimbre::from_id(&bundle_id)
            .map(SoundBundleFallback::from)
            .unwrap_or(SoundBundleFallback::Silent);
        SoundBundle {
            id: bundle_id.clone(),
            name: bundle_id.clone(),
            is_custom: !is_built_in_bundle_id(&bundle_id),
            base_style,
            custom_files: BTreeMap::new(),
            custom_file_names: BTreeMap::new(),
        }
    });
    entry.custom_files.insert(channel, dest_str.clone());
    entry.custom_file_names.insert(channel, orig_name.clone());

    save_plugin_config(&cfg, data_dir)
        .map_err(|e| format!("Failed to save config.json: {e}"))?;
    let new_mtime = file_mtime_ns(&data_dir.join("config.json"));
    send_config_updated_ipc(data_dir, None, endpoint_override);

    Ok((
        RpcResponse::ok(json!({
            "path": dest_str,
            "name": orig_name,
            "bundleId": bundle_id,
        })),
        new_mtime,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use quota_core::ipc::IpcServer;
    use quota_core::models::{CatalogItem, LanguageCode};
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_test_dir(label: &str) -> PathBuf {
        let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "quota_studio_rpc_test_{label}_{}_{}",
            std::process::id(),
            id
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn make_ctx(data_dir: &Path, endpoint: Option<IpcEndpoint>) -> RpcContext {
        let mut ctx = RpcContext::new(
            data_dir.to_path_buf(),
            data_dir.to_path_buf(),
            FoleyAudioPlayer::new(),
        );
        ctx.ipc_endpoint_override = endpoint;
        ctx
    }

    fn poll_events_wait(server: &mut IpcServer) -> Vec<OverlayEvent> {
        for _ in 0..60 {
            let events = server.poll_events();
            if !events.is_empty() {
                return events;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        server.poll_events()
    }

    fn write_tiny_wav(path: &Path) {
        // Minimal valid 16-bit mono PCM WAV (22050 Hz, 100 samples)
        let sample_rate: u32 = 22050;
        let num_samples: u32 = 100;
        let data_size = num_samples * 2;
        let file_size = 36 + data_size;
        let mut buf = Vec::with_capacity((44 + data_size) as usize);
        buf.extend_from_slice(b"RIFF");
        buf.extend_from_slice(&file_size.to_le_bytes());
        buf.extend_from_slice(b"WAVE");
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&16u32.to_le_bytes());
        buf.extend_from_slice(&1u16.to_le_bytes()); // PCM
        buf.extend_from_slice(&1u16.to_le_bytes()); // mono
        buf.extend_from_slice(&sample_rate.to_le_bytes());
        buf.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // byte rate
        buf.extend_from_slice(&2u16.to_le_bytes()); // block align
        buf.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&data_size.to_le_bytes());
        for i in 0..num_samples {
            let sample = ((i as f32 * 0.2).sin() * 10000.0) as i16;
            buf.extend_from_slice(&sample.to_le_bytes());
        }
        std::fs::write(path, buf).expect("write tiny wav");
    }

    #[test]
    fn get_initial_data_and_save_config_and_custom_items_roundtrip() {
        let dir = temp_test_dir("bootstrap_save");
        let mut server = IpcServer::bind(&IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: 0,
        })
        .expect("bind loopback ipc server");
        let ep = server.endpoint();
        let mut ctx = make_ctx(&dir, Some(ep));

        // 1. getInitialData
        let init = dispatch_sync(&mut ctx, "getInitialData", &json!({}));
        assert!(init.response.ok);
        let data = init.response.data.unwrap();
        assert!(data.get("config").is_some());
        assert!(data.get("state").is_some());
        assert!(data.get("item").is_some());
        assert_eq!(data["overlayRunning"], Value::Bool(true));

        // Drain Ping from is_overlay_running
        let _ = poll_events_wait(&mut server);

        // 2. saveConfig with language switch to English
        let mut cfg = load_plugin_config(&dir);
        cfg.language = LanguageCode::En;
        cfg.bundle_threshold = 25;
        let save_out = dispatch_sync(&mut ctx, "saveConfig", &json!({ "config": cfg }));
        assert!(save_out.response.ok);
        assert_eq!(save_out.response.data.unwrap()["saved"], Value::Bool(true));
        assert_eq!(
            save_out.new_window_title.as_deref(),
            Some("Settings — Quota Memes")
        );

        let reloaded_cfg = load_plugin_config(&dir);
        assert_eq!(reloaded_cfg.language, LanguageCode::En);
        assert_eq!(reloaded_cfg.bundle_threshold, 25);

        let events = poll_events_wait(&mut server);
        assert!(events
            .iter()
            .any(|e| matches!(e, OverlayEvent::ConfigUpdated { .. })));

        // 3. saveCustomItems
        let custom = vec![CatalogItem {
            id: "banh-mi-test".to_string(),
            name: "Bánh Mì Test".to_string(),
            price_usd: 1.25,
            category: quota_core::models::ItemCategory::Food,
            is_custom: true,
            svg_id: None,
            image_path: None,
            stamp_data_url: None,
            created_at: None,
        }];
        let save_items = dispatch_sync(&mut ctx, "saveCustomItems", &json!({ "items": custom }));
        assert!(save_items.response.ok);
        assert_eq!(load_custom_items(&dir).len(), 1);
        assert_eq!(load_custom_items(&dir)[0].id, "banh-mi-test");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reset_session_and_overlay_ipc_actions_work() {
        let dir = temp_test_dir("overlay_ipc");
        let mut server = IpcServer::bind(&IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: 0,
        })
        .expect("bind loopback ipc server");
        let ep = server.endpoint();
        let mut ctx = make_ctx(&dir, Some(ep));

        // Seed state with spend
        let mut st = load_plugin_state(&dir);
        st.total_spent_usd = 12.5;
        st.session_count = 7;
        save_plugin_state(&st, &dir).unwrap();

        // resetSession
        let reset = dispatch_sync(&mut ctx, "resetSession", &json!({}));
        assert!(reset.response.ok);
        assert_eq!(reset.response.data.unwrap()["sessionCount"], json!(0));
        let events = poll_events_wait(&mut server);
        assert!(events
            .iter()
            .any(|e| matches!(e, OverlayEvent::StateReset { .. })));

        // overlayStatus
        let status = dispatch_sync(&mut ctx, "overlayStatus", &json!({}));
        assert!(status.response.ok);
        assert_eq!(status.response.data.unwrap()["running"], Value::Bool(true));
        let _ = poll_events_wait(&mut server);

        // testRain (clamps > 200 to 200)
        let rain = dispatch_sync(&mut ctx, "testRain", &json!({ "spawnCount": 999 }));
        assert!(rain.response.ok);
        let events = poll_events_wait(&mut server);
        assert!(events
            .iter()
            .any(|e| matches!(e, OverlayEvent::TestRain { spawn_count: 200, .. })));

        // overlayStop sends Quit
        let stop = dispatch_sync(&mut ctx, "overlayStop", &json!({}));
        assert!(stop.response.ok);
        assert_eq!(stop.response.data.unwrap()["running"], Value::Bool(false));
        let events = poll_events_wait(&mut server);
        assert!(events.iter().any(|e| matches!(e, OverlayEvent::Quit)));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sound_import_clear_delete_play_and_misc_actions_work() {
        let dir = temp_test_dir("audio_misc");
        let unused_ep = IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: 1,
        };
        let mut ctx = make_ctx(&dir, Some(unused_ep.clone()));

        // playSound
        let play = dispatch_sync(&mut ctx, "playSound", &json!({ "kind": "stamp" }));
        assert!(play.response.ok);

        // Import custom sound into custom bundle
        let src_wav = dir.join("ding.wav");
        write_tiny_wav(&src_wav);
        let (import_resp, new_mtime) = apply_custom_sound_import(
            &dir,
            "stamp",
            Some("custom-pack-test"),
            &src_wav,
            Some(&unused_ep),
        )
        .expect("import custom sound");
        assert!(import_resp.ok);
        assert!(new_mtime > 0);
        let imported_path = import_resp.data.unwrap()["path"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(Path::new(&imported_path).is_file());

        // clearCustomSound removes file and config entry
        let clear = dispatch_sync(
            &mut ctx,
            "clearCustomSound",
            &json!({ "slot": "stamp", "bundleId": "custom-pack-test" }),
        );
        assert!(clear.response.ok);
        assert!(!Path::new(&imported_path).exists());

        // Re-import then deleteSoundBundle
        let _ = apply_custom_sound_import(
            &dir,
            "ui",
            Some("custom-pack-test"),
            &src_wav,
            Some(&unused_ep),
        )
        .unwrap();
        assert!(dir.join("sounds").join("custom-pack-test").is_dir());

        // Built-in bundle cannot be deleted
        let del_builtin = dispatch_sync(
            &mut ctx,
            "deleteSoundBundle",
            &json!({ "bundleId": "water" }),
        );
        assert!(del_builtin.response.ok);

        // Custom bundle folder is deleted
        let del_custom = dispatch_sync(
            &mut ctx,
            "deleteSoundBundle",
            &json!({ "bundleId": "custom-pack-test" }),
        );
        assert!(del_custom.response.ok);
        assert!(!dir.join("sounds").join("custom-pack-test").exists());

        // syncPricesNow when offlineManualPricing=true returns synced: false cleanly
        let mut cfg = load_plugin_config(&dir);
        cfg.offline_manual_pricing = true;
        save_plugin_config(&cfg, &dir).unwrap();
        let sync_res = dispatch_sync(&mut ctx, "syncPricesNow", &json!({}));
        assert!(sync_res.response.ok);
        assert_eq!(sync_res.response.data.unwrap()["synced"], Value::Bool(false));

        // closeStudio sets close_window
        let close = dispatch_sync(&mut ctx, "closeStudio", &json!({}));
        assert!(close.response.ok);
        assert!(close.close_window);

        // quitAll sets close_window and stops overlay
        let quit_all = dispatch_sync(&mut ctx, "quitAll", &json!({}));
        assert!(quit_all.response.ok);
        assert!(quit_all.close_window);
        assert_eq!(
            quit_all.response.data.unwrap()["overlayStopped"],
            Value::Bool(true)
        );

        // openExternalUrl blocks non-https safely without opening
        let ext = dispatch_sync(
            &mut ctx,
            "openExternalUrl",
            &json!({ "url": "file:///etc/passwd" }),
        );
        assert!(ext.response.ok);

        // Unknown action returns ok: false
        let unknown = dispatch_sync(&mut ctx, "doesNotExist", &json!({}));
        assert!(!unknown.response.ok);
        assert!(unknown
            .response
            .error
            .unwrap()
            .contains("Unknown action: doesNotExist"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_history_bootstrap_and_rpc_action_work() {
        let dir = temp_test_dir("daily_history");
        let unused_ep = IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: 1,
        };
        let mut ctx = make_ctx(&dir, Some(unused_ep));
        let today = local_date_today();

        quota_core::daily::record_daily_delta(
            &dir,
            &today,
            "antigravity-cli",
            "claude-sonnet-4.5",
            3.25,
            1000,
            200,
            500,
            400,
            100,
            2,
        );

        let init = dispatch_sync(&mut ctx, "getInitialData", &json!({}));
        assert!(init.response.ok);
        let init_data = init.response.data.unwrap();
        assert_eq!(init_data["dailyHistory"]["lastActiveDate"], json!(today));
        assert_eq!(
            init_data["dailyHistory"]["days"][&today]["totalSpentUSD"],
            json!(3.25)
        );
        assert_eq!(
            init_data["dailyHistory"]["days"][&today]["turnCount"],
            json!(2)
        );

        let daily_res = dispatch_sync(&mut ctx, "getDailyHistory", &json!({}));
        assert!(daily_res.response.ok);
        let daily_data = daily_res.response.data.unwrap();
        assert_eq!(daily_data["today"], json!(today));
        assert_eq!(
            daily_data["history"]["days"][&today]["totalSpentUSD"],
            json!(3.25)
        );
        assert_eq!(
            daily_data["history"]["days"][&today]["totalTokens"],
            json!(2200)
        );
        assert_eq!(
            daily_data["history"]["days"][&today]["byApp"]["antigravity-cli"]["turnCount"],
            json!(2)
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn slim_state_for_studio_strips_heavy_fields_and_caps_sessions() {
        let mut st = quota_core::storage::create_default_plugin_state();
        st.total_spent_usd = 42.5;
        st.session_count = 12;
        st.cursors.insert("conv-1".to_string(), vec![1, 2, 3]);
        st.window_to_session
            .insert("0x1".to_string(), "agy:conv-1".to_string());
        st.recent_turns.push(quota_core::models::RecordedTurn {
            id: "turn-1".to_string(),
            ..Default::default()
        });
        st.pending_turn = Some(quota_core::models::PendingTurnState {
            conversation_id: "conv-1".to_string(),
            ..Default::default()
        });
        st.cli_pools.insert(
            "antigravity-cli".to_string(),
            quota_core::models::SessionBucket {
                session_key: "cli:antigravity-cli".to_string(),
                total_spent_usd: 42.5,
                ..Default::default()
            },
        );
        for i in 0..40usize {
            let key = format!("agy:s-{i:02}");
            st.sessions.insert(
                key.clone(),
                quota_core::models::SessionBucket {
                    session_key: key,
                    updated_at: format!("2026-12-06T10:{:02}:00Z", i),
                    ..Default::default()
                },
            );
        }

        let slim = slim_state_for_studio(st);
        assert!(slim.cursors.is_empty());
        assert!(slim.recent_turns.is_empty());
        assert!(slim.pending_turn.is_none());
        assert!(slim.window_to_session.is_empty());
        assert_eq!(slim.sessions.len(), STUDIO_MAX_SESSIONS);
        assert!(slim.sessions.contains_key("agy:s-39"));
        assert!(!slim.sessions.contains_key("agy:s-00"));
        assert_eq!(slim.cli_pools.len(), 1);
        assert_eq!(slim.total_spent_usd, 42.5);
        assert_eq!(slim.session_count, 12);
    }

    #[test]
    fn recalculate_costs_rpc_reprices_and_broadcasts_state() {
        let dir = temp_test_dir("recalc_rpc");
        let mut server = IpcServer::bind(&IpcEndpoint::Tcp {
            host: "127.0.0.1".to_string(),
            port: 0,
        })
        .expect("bind loopback ipc server");
        let ep = server.endpoint();
        let mut ctx = make_ctx(&dir, Some(ep));

        let mut st = load_plugin_state(&dir);
        st.total_spent_usd = 50.0;
        let b = quota_core::storage::get_or_create_session_bucket(
            &mut st,
            "agy:s1",
            quota_core::storage::SessionBucketMeta {
                app_id: Some(quota_core::models::TrackedAppId::AntigravityCli),
                last_model: Some("gemini-4-neon".to_string()),
                ..Default::default()
            },
        );
        b.total_input_tokens = 1_000_000;
        b.total_cache_read_tokens = 2_000_000;
        b.total_output_tokens = 100_000;
        b.total_spent_usd = 50.0;
        save_plugin_state(&st, &dir).unwrap();

        let out = dispatch_sync(
            &mut ctx,
            "recalculateCosts",
            &json!({ "syncPrices": false, "scanTranscripts": false }),
        );
        assert!(out.response.ok);
        let data = out.response.data.unwrap();
        // 1M*$3 ($3) + 2M*$0.15 ($0.3) + 100k*$15 ($1.5) = $4.80
        assert!((data["summary"]["newTotalSpentUSD"].as_f64().unwrap() - 4.8).abs() < 1e-6);
        assert!((data["state"]["totalSpentUSD"].as_f64().unwrap() - 4.8).abs() < 1e-6);

        let events = poll_events_wait(&mut server);
        assert!(events
            .iter()
            .any(|e| matches!(e, OverlayEvent::ConfigUpdated { state: Some(_), .. })));

        let _ = std::fs::remove_dir_all(&dir);
    }
}

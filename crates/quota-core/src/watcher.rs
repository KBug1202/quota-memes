use crate::accumulator::compute_live_item_metrics;
use crate::adapters::{
    antigravity::{self, AntigravityAdapter},
    claude_code::ClaudeCodeAdapter,
    codex::CodexAdapter,
    gemini_cli::GeminiCliAdapter,
    ide_ext::IdeExtAdapter,
    TranscriptAdapter,
};
use crate::daily::{
    check_due_daily_summary, ensure_daily_rollover, local_date_today, record_daily_deltas_batch,
    DailyDeltaRecord,
};
use crate::ipc::{build_overlay_config_slice, send_overlay_event};
use crate::model_mapper::resolve_cli_model_pricing;
use crate::models::{
    AdapterContext, HyprlandWindowInfo, ModelMatchType, OverlayEvent, PluginState, QuotaScope,
    TokenUsageInput, TrackedAppId,
};
use crate::price_registry::maybe_auto_sync_pricing;
use crate::pricing_math::calculate_cost_receipt;
use crate::storage::{
    acquire_state_lock, get_active_catalog_item, get_data_dir, get_or_create_cli_pool,
    get_or_create_session_bucket, get_runtime_dir, load_plugin_config, load_plugin_state,
    save_plugin_state, touch_poll_marker, SessionBucketMeta,
};
use crate::window_matcher::scan_active_ai_windows;
use chrono::{Local, Timelike, Utc};
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const COLD_START_SEED_AGE_MS: u128 = 6 * 60 * 60 * 1000;
const ACTIVE_SCAN_AGE_MS: u128 = 10 * 60 * 1000;
const AUTO_SYNC_CHECK_INTERVAL_SECS: u64 = 15 * 60;
const DAILY_SUMMARY_CHECK_INTERVAL_SECS: u64 = 60 * 60;
const UNKNOWN_MODEL_SYNC_COOLDOWN_SECS: u64 = 10 * 60;
const WATCHER_IDLE_TICK: Duration = Duration::from_secs(1);

fn file_mtime_ns(path: &Path) -> u128 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

static LAST_UNKNOWN_MODEL_SYNC_EPOCH: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct DiscoveredCandidateSummary {
    pub app_id: TrackedAppId,
    pub session_key: String,
    pub conversation_id: String,
    pub file_path: PathBuf,
}

struct WatchedCandidate {
    app_id: TrackedAppId,
    session_key: String,
    conversation_id: String,
    cursor_prefix: String,
    file_path: PathBuf,
    adapter: Box<dyn TranscriptAdapter>,
    mtime_ms: u128,
    size: u64,
}

fn normalize_cwd(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

fn extract_transcript_cwd(app_id: TrackedAppId, file_path: &Path) -> Option<String> {
    if !matches!(app_id, TrackedAppId::ClaudeCodeCli | TrackedAppId::CodexCli) {
        return None;
    }
    use std::io::{BufRead, BufReader};
    let file = fs::File::open(file_path).ok()?;
    let reader = BufReader::new(file);
    for line in reader.lines().take(12).map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() || !trimmed.contains("cwd") {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
            let direct = val.get("cwd").and_then(|v| v.as_str());
            let nested = val
                .get("payload")
                .and_then(|p| p.get("cwd"))
                .and_then(|v| v.as_str());
            if let Some(cwd) = direct.or(nested).map(str::trim).filter(|s| !s.is_empty()) {
                return Some(cwd.to_string());
            }
        }
    }
    None
}

/// Resolves which active window (if any) owns `session_key` without ever stealing
/// an active sibling window that already belongs to a different session of the same CLI.
pub fn resolve_window_for_candidate(
    session_key: &str,
    app_id: TrackedAppId,
    cand_cwd: Option<&str>,
    active_windows: &[HyprlandWindowInfo],
    state: &PluginState,
) -> Option<String> {
    let app_windows: Vec<&HyprlandWindowInfo> = active_windows
        .iter()
        .filter(|w| w.app_id == Some(app_id))
        .collect();
    if app_windows.is_empty() {
        return None;
    }

    // 1. Existing exact binding for this session_key
    if let Some(w) = app_windows.iter().find(|w| {
        state
            .window_to_session
            .get(&w.address)
            .map(|s| s.as_str())
            == Some(session_key)
    }) {
        return Some(w.address.clone());
    }

    let is_bound_to_other_same_app_session = |addr: &str| -> bool {
        let Some(bound_key) = state.window_to_session.get(addr) else {
            return false;
        };
        if bound_key == session_key {
            return false;
        }
        state
            .sessions
            .get(bound_key)
            .map(|b| b.app_id == app_id)
            .unwrap_or(false)
    };

    let norm_cand_cwd = cand_cwd.map(normalize_cwd).filter(|s| !s.is_empty());

    // 2. Unbound / cross-app-stale window matching candidate cwd first, then any unbound window
    if let Some(ref ccwd) = norm_cand_cwd {
        if let Some(w) = app_windows.iter().find(|w| {
            !is_bound_to_other_same_app_session(&w.address)
                && w.cwd
                    .as_deref()
                    .map(normalize_cwd)
                    .as_deref()
                    == Some(ccwd.as_str())
        }) {
            return Some(w.address.clone());
        }
    }
    if let Some(w) = app_windows
        .iter()
        .find(|w| !is_bound_to_other_same_app_session(&w.address))
    {
        return Some(w.address.clone());
    }

    // 3. All active windows of this CLI are already bound to other sessions of the same CLI:
    //    - AntigravityCli uses PID-based hooks for exact window binding; never hijack another agy window.
    if app_id == TrackedAppId::AntigravityCli {
        return None;
    }
    //    - For watcher-tracked CLIs (Claude/Codex/Gemini/etc.): rebind if cwd matches (new chat in same repo terminal)
    //      or if there is only a single open window of that CLI.
    if let Some(ref ccwd) = norm_cand_cwd {
        if let Some(w) = app_windows.iter().find(|w| {
            w.cwd
                .as_deref()
                .map(normalize_cwd)
                .as_deref()
                == Some(ccwd.as_str())
        }) {
            return Some(w.address.clone());
        }
    }
    if app_windows.len() == 1 {
        return Some(app_windows[0].address.clone());
    }
    None
}

fn round10(val: f64) -> f64 {
    let factor = 1e10_f64;
    let r = (val * factor).round() / factor;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

fn system_time_ms(t: SystemTime) -> u128 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn collect_recent_files(
    root_dir: &Path,
    max_depth: usize,
    matcher: &dyn Fn(&Path) -> bool,
    max_age_ms: u128,
) -> Vec<(PathBuf, u128, u64)> {
    let mut results = Vec::new();
    if !root_dir.exists() {
        return results;
    }
    let now_ms = system_time_ms(SystemTime::now());

    fn walk(
        dir: &Path,
        depth: usize,
        max_depth: usize,
        matcher: &dyn Fn(&Path) -> bool,
        now_ms: u128,
        max_age_ms: u128,
        out: &mut Vec<(PathBuf, u128, u64)>,
    ) {
        if depth > max_depth {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let full = entry.path();
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                walk(&full, depth + 1, max_depth, matcher, now_ms, max_age_ms, out);
            } else if ft.is_file() && matcher(&full) {
                if let Ok(meta) = fs::metadata(&full) {
                    let mtime_ms = meta.modified().map(system_time_ms).unwrap_or(0);
                    if now_ms.saturating_sub(mtime_ms) <= max_age_ms {
                        out.push((full, mtime_ms, meta.len()));
                    }
                }
            }
        }
    }

    walk(root_dir, 0, max_depth, matcher, now_ms, max_age_ms, &mut results);
    results
}

fn ide_editor_config_dir(home: &Path, editor: &str) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = env::var("APPDATA") {
            let trimmed = appdata.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join(editor);
            }
        }
        home.join("AppData").join("Roaming").join(editor)
    }
    #[cfg(target_os = "macos")]
    {
        home.join("Library")
            .join("Application Support")
            .join(editor)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        home.join(".config").join(editor)
    }
}

fn resolve_root_conversation(
    conv_id: &str,
    child_to_parent: &HashMap<String, String>,
) -> String {
    let mut current = conv_id.to_string();
    let mut visited = HashSet::new();
    visited.insert(current.clone());
    for _ in 0..16 {
        let Some(parent) = child_to_parent.get(&current) else {
            break;
        };
        if !visited.insert(parent.clone()) {
            break;
        }
        current = parent.clone();
    }
    current
}

fn discover_candidates_in(
    home: &Path,
    max_age_ms: u128,
    include_subagents: bool,
) -> Vec<WatchedCandidate> {
    let mut out = Vec::new();

    // 1. Antigravity CLI, Desktop & IDE (O(1) direct transcript.jsonl stat per conversation + lazy child_to_parent)
    let now_ms = system_time_ms(SystemTime::now());
    for (sub, app_id, key_prefix) in [
        ("antigravity-cli", TrackedAppId::AntigravityCli, "agy"),
        ("antigravity", TrackedAppId::AntigravityDesktop, "agy-desktop"),
        ("antigravity-ide", TrackedAppId::AntigravityDesktop, "agy-desktop"),
    ] {
        let brain_dir = home.join(".gemini").join(sub).join("brain");
        let Ok(entries) = fs::read_dir(&brain_dir) else {
            continue;
        };

        let mut conv_dirs: Vec<(String, PathBuf)> = Vec::new();
        let mut recent_transcripts: Vec<(String, PathBuf, u128, u64)> = Vec::new();

        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_dir() {
                continue;
            }
            let conv_dir = entry.path();
            let Some(conv_id) = conv_dir.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let transcript_path = conv_dir
                .join(".system_generated")
                .join("logs")
                .join("transcript.jsonl");
            if let Ok(meta) = fs::metadata(&transcript_path) {
                if meta.is_file() {
                    let mtime_ms = meta.modified().map(system_time_ms).unwrap_or(0);
                    if now_ms.saturating_sub(mtime_ms) <= max_age_ms {
                        recent_transcripts.push((
                            conv_id.to_string(),
                            transcript_path,
                            mtime_ms,
                            meta.len(),
                        ));
                    }
                }
            }
            conv_dirs.push((conv_id.to_string(), conv_dir));
        }

        if recent_transcripts.is_empty() {
            continue;
        }

        // Only build child_to_parent when recent transcripts exist, and only inspect conv_dirs that actually have subagents/swarm metadata
        let mut child_to_parent: HashMap<String, String> = HashMap::new();
        for (parent_id, conv_dir) in &conv_dirs {
            let sys_gen = conv_dir.join(".system_generated");
            if !sys_gen.join("subagents").exists()
                && !sys_gen.join("swarm").join("members.json").exists()
            {
                continue;
            }
            for child_id in antigravity::discover_direct_children(conv_dir) {
                if child_id != *parent_id {
                    child_to_parent
                        .entry(child_id)
                        .or_insert_with(|| parent_id.clone());
                }
            }
        }

        for (conv_id, file_path, mtime_ms, size) in recent_transcripts {
            let root_conv_id = resolve_root_conversation(&conv_id, &child_to_parent);
            if root_conv_id != conv_id && !include_subagents {
                continue;
            }
            out.push(WatchedCandidate {
                app_id,
                session_key: format!("{}:{}", key_prefix, root_conv_id),
                conversation_id: conv_id,
                cursor_prefix: app_id.as_str().to_string(),
                file_path,
                adapter: Box::new(AntigravityAdapter),
                mtime_ms,
                size,
            });
        }
    }

    // 2. Claude Code CLI (max_depth = 5 so <project>/<session>/subagents/agent-*.jsonl is discovered)
    for (file_path, mtime_ms, size) in collect_recent_files(
        &home.join(".claude").join("projects"),
        5,
        &|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"),
        max_age_ms,
    ) {
        let id = file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("claude")
            .to_string();
        let is_subagent = file_path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            == Some("subagents");
        let (session_key, cursor_prefix) = if is_subagent {
            if !include_subagents {
                continue;
            }
            let parent_session = file_path
                .parent()
                .and_then(|p| p.parent())
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .unwrap_or(&id);
            (
                format!("claude:{}", parent_session),
                format!("{}:{}", TrackedAppId::ClaudeCodeCli.as_str(), parent_session),
            )
        } else {
            (
                format!("claude:{}", id),
                TrackedAppId::ClaudeCodeCli.as_str().to_string(),
            )
        };
        out.push(WatchedCandidate {
            app_id: TrackedAppId::ClaudeCodeCli,
            session_key,
            conversation_id: id,
            cursor_prefix,
            file_path,
            adapter: Box::new(ClaudeCodeAdapter),
            mtime_ms,
            size,
        });
    }

    // 3. OpenAI Codex CLI
    for (file_path, mtime_ms, size) in collect_recent_files(
        &home.join(".codex").join("sessions"),
        4,
        &|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"),
        max_age_ms,
    ) {
        let id = file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("codex")
            .to_string();
        out.push(WatchedCandidate {
            app_id: TrackedAppId::CodexCli,
            session_key: format!("codex:{}", id),
            conversation_id: id,
            cursor_prefix: TrackedAppId::CodexCli.as_str().to_string(),
            file_path,
            adapter: Box::new(CodexAdapter),
            mtime_ms,
            size,
        });
    }

    // 4. Gemini CLI
    for (file_path, mtime_ms, size) in collect_recent_files(
        &home.join(".gemini").join("tmp"),
        4,
        &|p| {
            let s = p.to_string_lossy().replace('\\', "/");
            s.contains("/chats/") && s.ends_with(".json")
        },
        max_age_ms,
    ) {
        let id = file_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("gemini")
            .to_string();
        out.push(WatchedCandidate {
            app_id: TrackedAppId::GeminiCli,
            session_key: format!("gemini-cli:{}", id),
            conversation_id: id,
            cursor_prefix: TrackedAppId::GeminiCli.as_str().to_string(),
            file_path,
            adapter: Box::new(GeminiCliAdapter),
            mtime_ms,
            size,
        });
    }

    // 5. VS Code / Cursor (Cline / Roo Code)
    for (editor, app_id) in [
        ("Code", TrackedAppId::VscodeExt),
        ("Cursor", TrackedAppId::CursorExt),
    ] {
        for ext in ["saoudrizwan.claude-dev", "rooveterinaryinc.roo-cline"] {
            let tasks_dir = ide_editor_config_dir(home, editor)
                .join("User")
                .join("globalStorage")
                .join(ext)
                .join("tasks");
            for (file_path, mtime_ms, size) in collect_recent_files(
                &tasks_dir,
                3,
                &|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n == "ui_messages.json")
                        .unwrap_or(false)
                },
                max_age_ms,
            ) {
                let task_id = file_path
                    .parent()
                    .and_then(|p| p.file_name())
                    .and_then(|n| n.to_str())
                    .unwrap_or("task")
                    .to_string();
                out.push(WatchedCandidate {
                    app_id,
                    session_key: format!("{}:{}", app_id.as_str(), task_id),
                    conversation_id: task_id,
                    cursor_prefix: app_id.as_str().to_string(),
                    file_path,
                    adapter: Box::new(IdeExtAdapter),
                    mtime_ms,
                    size,
                });
            }
        }
    }

    out
}

fn discover_candidates(max_age_ms: u128, include_subagents: bool) -> Vec<WatchedCandidate> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    discover_candidates_in(&home, max_age_ms, include_subagents)
}

/// Public helper for testing & diagnostics: discovers watched transcript candidates under a custom home dir.
pub fn discover_candidates_for_home(
    home: &Path,
    max_age_ms: u128,
    include_subagents: bool,
) -> Vec<DiscoveredCandidateSummary> {
    discover_candidates_in(home, max_age_ms, include_subagents)
        .into_iter()
        .map(|c| DiscoveredCandidateSummary {
            app_id: c.app_id,
            session_key: c.session_key,
            conversation_id: c.conversation_id,
            file_path: c.file_path,
        })
        .collect()
}

struct WatcherPidLock {
    pid_file: PathBuf,
    pid: u32,
}

impl WatcherPidLock {
    fn acquire() -> Self {
        let pid_file = get_runtime_dir().join("quota-memes-watch.pid");
        let pid = std::process::id();
        if let Ok(old_str) = fs::read_to_string(&pid_file) {
            if let Ok(old_pid) = old_str.trim().parse::<u32>() {
                if old_pid > 1 && old_pid != pid {
                    #[cfg(unix)]
                    unsafe {
                        libc::kill(old_pid as libc::pid_t, libc::SIGTERM);
                    }
                }
            }
        }
        let _ = fs::write(&pid_file, pid.to_string());
        Self { pid_file, pid }
    }
}

impl Drop for WatcherPidLock {
    fn drop(&mut self) {
        if let Ok(cur) = fs::read_to_string(&self.pid_file) {
            if cur.trim() == self.pid.to_string() {
                let _ = fs::remove_file(&self.pid_file);
            }
        }
    }
}

fn is_process_alive(pid: u32) -> bool {
    if pid <= 1 {
        return false;
    }
    #[cfg(unix)]
    {
        unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
    }
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        unsafe {
            match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                Ok(handle) => {
                    let _ = CloseHandle(handle);
                    true
                }
                Err(_) => false,
            }
        }
    }
    #[cfg(not(any(unix, target_os = "windows")))]
    {
        true
    }
}

pub fn run_multi_app_watcher(_poll_ms: u64, stop_flag: Arc<AtomicBool>) {
    let _pid_lock = WatcherPidLock::acquire();
    let expected_parent_pid = env::var("QUOTA_MEMES_WATCH_PARENT_PID")
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|&p| p > 1);
    let data_dir = get_data_dir();
    let mut seen_file_state: HashMap<PathBuf, (u128, u64)> = HashMap::new();

    // Cold-start seed: mark existing recent files (6h) as already parsed so startup never floods rain
    {
        let _lock = acquire_state_lock(&data_dir);
        let init_cfg = load_plugin_config(&data_dir);
        let mut initial_state = load_plugin_state(&data_dir);
        let mut seeded = false;
        for cand in discover_candidates(COLD_START_SEED_AGE_MS, init_cfg.include_subagents) {
            seen_file_state.insert(cand.file_path.clone(), (cand.mtime_ms, cand.size));
            let res = cand.adapter.read_turn_deltas(
                &AdapterContext {
                    conversation_id: cand.conversation_id,
                    transcript_path: cand.file_path.to_string_lossy().into_owned(),
                    model_name: None,
                    include_subagents: false,
                    cursor_prefix: Some(cand.cursor_prefix),
                },
                &initial_state.cursors,
            );
            initial_state.cursors = res.updated_cursors;
            seeded = true;
        }
        if seeded {
            let _ = save_plugin_state(&initial_state, &data_dir);
        }
    }
    touch_poll_marker(&data_dir);

    let sync_in_flight = Arc::new(AtomicBool::new(false));
    let spawn_background_pricing_sync = |dir: PathBuf, force: bool, guard: Arc<AtomicBool>| {
        if guard
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            let _ = std::thread::Builder::new()
                .name("quota-auto-pricing-sync".to_string())
                .spawn(move || {
                    let _ = maybe_auto_sync_pricing(&dir, force);
                    guard.store(false, Ordering::SeqCst);
                });
        }
    };

    // Startup non-blocking pricing sync check (0ms delay; skips immediately if within configured interval)
    spawn_background_pricing_sync(data_dir.clone(), false, Arc::clone(&sync_in_flight));
    let mut last_periodic_sync_check = Instant::now();
    let mut last_daily_summary_check = Instant::now()
        .checked_sub(Duration::from_secs(DAILY_SUMMARY_CHECK_INTERVAL_SECS))
        .unwrap_or_else(Instant::now);
    let mut last_checked_summary_date: Option<String> = None;
    let mut last_scan_at = Instant::now();

    let cfg_path = data_dir.join("config.json");
    let mut cached_config_mtime = file_mtime_ns(&cfg_path);
    let mut cached_config = load_plugin_config(&data_dir);
    let mut scan_interval =
        Duration::from_secs(cached_config.token_poll_interval_seconds.clamp(5, 3600));

    while !stop_flag.load(Ordering::Relaxed) {
        std::thread::sleep(WATCHER_IDLE_TICK);

        if stop_flag.load(Ordering::Relaxed) {
            break;
        }

        if let Some(parent_pid) = expected_parent_pid {
            if !is_process_alive(parent_pid) {
                break;
            }
        }

        // Reload config.json only when its mtime actually changes so interval updates take effect within 1s
        let cur_cfg_mtime = file_mtime_ns(&cfg_path);
        if cur_cfg_mtime != cached_config_mtime {
            cached_config_mtime = cur_cfg_mtime;
            cached_config = load_plugin_config(&data_dir);
            scan_interval =
                Duration::from_secs(cached_config.token_poll_interval_seconds.clamp(5, 3600));
        }

        if last_scan_at.elapsed() < scan_interval {
            continue;
        }
        last_scan_at = Instant::now();
        touch_poll_marker(&data_dir);
        let config = &cached_config;

        // Every 15 minutes, check if the configured pricing sync interval (default 24h) has elapsed
        if last_periodic_sync_check.elapsed() >= Duration::from_secs(AUTO_SYNC_CHECK_INTERVAL_SECS) {
            last_periodic_sync_check = Instant::now();
            spawn_background_pricing_sync(data_dir.clone(), false, Arc::clone(&sync_in_flight));
        }

        // Check daily summary at startup, once per hour, or once when crossing the scheduled HH:MM
        let now_local = Local::now();
        let today_local = now_local.format("%Y-%m-%d").to_string();
        let now_hm = (now_local.hour() as u8, now_local.minute() as u8);
        let target_hm = (
            config.daily_summary_hour.min(23),
            config.daily_summary_minute.min(59),
        );
        let crossed_scheduled_time =
            now_hm >= target_hm && last_checked_summary_date.as_deref() != Some(today_local.as_str());
        if last_daily_summary_check.elapsed()
            >= Duration::from_secs(DAILY_SUMMARY_CHECK_INTERVAL_SECS)
            || crossed_scheduled_time
        {
            last_daily_summary_check = Instant::now();
            if now_hm >= target_hm {
                last_checked_summary_date = Some(today_local);
            }
            let active_item = get_active_catalog_item(config, &data_dir);
            if let Some(summary) =
                check_due_daily_summary(&data_dir, config, &active_item, now_local)
            {
                let _ = send_overlay_event(&OverlayEvent::DailySummary { summary }, None, 150);
            }
        }

        let scan_age_ms = ACTIVE_SCAN_AGE_MS.max(scan_interval.as_millis().saturating_mul(2));
        let candidates = discover_candidates(scan_age_ms, config.include_subagents);
        let mut changed: Vec<WatchedCandidate> = Vec::new();
        for cand in candidates {
            let prev = seen_file_state.get(&cand.file_path).copied();
            if prev != Some((cand.mtime_ms, cand.size)) {
                seen_file_state.insert(cand.file_path.clone(), (cand.mtime_ms, cand.size));
                changed.push(cand);
            }
        }
        if changed.is_empty() {
            continue;
        }

        let _state_lock = acquire_state_lock(&data_dir);
        let mut state = load_plugin_state(&data_dir);
        let active_item = get_active_catalog_item(config, &data_dir);
        let today = local_date_today();
        let mut dirty = false;
        if ensure_daily_rollover(&mut state, config, &data_dir, &today) {
            dirty = true;
            let _ = send_overlay_event(
                &OverlayEvent::StateReset {
                    session_key: None,
                    window_address: None,
                    item: active_item.clone(),
                    state: state.clone(),
                },
                None,
                150,
            );
        }
        let active_windows = scan_active_ai_windows();

        for cand in changed {
            let res = cand.adapter.read_turn_deltas(
                &AdapterContext {
                    conversation_id: cand.conversation_id.clone(),
                    transcript_path: cand.file_path.to_string_lossy().into_owned(),
                    model_name: None,
                    include_subagents: false,
                    cursor_prefix: Some(cand.cursor_prefix.clone()),
                },
                &state.cursors,
            );
            state.cursors = res.updated_cursors;
            if res.deltas.is_empty() {
                continue;
            }

            let cand_cwd = extract_transcript_cwd(cand.app_id, &cand.file_path);
            let win_addr = resolve_window_for_candidate(
                &cand.session_key,
                cand.app_id,
                cand_cwd.as_deref(),
                &active_windows,
                &state,
            );
            let mut delta_cost_usd = 0.0;
            let mut delta_input_cost_usd = 0.0;
            let mut delta_cache_write_cost_usd = 0.0;
            let mut delta_cache_read_cost_usd = 0.0;
            let mut delta_output_cost_usd = 0.0;
            let mut delta_tokens: u64 = 0;
            let mut delta_input: u64 = 0;
            let mut delta_cache_write: u64 = 0;
            let mut delta_cache_read: u64 = 0;
            let mut delta_output: u64 = 0;
            let mut delta_thinking: u64 = 0;
            let mut latest_model = res
                .latest_main_model
                .unwrap_or_else(|| "unknown-model".to_string());
            let mut latest_provenance = "Snapshot Chuẩn".to_string();
            let mut daily_entries: Vec<DailyDeltaRecord> = Vec::new();

            for d in &res.deltas {
                let resolved = resolve_cli_model_pricing(
                    &d.model,
                    &config.pricing_models,
                    &config.model_overrides,
                );
                if resolved.match_type == ModelMatchType::Fallback {
                    let now_secs = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|dur| dur.as_secs())
                        .unwrap_or(0);
                    let prev_secs = LAST_UNKNOWN_MODEL_SYNC_EPOCH.load(Ordering::Relaxed);
                    if now_secs.saturating_sub(prev_secs) >= UNKNOWN_MODEL_SYNC_COOLDOWN_SECS
                        && LAST_UNKNOWN_MODEL_SYNC_EPOCH
                            .compare_exchange(prev_secs, now_secs, Ordering::SeqCst, Ordering::SeqCst)
                            .is_ok()
                    {
                        spawn_background_pricing_sync(
                            data_dir.clone(),
                            true,
                            Arc::clone(&sync_in_flight),
                        );
                    }
                }
                let receipt = calculate_cost_receipt(
                    &TokenUsageInput {
                        uncached_input_tokens: d.uncached_input_tokens as f64,
                        cache_write_tokens: d.cache_write_tokens as f64,
                        cache_read_tokens: d.cache_read_tokens as f64,
                        output_tokens: d.output_tokens as f64,
                        thinking_tokens: d.thinking_tokens as f64,
                        agentic_turns: 1.0,
                    },
                    &resolved.pricing,
                );
                delta_cost_usd += receipt.total_prompt_cost_usd;
                delta_input_cost_usd += receipt.uncached_input_usd;
                delta_cache_write_cost_usd += receipt.cache_write_usd;
                delta_cache_read_cost_usd += receipt.cache_read_usd;
                delta_output_cost_usd += receipt.output_and_thinking_usd;
                delta_input += d.uncached_input_tokens;
                delta_cache_write += d.cache_write_tokens;
                delta_cache_read += d.cache_read_tokens;
                delta_output += d.output_tokens;
                delta_thinking += d.thinking_tokens;
                delta_tokens += d.uncached_input_tokens
                    + d.cache_write_tokens
                    + d.cache_read_tokens
                    + d.output_tokens
                    + d.thinking_tokens;
                latest_model = d.model.clone();
                latest_provenance = resolved.provenance_label;

                daily_entries.push(DailyDeltaRecord {
                    date: today.clone(),
                    app_id: cand.app_id.as_str().to_string(),
                    model: d.model.clone(),
                    input_tokens: d.uncached_input_tokens,
                    cache_write_tokens: d.cache_write_tokens,
                    cache_read_tokens: d.cache_read_tokens,
                    output_tokens: d.output_tokens,
                    thinking_tokens: d.thinking_tokens,
                    input_cost_usd: receipt.uncached_input_usd,
                    cache_write_cost_usd: receipt.cache_write_usd,
                    cache_read_cost_usd: receipt.cache_read_usd,
                    output_cost_usd: receipt.output_and_thinking_usd,
                    total_cost_usd: receipt.total_prompt_cost_usd,
                    turn_count: 1,
                });

                state.total_input_tokens += d.uncached_input_tokens;
                state.total_cache_write_tokens += d.cache_write_tokens;
                state.total_cache_read_tokens += d.cache_read_tokens;
                state.total_output_tokens += d.output_tokens;
                state.total_thinking_tokens += d.thinking_tokens;
            }

            let short_id: String = cand.conversation_id.chars().take(8).collect();
            let session_tuple = {
                let bucket = get_or_create_session_bucket(
                    &mut state,
                    &cand.session_key,
                    SessionBucketMeta {
                        app_id: Some(cand.app_id),
                        label: Some(format!("{} · {}", cand.app_id.as_str(), short_id)),
                        window_address: win_addr.clone(),
                        last_model: Some(latest_model.clone()),
                        provenance_label: Some(latest_provenance.clone()),
                    },
                );
                let prev_m = compute_live_item_metrics(bucket.total_spent_usd, active_item.price_usd);
                let next_total = round10(bucket.total_spent_usd + delta_cost_usd);
                let next_m = compute_live_item_metrics(next_total, active_item.price_usd);
                let spawn_count = next_m.count.saturating_sub(prev_m.count);
                bucket.accumulated_usd = next_m.remainder_usd;
                bucket.session_count = next_m.count;
                bucket.total_spent_usd = next_total;
                bucket.input_cost_usd = round10(bucket.input_cost_usd + delta_input_cost_usd);
                bucket.cache_write_cost_usd =
                    round10(bucket.cache_write_cost_usd + delta_cache_write_cost_usd);
                bucket.cache_read_cost_usd =
                    round10(bucket.cache_read_cost_usd + delta_cache_read_cost_usd);
                bucket.output_cost_usd = round10(bucket.output_cost_usd + delta_output_cost_usd);
                bucket.total_input_tokens += delta_input;
                bucket.total_cache_write_tokens += delta_cache_write;
                bucket.total_cache_read_tokens += delta_cache_read;
                bucket.total_output_tokens += delta_output;
                bucket.total_thinking_tokens += delta_thinking;
                (
                    spawn_count,
                    bucket.accumulated_usd,
                    bucket.session_count,
                    bucket.total_spent_usd,
                    next_m.fill_ratio,
                )
            };

            let pool_tuple = {
                let pool = get_or_create_cli_pool(
                    &mut state,
                    cand.app_id,
                    SessionBucketMeta {
                        app_id: Some(cand.app_id),
                        label: Some(cand.app_id.as_str().to_string()),
                        window_address: win_addr.clone(),
                        last_model: Some(latest_model.clone()),
                        provenance_label: Some(latest_provenance.clone()),
                    },
                );
                let prev_m = compute_live_item_metrics(pool.total_spent_usd, active_item.price_usd);
                let next_total = round10(pool.total_spent_usd + delta_cost_usd);
                let next_m = compute_live_item_metrics(next_total, active_item.price_usd);
                let spawn_count = next_m.count.saturating_sub(prev_m.count);
                pool.accumulated_usd = next_m.remainder_usd;
                pool.session_count = next_m.count;
                pool.total_spent_usd = next_total;
                pool.input_cost_usd = round10(pool.input_cost_usd + delta_input_cost_usd);
                pool.cache_write_cost_usd =
                    round10(pool.cache_write_cost_usd + delta_cache_write_cost_usd);
                pool.cache_read_cost_usd =
                    round10(pool.cache_read_cost_usd + delta_cache_read_cost_usd);
                pool.output_cost_usd = round10(pool.output_cost_usd + delta_output_cost_usd);
                pool.total_input_tokens += delta_input;
                pool.total_cache_write_tokens += delta_cache_write;
                pool.total_cache_read_tokens += delta_cache_read;
                pool.total_output_tokens += delta_output;
                pool.total_thinking_tokens += delta_thinking;
                (
                    spawn_count,
                    pool.accumulated_usd,
                    pool.session_count,
                    pool.total_spent_usd,
                    next_m.fill_ratio,
                )
            };

            record_daily_deltas_batch(&data_dir, &daily_entries);

            let (active_spawn_count, active_acc, active_count, active_total, fill_ratio) =
                match config.quota_scope {
                    QuotaScope::PerCli => pool_tuple,
                    QuotaScope::PerSession => session_tuple,
                };

            if let Some(ref addr) = win_addr {
                state
                    .window_to_session
                    .insert(addr.clone(), cand.session_key.clone());
            }

            let next_global_total = round10(state.total_spent_usd + delta_cost_usd);
            let next_global = compute_live_item_metrics(next_global_total, active_item.price_usd);
            state.accumulated_usd = next_global.remainder_usd;
            state.session_count = next_global.count;
            state.total_spent_usd = next_global_total;
            state.total_input_cost_usd = round10(state.total_input_cost_usd + delta_input_cost_usd);
            state.total_cache_write_cost_usd =
                round10(state.total_cache_write_cost_usd + delta_cache_write_cost_usd);
            state.total_cache_read_cost_usd =
                round10(state.total_cache_read_cost_usd + delta_cache_read_cost_usd);
            state.total_output_cost_usd =
                round10(state.total_output_cost_usd + delta_output_cost_usd);
            dirty = true;

            let session_bucket_snap = state.sessions.get(&cand.session_key).cloned();
            let cli_pool_snap = state.cli_pools.get(cand.app_id.as_str()).cloned();
            let ev = OverlayEvent::TurnDelta {
                timestamp: Utc::now().to_rfc3339(),
                session_key: Some(cand.session_key),
                app_id: Some(cand.app_id),
                window_address: win_addr,
                delta_cost_usd,
                delta_tokens,
                model: latest_model,
                provenance_label: latest_provenance,
                spawn_count: active_spawn_count,
                accumulated_usd: active_acc,
                session_count: active_count,
                total_spent_usd: active_total,
                fill_ratio,
                session_bucket: session_bucket_snap,
                cli_pool_bucket: cli_pool_snap,
                item: active_item.clone(),
                quota: state.last_quota_snapshot.clone(),
                config: build_overlay_config_slice(config),
            };
            let _ = send_overlay_event(&ev, None, 150);
        }

        if dirty {
            let _ = save_plugin_state(&state, &data_dir);
        }
    }
}

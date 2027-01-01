use crate::accumulator::compute_live_item_metrics;
use crate::daily::local_date_today;
use crate::data::{
    clone_snapshot_models, default_items, DEFAULT_SELECTED_ITEM_ID, SNAPSHOT_UPDATED_AT,
};
use crate::models::{
    AudioSettings, CatalogItem, ComponentVisibilityConfig, CurrencyCode, LanguageCode,
    ModelPricing, PluginConfig, PluginState, PriceSource, PricingRegistryId, ProviderName,
    QuotaScope, RainScope, RelativeAnchor, SessionBucket, StudioCloseBehavior, SummaryPeriod,
    ThemeMode, TrackedAppId,
    UiScale, DEFAULT_VND_RATE,
};
use crate::sound_bundles::normalize_audio_bundles;
use chrono::Utc;
use serde::{de::DeserializeOwned, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::env;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Returns the canonical Quota Memes data directory.
/// Honors `QUOTA_MEMES_HOME`, explicitly IGNORES `PLUGIN_DATA` to prevent split-brain config.
pub fn get_data_dir() -> PathBuf {
    if let Ok(env_dir) = env::var("QUOTA_MEMES_HOME") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = env::var("APPDATA") {
            let trimmed = appdata.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("quota-memes");
            }
        }
        if let Some(cfg) = dirs::config_dir() {
            return cfg.join("quota-memes");
        }
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
        return home.join("AppData").join("Roaming").join("quota-memes");
    }
    #[cfg(not(target_os = "windows"))]
    {
        let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
        home.join(".config").join("quota-memes")
    }
}

pub fn get_runtime_dir() -> PathBuf {
    if let Ok(xdg) = env::var("XDG_RUNTIME_DIR") {
        let trimmed = xdg.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    env::temp_dir()
}

pub fn get_overlay_pid_path() -> PathBuf {
    get_runtime_dir().join("quota-memes.pid")
}

pub fn resolve_plugin_root() -> Option<PathBuf> {
    for var in ["QUOTA_MEMES_PLUGIN_ROOT", "PLUGIN_ROOT"] {
        if let Ok(val) = env::var(var) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                let p = PathBuf::from(trimmed);
                if p.exists() {
                    return Some(p);
                }
            }
        }
    }
    if let Ok(exe) = env::current_exe() {
        let mut cur = exe.parent();
        for _ in 0..4 {
            if let Some(dir) = cur {
                if dir.join("ui").join("items").exists() {
                    return Some(dir.to_path_buf());
                }
                if dir.join("plugin").join("ui").join("items").exists() {
                    return Some(dir.join("plugin"));
                }
                cur = dir.parent();
            } else {
                break;
            }
        }
    }
    None
}

pub fn atomic_write_json<T: Serialize>(file_path: &Path, data: &T) -> std::io::Result<()> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

    if let Some(dir) = file_path.parent() {
        if !dir.exists() {
            fs::create_dir_all(dir)?;
        }
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let pid = std::process::id();
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("data.json");
    let tmp_path = file_path.with_file_name(format!("{}.tmp.{}.{}.{}", file_name, pid, millis, seq));
    let json = serde_json::to_string_pretty(data)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    fs::write(&tmp_path, json)?;

    #[cfg(target_os = "windows")]
    {
        let mut last_err = None;
        for attempt in 0..6 {
            // `fs::rename` already replaces the destination on Windows. Deleting it first would let
            // other processes read a missing file (and fall back to defaults) or lose it on failure.
            match fs::rename(&tmp_path, file_path) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    last_err = Some(e);
                    if attempt < 5 {
                        std::thread::sleep(Duration::from_millis(10));
                    }
                }
            }
        }
        let _ = fs::remove_file(&tmp_path);
        Err(last_err.unwrap_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::Other, "atomic rename failed")
        }))
    }
    #[cfg(not(target_os = "windows"))]
    {
        fs::rename(&tmp_path, file_path)
    }
}

/// Cross-platform advisory file lock guard for `state.json` load-modify-save cycles.
pub struct StateLockGuard {
    path: PathBuf,
}

impl Drop for StateLockGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Acquires `<data_dir>/.state.lock` using atomic `create_new(true)`.
/// Cleans up stale locks (> 5s old), retries up to 400ms in 20ms steps, fails open with `None`.
pub fn acquire_state_lock(data_dir: &Path) -> Option<StateLockGuard> {
    if !data_dir.exists() {
        let _ = fs::create_dir_all(data_dir);
    }
    let lock_path = data_dir.join(".state.lock");
    let stale_after = Duration::from_secs(5);

    for attempt in 0..=20 {
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock_path)
        {
            Ok(mut f) => {
                let _ = write!(f, "{}", std::process::id());
                return Some(StateLockGuard { path: lock_path });
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                if let Ok(meta) = fs::metadata(&lock_path) {
                    if let Ok(modified) = meta.modified() {
                        if modified
                            .elapsed()
                            .map(|el| el > stale_after)
                            .unwrap_or(false)
                        {
                            let _ = fs::remove_file(&lock_path);
                            continue;
                        }
                    }
                }
                if attempt < 20 {
                    std::thread::sleep(Duration::from_millis(20));
                }
            }
            Err(_) => return None,
        }
    }
    None
}

fn read_json_safe<T: DeserializeOwned>(file_path: &Path) -> Option<T> {
    let raw = fs::read_to_string(file_path).ok()?;
    serde_json::from_str::<T>(&raw).ok()
}

pub fn create_default_components_config() -> ComponentVisibilityConfig {
    ComponentVisibilityConfig::default()
}

pub fn create_default_plugin_config() -> PluginConfig {
    PluginConfig {
        selected_item_id: DEFAULT_SELECTED_ITEM_ID.to_string(),
        currency: CurrencyCode::USD,
        vnd_rate: DEFAULT_VND_RATE,
        bundle_threshold: 10,
        audio: normalize_audio_bundles(&AudioSettings::default()),
        theme: ThemeMode::Light,
        language: LanguageCode::Vi,
        ui_scale: UiScale::Default,
        reduced_fx: false,
        pricing_locked: false,
        offline_manual_pricing: false,
        auto_pricing_sync: true,
        pricing_sync_interval_minutes: 1440,
        pricing_source_id: PricingRegistryId::Auto,
        pricing_models: clone_snapshot_models(),
        last_pricing_sync_at: SNAPSHOT_UPDATED_AT.to_string(),
        last_pricing_source: PriceSource::LiteLlmSnapshot,
        model_overrides: BTreeMap::new(),
        overlay_auto_start: true,
        always_show_icon: false,
        inline_card_enabled: false,
        include_subagents: true,
        show_count_badge: true,
        fall_distance_px: 0,
        default_icon_anchor: RelativeAnchor::default(),
        window_icon_offsets: BTreeMap::new(),
        hidden_icons: BTreeMap::new(),
        components: create_default_components_config(),
        quota_scope: QuotaScope::PerSession,
        rain_scope: RainScope::CliWindow,
        summary_period: SummaryPeriod::Month,
        studio_close_behavior: StudioCloseBehavior::Ask,
        daily_reset_overlay_at_midnight: true,
        daily_summary_enabled: true,
        daily_summary_hour: 22,
        daily_summary_minute: 0,
        daily_refresh_interval_minutes: 60,
        token_poll_interval_seconds: 30,
    }
}

pub fn create_default_plugin_state() -> PluginState {
    PluginState {
        accumulated_usd: 0.0,
        session_count: 0,
        total_spent_usd: 0.0,
        total_input_cost_usd: 0.0,
        total_cache_write_cost_usd: 0.0,
        total_cache_read_cost_usd: 0.0,
        total_output_cost_usd: 0.0,
        total_input_tokens: 0,
        total_cache_write_tokens: 0,
        total_cache_read_tokens: 0,
        total_output_tokens: 0,
        total_thinking_tokens: 0,
        cursors: BTreeMap::new(),
        pending_turn: None,
        pending_turns: BTreeMap::new(),
        recent_turns: Vec::new(),
        sessions: BTreeMap::new(),
        cli_pools: BTreeMap::new(),
        active_date: local_date_today(),
        window_to_session: BTreeMap::new(),
        last_quota_snapshot: None,
        updated_at: Utc::now().to_rfc3339(),
    }
}

pub fn load_plugin_config(data_dir: &Path) -> PluginConfig {
    let defaults = create_default_plugin_config();
    let cfg_path = data_dir.join("config.json");
    let Ok(raw_str) = fs::read_to_string(&cfg_path) else {
        return defaults;
    };
    let Ok(raw_val) = serde_json::from_str::<Value>(&raw_str) else {
        return defaults;
    };
    let Ok(mut stored) = serde_json::from_value::<PluginConfig>(raw_val.clone()) else {
        return defaults;
    };

    // Migration 1: sync legacy top-level showCountBadge -> components.showCountBadge
    let has_legacy_badge = raw_val
        .get("showCountBadge")
        .and_then(|v| v.as_bool());
    let has_comp_badge = raw_val
        .get("components")
        .and_then(|c| c.get("showCountBadge"))
        .and_then(|v| v.as_bool())
        .is_some();
    if let Some(legacy_val) = has_legacy_badge {
        if !has_comp_badge {
            stored.components.show_count_badge = legacy_val;
        }
    }
    stored.show_count_badge = stored.components.show_count_badge;

    // Migration 2: merge pricingModels (latest 2026 flagships first, preserve overrides/live rates & extra models)
    let has_stored_models = raw_val
        .get("pricingModels")
        .and_then(|v| v.as_array())
        .map(|a| !a.is_empty())
        .unwrap_or(false);
    stored.pricing_models = if !has_stored_models {
        defaults.pricing_models.clone()
    } else {
        let stored_by_id: HashMap<&str, &ModelPricing> = stored
            .pricing_models
            .iter()
            .map(|m| (m.id.as_str(), m))
            .collect();
        let defaults_by_id: HashSet<&str> = defaults
            .pricing_models
            .iter()
            .map(|m| m.id.as_str())
            .collect();

        let merged_list: Vec<ModelPricing> = defaults
            .pricing_models
            .iter()
            .map(|def_model| {
                if let Some(existing) = stored_by_id.get(def_model.id.as_str()) {
                    if existing.is_custom_override == Some(true)
                        || existing.source != PriceSource::LiteLlmSnapshot
                    {
                        let mut next = (*existing).clone();
                        if next.is_custom_override != Some(true) {
                            if next.context_tier.is_none() && def_model.context_tier.is_some() {
                                next.context_tier = def_model.context_tier.clone();
                            }
                            if next.provider != ProviderName::Anthropic
                                && next.price_cache_write > next.price_in
                            {
                                next.price_cache_write = next.price_in;
                            }
                        }
                        return next;
                    }
                }
                def_model.clone()
            })
            .collect();

        // Preserve any user custom models or dynamically discovered live models in their original order
        let mut extras: Vec<ModelPricing> = stored
            .pricing_models
            .iter()
            .filter(|extra| !defaults_by_id.contains(extra.id.as_str()))
            .cloned()
            .collect();
        extras.extend(merged_list);
        extras
    };

    // Migration 3: normalize audio bundles & migrate legacy customSounds
    stored.audio = normalize_audio_bundles(&stored.audio);

    // Migration 4: validate pricingSourceId fallback to Auto if missing/invalid & clamp intervals/times
    if raw_val.get("pricingSourceId").is_none() {
        stored.pricing_source_id = PricingRegistryId::Auto;
    }
    stored.pricing_sync_interval_minutes = stored.pricing_sync_interval_minutes.clamp(15, 10_080);
    stored.daily_refresh_interval_minutes = stored.daily_refresh_interval_minutes.clamp(5, 1440);
    stored.token_poll_interval_seconds = stored.token_poll_interval_seconds.clamp(5, 3600);
    stored.daily_summary_hour = stored.daily_summary_hour.min(23);
    stored.daily_summary_minute = stored.daily_summary_minute.min(59);

    // Migration 5: auto-migrate renamed/removed legacy default item IDs
    if stored.selected_item_id == "valorant-rr" {
        stored.selected_item_id = "valorant-vp".to_string();
    }
    let all_items = get_all_catalog_items(data_dir);
    if !all_items.iter().any(|item| item.id == stored.selected_item_id) {
        stored.selected_item_id = DEFAULT_SELECTED_ITEM_ID.to_string();
    }

    stored
}

pub fn save_plugin_config(config: &PluginConfig, data_dir: &Path) -> std::io::Result<()> {
    atomic_write_json(&data_dir.join("config.json"), config)
}

pub fn load_plugin_state(data_dir: &Path) -> PluginState {
    let state_path = data_dir.join("state.json");
    let mut merged = read_json_safe::<PluginState>(&state_path)
        .unwrap_or_else(create_default_plugin_state);

    // One-time safe migration from legacy agy PLUGIN_DATA state.json ONLY for the canonical user config dir
    let env_home_unset = env::var("QUOTA_MEMES_HOME")
        .map(|s| s.trim().is_empty())
        .unwrap_or(true);
    let canonical_dir = get_data_dir();
    let is_canonical = data_dir == canonical_dir;

    if env_home_unset
        && is_canonical
        && merged.total_spent_usd == 0.0
        && merged.sessions.is_empty()
    {
        if let Some(home) = dirs::home_dir() {
            let legacy_path = home
                .join(".gemini")
                .join("antigravity-cli")
                .join("plugin_data")
                .join("quota-memes")
                .join("state.json");
            if legacy_path.parent() != Some(data_dir) {
                if let Some(legacy) = read_json_safe::<PluginState>(&legacy_path) {
                    if legacy.total_spent_usd > 0.0 || !legacy.sessions.is_empty() {
                        merged = legacy;
                        let _ = atomic_write_json(&state_path, &merged);
                    }
                }
            }
        }
    }

    merged
}

pub fn save_plugin_state(state: &PluginState, data_dir: &Path) -> std::io::Result<()> {
    let mut to_save = state.clone();
    to_save.updated_at = Utc::now().to_rfc3339();
    atomic_write_json(&data_dir.join("state.json"), &to_save)
}

#[derive(Debug, Clone, Default)]
pub struct SessionBucketMeta {
    pub app_id: Option<TrackedAppId>,
    pub label: Option<String>,
    pub window_address: Option<String>,
    pub last_model: Option<String>,
    pub provenance_label: Option<String>,
}

pub fn get_or_create_session_bucket<'a>(
    state: &'a mut PluginState,
    session_key: &str,
    meta: SessionBucketMeta,
) -> &'a mut SessionBucket {
    let now = Utc::now().to_rfc3339();
    if state.sessions.contains_key(session_key) {
        let existing = state.sessions.get_mut(session_key).unwrap();
        if let Some(addr) = meta.window_address {
            existing.window_address = Some(addr);
        }
        if let Some(app_id) = meta.app_id {
            if existing.app_id == TrackedAppId::Unknown {
                existing.app_id = app_id;
            }
        }
        if let Some(label) = meta.label {
            existing.label = label;
        }
        if let Some(model) = meta.last_model {
            existing.last_model = model;
        }
        if let Some(prov) = meta.provenance_label {
            existing.provenance_label = prov;
        }
        existing.updated_at = now;
        return existing;
    }

    let created = SessionBucket {
        session_key: session_key.to_string(),
        app_id: meta.app_id.unwrap_or(TrackedAppId::AntigravityCli),
        label: meta.label.unwrap_or_else(|| session_key.to_string()),
        window_address: meta.window_address,
        accumulated_usd: 0.0,
        session_count: 0,
        total_spent_usd: 0.0,
        input_cost_usd: 0.0,
        cache_write_cost_usd: 0.0,
        cache_read_cost_usd: 0.0,
        output_cost_usd: 0.0,
        total_input_tokens: 0,
        total_cache_write_tokens: 0,
        total_cache_read_tokens: 0,
        total_output_tokens: 0,
        total_thinking_tokens: 0,
        last_model: meta.last_model.unwrap_or_else(|| "unknown-model".to_string()),
        provenance_label: meta
            .provenance_label
            .unwrap_or_else(|| "Snapshot Chuẩn".to_string()),
        updated_at: now,
    };
    state.sessions.insert(session_key.to_string(), created);
    state.sessions.get_mut(session_key).unwrap()
}

pub fn get_or_create_cli_pool(
    state: &mut PluginState,
    app_id: TrackedAppId,
    meta: SessionBucketMeta,
) -> &mut SessionBucket {
    let key = app_id.as_str().to_string();
    let now = Utc::now().to_rfc3339();
    if state.cli_pools.contains_key(&key) {
        let existing = state.cli_pools.get_mut(&key).unwrap();
        if let Some(addr) = meta.window_address {
            existing.window_address = Some(addr);
        }
        if let Some(label) = meta.label {
            existing.label = label;
        }
        if let Some(model) = meta.last_model {
            existing.last_model = model;
        }
        if let Some(prov) = meta.provenance_label {
            existing.provenance_label = prov;
        }
        existing.updated_at = now;
        return existing;
    }

    let created = SessionBucket {
        session_key: format!("cli:{}", key),
        app_id,
        label: meta.label.unwrap_or_else(|| key.clone()),
        window_address: meta.window_address,
        accumulated_usd: 0.0,
        session_count: 0,
        total_spent_usd: 0.0,
        input_cost_usd: 0.0,
        cache_write_cost_usd: 0.0,
        cache_read_cost_usd: 0.0,
        output_cost_usd: 0.0,
        total_input_tokens: 0,
        total_cache_write_tokens: 0,
        total_cache_read_tokens: 0,
        total_output_tokens: 0,
        total_thinking_tokens: 0,
        last_model: meta.last_model.unwrap_or_else(|| "unknown-model".to_string()),
        provenance_label: meta
            .provenance_label
            .unwrap_or_else(|| "Snapshot Chuẩn".to_string()),
        updated_at: now,
    };
    state.cli_pools.insert(key.clone(), created);
    state.cli_pools.get_mut(&key).unwrap()
}

pub fn load_custom_items(data_dir: &Path) -> Vec<CatalogItem> {
    let path = data_dir.join("custom-items.json");
    let Some(items) = read_json_safe::<Vec<CatalogItem>>(&path) else {
        return Vec::new();
    };
    items
        .into_iter()
        .filter(|i| !i.id.is_empty() && !i.name.is_empty() && i.price_usd.is_finite())
        .collect()
}

pub fn save_custom_items(items: &[CatalogItem], data_dir: &Path) -> std::io::Result<()> {
    atomic_write_json(&data_dir.join("custom-items.json"), &items)
}

pub fn get_all_catalog_items(data_dir: &Path) -> Vec<CatalogItem> {
    let mut items = default_items();
    items.extend(load_custom_items(data_dir));
    items
}

pub fn get_active_catalog_item(config: &PluginConfig, data_dir: &Path) -> CatalogItem {
    let all = get_all_catalog_items(data_dir);
    all.iter()
        .find(|item| item.id == config.selected_item_id)
        .cloned()
        .or_else(|| {
            default_items()
                .into_iter()
                .find(|item| item.id == DEFAULT_SELECTED_ITEM_ID)
        })
        .unwrap_or_else(|| default_items().into_iter().next().unwrap())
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

fn zero_bucket(bucket: &mut SessionBucket, now: &str) {
    bucket.accumulated_usd = 0.0;
    bucket.session_count = 0;
    bucket.total_spent_usd = 0.0;
    bucket.input_cost_usd = 0.0;
    bucket.cache_write_cost_usd = 0.0;
    bucket.cache_read_cost_usd = 0.0;
    bucket.output_cost_usd = 0.0;
    bucket.total_input_tokens = 0;
    bucket.total_cache_write_tokens = 0;
    bucket.total_cache_read_tokens = 0;
    bucket.total_output_tokens = 0;
    bucket.total_thinking_tokens = 0;
    bucket.updated_at = now.to_string();
}

pub fn recompute_state_totals(state: &mut PluginState, item_price_usd: f64) {
    let source_buckets: Vec<&SessionBucket> = if !state.sessions.is_empty() {
        state.sessions.values().collect()
    } else {
        state.cli_pools.values().collect()
    };

    state.total_spent_usd = round10(
        source_buckets
            .iter()
            .map(|b| b.total_spent_usd)
            .sum::<f64>(),
    );
    state.total_input_cost_usd = round10(
        source_buckets
            .iter()
            .map(|b| b.input_cost_usd)
            .sum::<f64>(),
    );
    state.total_cache_write_cost_usd = round10(
        source_buckets
            .iter()
            .map(|b| b.cache_write_cost_usd)
            .sum::<f64>(),
    );
    state.total_cache_read_cost_usd = round10(
        source_buckets
            .iter()
            .map(|b| b.cache_read_cost_usd)
            .sum::<f64>(),
    );
    state.total_output_cost_usd = round10(
        source_buckets
            .iter()
            .map(|b| b.output_cost_usd)
            .sum::<f64>(),
    );
    state.total_input_tokens = source_buckets.iter().map(|b| b.total_input_tokens).sum();
    state.total_cache_write_tokens = source_buckets
        .iter()
        .map(|b| b.total_cache_write_tokens)
        .sum();
    state.total_cache_read_tokens = source_buckets
        .iter()
        .map(|b| b.total_cache_read_tokens)
        .sum();
    state.total_output_tokens = source_buckets.iter().map(|b| b.total_output_tokens).sum();
    state.total_thinking_tokens = source_buckets.iter().map(|b| b.total_thinking_tokens).sum();

    let m = compute_live_item_metrics(state.total_spent_usd, item_price_usd);
    state.session_count = m.count;
    state.accumulated_usd = m.remainder_usd;
}

pub fn reset_single_session_state(session_key: &str, data_dir: &Path) -> PluginState {
    let _lock = acquire_state_lock(data_dir);
    let config = load_plugin_config(data_dir);
    let active_item = get_active_catalog_item(&config, data_dir);
    let mut state = load_plugin_state(data_dir);
    let now = Utc::now().to_rfc3339();

    let is_cli_pool_target = session_key.starts_with("cli:")
        || (state.cli_pools.contains_key(session_key) && !state.sessions.contains_key(session_key));

    if is_cli_pool_target {
        let pool_key = session_key.strip_prefix("cli:").unwrap_or(session_key);
        if let Some(pool) = state.cli_pools.get_mut(pool_key) {
            zero_bucket(pool, &now);
        }
        for bucket in state.sessions.values_mut() {
            if bucket.app_id.as_str() == pool_key {
                zero_bucket(bucket, &now);
            }
        }
    } else if let Some(target) = state.sessions.get_mut(session_key) {
        let target_app = target.app_id;
        zero_bucket(target, &now);

        let pool_key = target_app.as_str().to_string();
        let matching: Vec<&SessionBucket> = state
            .sessions
            .values()
            .filter(|s| s.app_id == target_app)
            .collect();
        let next_total = round10(matching.iter().map(|s| s.total_spent_usd).sum::<f64>());
        let next_in_cost = round10(matching.iter().map(|s| s.input_cost_usd).sum::<f64>());
        let next_cw_cost = round10(
            matching
                .iter()
                .map(|s| s.cache_write_cost_usd)
                .sum::<f64>(),
        );
        let next_cr_cost = round10(matching.iter().map(|s| s.cache_read_cost_usd).sum::<f64>());
        let next_out_cost = round10(matching.iter().map(|s| s.output_cost_usd).sum::<f64>());
        let next_in_tok: u64 = matching.iter().map(|s| s.total_input_tokens).sum();
        let next_cw_tok: u64 = matching.iter().map(|s| s.total_cache_write_tokens).sum();
        let next_cr_tok: u64 = matching.iter().map(|s| s.total_cache_read_tokens).sum();
        let next_out_tok: u64 = matching.iter().map(|s| s.total_output_tokens).sum();
        let next_think_tok: u64 = matching.iter().map(|s| s.total_thinking_tokens).sum();
        let pool_metrics = compute_live_item_metrics(next_total, active_item.price_usd);

        if let Some(pool) = state.cli_pools.get_mut(&pool_key) {
            pool.total_spent_usd = next_total;
            pool.accumulated_usd = pool_metrics.remainder_usd;
            pool.session_count = pool_metrics.count;
            pool.input_cost_usd = next_in_cost;
            pool.cache_write_cost_usd = next_cw_cost;
            pool.cache_read_cost_usd = next_cr_cost;
            pool.output_cost_usd = next_out_cost;
            pool.total_input_tokens = next_in_tok;
            pool.total_cache_write_tokens = next_cw_tok;
            pool.total_cache_read_tokens = next_cr_tok;
            pool.total_output_tokens = next_out_tok;
            pool.total_thinking_tokens = next_think_tok;
            pool.updated_at = now;
        }
    }

    recompute_state_totals(&mut state, active_item.price_usd);
    let _ = save_plugin_state(&state, data_dir);
    state
}

pub fn reset_session_state(data_dir: &Path) -> PluginState {
    let prev = load_plugin_state(data_dir);
    let mut fresh = create_default_plugin_state();
    fresh.cursors = prev.cursors;
    fresh.window_to_session = prev.window_to_session;
    fresh.last_quota_snapshot = prev.last_quota_snapshot;
    if !prev.active_date.is_empty() {
        fresh.active_date = prev.active_date;
    }
    let _ = save_plugin_state(&fresh, data_dir);
    fresh
}

const POLL_MARKER_FILE: &str = ".last-poll-ts";
const POLL_MARKER_DIR: &str = ".poll-ts";

fn sanitize_poll_key(key: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in key.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    let prefix: String = key
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    let trimmed = prefix.trim_matches('_');
    if trimmed.is_empty() {
        format!("k_{hash:016x}")
    } else {
        format!("{trimmed}_{hash:016x}")
    }
}

/// Records that a background or hook token measurement scan just ran without rewriting `state.json`.
pub fn touch_poll_marker(data_dir: &Path) {
    if !data_dir.exists() {
        let _ = fs::create_dir_all(data_dir);
    }
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let _ = fs::write(data_dir.join(POLL_MARKER_FILE), now_ms.to_string());
}

/// Records a per-session poll timestamp so one CLI window never throttles another.
pub fn touch_poll_marker_for(data_dir: &Path, key: &str) {
    let dir = data_dir.join(POLL_MARKER_DIR);
    if !dir.exists() {
        let _ = fs::create_dir_all(&dir);
    }
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let _ = fs::write(dir.join(sanitize_poll_key(key)), now_ms.to_string());
}

/// Returns how long ago the most recent token poll or state write occurred.
pub fn last_poll_elapsed(data_dir: &Path) -> Option<Duration> {
    let marker_mod = fs::metadata(data_dir.join(POLL_MARKER_FILE))
        .ok()
        .and_then(|m| m.modified().ok());
    let state_mod = fs::metadata(data_dir.join("state.json"))
        .ok()
        .and_then(|m| m.modified().ok());
    let latest = match (marker_mod, state_mod) {
        (Some(a), Some(b)) => Some(if a >= b { a } else { b }),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }?;
    latest.elapsed().ok()
}

/// Returns how long ago the most recent poll occurred for a specific session key.
pub fn last_poll_elapsed_for(data_dir: &Path, key: &str) -> Option<Duration> {
    let path = data_dir.join(POLL_MARKER_DIR).join(sanitize_poll_key(key));
    let modified = fs::metadata(path).ok().and_then(|m| m.modified().ok())?;
    modified.elapsed().ok()
}

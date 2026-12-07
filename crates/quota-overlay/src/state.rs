use quota_core::data::{default_items, DEFAULT_SELECTED_ITEM_ID};
use quota_core::models::{
    AudioTimbre, CatalogItem, DailySummaryPayload, OverlayConfigSlice, OverlayEvent, PluginConfig,
    QuotaScope, RainScope, RelativeAnchor, SessionBucket, TrackedAppId,
};
use quota_core::storage::{
    get_active_catalog_item, load_custom_items, load_plugin_config, load_plugin_state,
    reset_session_state, reset_single_session_state, save_plugin_config,
};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const PINNED_DESKTOP_ADDR: &str = "__pinned_desktop__";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RainTarget {
    /// Rain inside the specified visible CLI window from its icon widget.
    Window(String),
    /// Rain straight onto the currently focused monitor from its top edge.
    FocusedMonitor,
    /// Source CLI window is not visible and `rain_scope == CliWindow` -> skip rain & audio.
    Skip,
}

#[derive(Debug, Clone, PartialEq)]
pub enum OverlayAction {
    None,
    Quit,
    ConfigUpdated,
    SyncAndRedraw {
        address: Option<String>,
    },
    TurnDelta {
        address: Option<String>,
        app_id: Option<TrackedAppId>,
        spawn_count: u32,
        fill_ratio: f64,
    },
    TestRain {
        address: Option<String>,
        spawn_count: u32,
    },
    ShowDailySummary(Box<DailySummaryPayload>),
}

pub fn file_mtime_nanos(path: &Path) -> u128 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

pub fn clamp_anchor(rel_x: f64, rel_y: f64) -> RelativeAnchor {
    let rx = (rel_x.clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
    let ry = (rel_y.clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
    RelativeAnchor { rel_x: rx, rel_y: ry }
}

pub fn has_spent_tokens(bucket: Option<&SessionBucket>) -> bool {
    let Some(b) = bucket else {
        return false;
    };
    b.total_spent_usd > 0.0 || b.accumulated_usd > 0.0 || b.session_count > 0
}

pub struct OverlayDaemonState {
    pub data_dir: PathBuf,
    pub plugin_root: PathBuf,
    pub config: PluginConfig,
    pub item: CatalogItem,
    pub custom_items: Vec<CatalogItem>,
    pub sessions: BTreeMap<String, SessionBucket>,
    pub cli_pools: BTreeMap<String, SessionBucket>,
    pub window_to_session: BTreeMap<String, String>,
    pub global_state: SessionBucket,
    pub reduced_fx: bool,
    pub last_cfg_mtime: u128,
    pub last_custom_mtime: u128,
}

impl OverlayDaemonState {
    pub fn new(data_dir: PathBuf, plugin_root: PathBuf) -> Self {
        let config = PluginConfig::default();
        let item = default_items()
            .into_iter()
            .find(|i| i.id == DEFAULT_SELECTED_ITEM_ID)
            .unwrap_or_default();
        let last_cfg_mtime = file_mtime_nanos(&data_dir.join("config.json"));
        let last_custom_mtime = file_mtime_nanos(&data_dir.join("custom-items.json"));
        Self {
            data_dir,
            plugin_root,
            config,
            item,
            custom_items: Vec::new(),
            sessions: BTreeMap::new(),
            cli_pools: BTreeMap::new(),
            window_to_session: BTreeMap::new(),
            global_state: SessionBucket::default(),
            reduced_fx: false,
            last_cfg_mtime,
            last_custom_mtime,
        }
    }

    pub fn hydrate_in_process(&mut self) {
        let cfg = load_plugin_config(&self.data_dir);
        let custom = load_custom_items(&self.data_dir);
        let active_item = get_active_catalog_item(&cfg, &self.data_dir);
        let state = load_plugin_state(&self.data_dir);

        self.reduced_fx = cfg.reduced_fx;
        self.config = cfg;
        self.custom_items = custom;
        self.item = active_item;
        self.sessions = state.sessions;
        self.cli_pools = state.cli_pools;
        self.window_to_session = state.window_to_session;
        self.global_state = SessionBucket {
            session_key: "global".to_string(),
            accumulated_usd: state.accumulated_usd,
            session_count: state.session_count,
            total_spent_usd: state.total_spent_usd,
            ..Default::default()
        };
        self.refresh_disk_mtimes();
    }

    pub fn refresh_disk_mtimes(&mut self) {
        self.last_cfg_mtime = file_mtime_nanos(&self.data_dir.join("config.json"));
        self.last_custom_mtime = file_mtime_nanos(&self.data_dir.join("custom-items.json"));
    }

    pub fn is_window_hidden(&self, address: &str) -> bool {
        if self.config.hidden_icons.is_empty() {
            return false;
        }
        if self.config.hidden_icons.contains_key(address) {
            return true;
        }
        if let Some(skey) = self.window_to_session.get(address) {
            if self.config.hidden_icons.contains_key(skey) {
                return true;
            }
        }
        false
    }

    pub fn should_show_window(&self, address: &str, app_id: Option<TrackedAppId>) -> bool {
        if self.is_window_hidden(address) {
            return false;
        }
        if self.config.always_show_icon {
            return true;
        }
        has_spent_tokens(self.get_session_for_window(address, app_id))
    }

    pub fn get_session_for_window(
        &self,
        address: &str,
        app_id: Option<TrackedAppId>,
    ) -> Option<&SessionBucket> {
        if address == PINNED_DESKTOP_ADDR {
            return Some(&self.global_state);
        }
        if self.config.quota_scope == QuotaScope::PerCli {
            if let Some(aid) = app_id {
                return self.cli_pools.get(aid.as_str());
            }
        }
        let skey = self.window_to_session.get(address)?;
        let bucket = self.sessions.get(skey)?;
        if let Some(aid) = app_id {
            if bucket.app_id != TrackedAppId::Unknown && bucket.app_id != aid {
                return None;
            }
        }
        Some(bucket)
    }

    pub fn resolve_turn_delta_rain_target(
        &self,
        address: Option<&str>,
        app_id: Option<TrackedAppId>,
        visible_widgets: &[(String, Option<TrackedAppId>)],
    ) -> RainTarget {
        if let Some(addr) = address.filter(|a| !a.is_empty()) {
            if !self.is_window_hidden(addr) {
                if let Some((_, w_app)) = visible_widgets.iter().find(|(w_addr, _)| w_addr == addr)
                {
                    let app_matches = match (app_id, *w_app) {
                        (Some(a), Some(b)) => a == b,
                        _ => true,
                    };
                    if app_matches {
                        return RainTarget::Window(addr.to_string());
                    }
                }
            }
        }

        if self.config.quota_scope == QuotaScope::PerCli {
            if let Some(aid) = app_id {
                if let Some((w_addr, _)) = visible_widgets
                    .iter()
                    .find(|(w_addr, w_app)| *w_app == Some(aid) && !self.is_window_hidden(w_addr))
                {
                    return RainTarget::Window(w_addr.clone());
                }
            }
        }

        match self.config.rain_scope {
            RainScope::Everywhere => RainTarget::FocusedMonitor,
            RainScope::CliWindow => RainTarget::Skip,
        }
    }

    pub fn resolve_test_rain_target(
        &self,
        address: Option<&str>,
        visible_widgets: &[(String, Option<TrackedAppId>)],
    ) -> RainTarget {
        if let Some(addr) = address.filter(|a| !a.is_empty()) {
            if !self.is_window_hidden(addr)
                && visible_widgets.iter().any(|(w_addr, _)| w_addr == addr)
            {
                return RainTarget::Window(addr.to_string());
            }
        }
        if self.config.rain_scope == RainScope::Everywhere {
            return RainTarget::FocusedMonitor;
        }
        if let Some((w_addr, _)) = visible_widgets
            .iter()
            .find(|(w_addr, _)| !self.is_window_hidden(w_addr))
        {
            return RainTarget::Window(w_addr.clone());
        }
        RainTarget::FocusedMonitor
    }

    pub fn offset_key_for(&self, address: &str) -> String {
        self.window_to_session
            .get(address)
            .cloned()
            .unwrap_or_else(|| address.to_string())
    }

    pub fn anchor_for_window(&self, address: &str) -> RelativeAnchor {
        let key = self.offset_key_for(address);
        let raw = self
            .config
            .window_icon_offsets
            .get(&key)
            .or_else(|| self.config.window_icon_offsets.get(address))
            .copied()
            .unwrap_or(self.config.default_icon_anchor);
        clamp_anchor(raw.rel_x, raw.rel_y)
    }

    /// Returns `(art_size_px, win_size_px, opacity)`.
    pub fn icon_metrics(&self) -> (i32, i32, f64) {
        let art = self.config.components.icon_size_px.clamp(44, 112) as i32;
        let win = art + 16;
        let opacity = (self.config.components.icon_opacity.clamp(35, 100) as f64) / 100.0;
        (art, win, opacity)
    }

    /// Returns `(fill_ratio, count)` for the given window address and optional CLI `app_id`.
    pub fn fill_and_count_for(&self, address: &str, app_id: Option<TrackedAppId>) -> (f64, u64) {
        let safe_price = if self.item.price_usd.is_finite() && self.item.price_usd >= 0.001 {
            self.item.price_usd
        } else {
            0.01
        };
        let bucket = self.get_session_for_window(address, app_id);
        let total_spent = bucket.map(|b| b.total_spent_usd).unwrap_or(0.0);
        let (count, acc_usd) = if total_spent > 0.0 {
            let c = ((total_spent + safe_price * 1e-9) / safe_price)
                .floor()
                .max(0.0) as u64;
            let acc = (total_spent - (c as f64) * safe_price).max(0.0);
            (c, acc)
        } else {
            let acc = bucket.map(|b| b.accumulated_usd).unwrap_or(0.0);
            let c = bucket.map(|b| b.session_count).unwrap_or(0);
            (c, acc)
        };
        let fill_ratio = (acc_usd / safe_price).clamp(0.0, 0.9999);
        (fill_ratio, count)
    }

    fn apply_config_slice(&mut self, slice: &OverlayConfigSlice) {
        if let Some(id) = &slice.selected_item_id {
            self.config.selected_item_id = id.clone();
        }
        self.config.currency = slice.currency;
        self.config.vnd_rate = slice.vnd_rate;
        self.config.theme = slice.theme;
        self.config.language = slice.language;
        self.config.ui_scale = slice.ui_scale;
        self.config.reduced_fx = slice.reduced_fx;
        self.reduced_fx = slice.reduced_fx;
        self.config.audio = slice.audio.clone();
        self.config.always_show_icon = slice.always_show_icon;
        self.config.offline_manual_pricing = slice.offline_manual_pricing;
        self.config.auto_pricing_sync = slice.auto_pricing_sync;
        self.config.pricing_sync_interval_minutes = slice.pricing_sync_interval_minutes;
        self.config.show_count_badge = slice.show_count_badge;
        self.config.fall_distance_px = slice.fall_distance_px;
        self.config.default_icon_anchor = slice.default_icon_anchor;
        self.config.window_icon_offsets = slice.window_icon_offsets.clone();
        self.config.hidden_icons = slice.hidden_icons.clone();
        self.config.components = slice.components.clone();
        self.config.quota_scope = slice.quota_scope;
        self.config.rain_scope = slice.rain_scope;
        self.config.daily_reset_overlay_at_midnight = slice.daily_reset_overlay_at_midnight;
    }

    pub fn apply_ipc_event(&mut self, ev: &OverlayEvent) -> OverlayAction {
        match ev {
            OverlayEvent::Ping => OverlayAction::None,
            OverlayEvent::Quit => OverlayAction::Quit,
            OverlayEvent::DailySummary { summary } => {
                OverlayAction::ShowDailySummary(Box::new(summary.clone()))
            }
            OverlayEvent::ConfigUpdated {
                config,
                item,
                custom_items,
                state,
            } => {
                if let Ok(full_cfg) = serde_json::from_value::<PluginConfig>(config.clone()) {
                    self.config = full_cfg;
                    self.reduced_fx = self.config.reduced_fx;
                } else if let Ok(slice) =
                    serde_json::from_value::<OverlayConfigSlice>(config.clone())
                {
                    self.apply_config_slice(&slice);
                }
                if let Some(customs) = custom_items {
                    self.custom_items = customs.clone();
                }
                if !item.id.is_empty() {
                    self.item = item.clone();
                } else {
                    self.item = self.resolve_active_item_in_memory();
                }
                if let Some(st) = state {
                    self.sessions = st.sessions.clone();
                    self.cli_pools = st.cli_pools.clone();
                    self.window_to_session = st.window_to_session.clone();
                    self.global_state.accumulated_usd = st.accumulated_usd;
                    self.global_state.session_count = st.session_count;
                    self.global_state.total_spent_usd = st.total_spent_usd;
                }
                self.refresh_disk_mtimes();
                OverlayAction::ConfigUpdated
            }
            OverlayEvent::SessionBound {
                session_key,
                window_address,
                session,
                item,
                ..
            } => {
                if !item.id.is_empty() {
                    self.item = item.clone();
                }
                if !window_address.is_empty() && !session_key.is_empty() {
                    self.window_to_session
                        .insert(window_address.clone(), session_key.clone());
                    self.sessions.insert(session_key.clone(), session.clone());
                }
                OverlayAction::SyncAndRedraw {
                    address: if window_address.is_empty() {
                        None
                    } else {
                        Some(window_address.clone())
                    },
                }
            }
            OverlayEvent::TurnDelta {
                session_key,
                app_id,
                window_address,
                model,
                spawn_count,
                accumulated_usd,
                session_count,
                total_spent_usd,
                fill_ratio,
                session_bucket,
                cli_pool_bucket,
                item,
                config,
                ..
            } => {
                self.apply_config_slice(config);
                if !item.id.is_empty() {
                    self.item = item.clone();
                }
                let skey = session_key
                    .clone()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "global".to_string());
                if let Some(addr) = window_address.as_ref().filter(|a| !a.is_empty()) {
                    self.window_to_session.insert(addr.clone(), skey.clone());
                }

                if let Some(sb) = session_bucket {
                    self.sessions.insert(skey.clone(), sb.clone());
                } else if self.config.quota_scope == QuotaScope::PerSession {
                    let entry = self
                        .sessions
                        .entry(skey.clone())
                        .or_insert_with(|| SessionBucket {
                            session_key: skey,
                            app_id: app_id.unwrap_or(TrackedAppId::Unknown),
                            window_address: window_address.clone(),
                            ..Default::default()
                        });
                    entry.accumulated_usd = *accumulated_usd;
                    entry.session_count = *session_count;
                    entry.total_spent_usd = *total_spent_usd;
                    entry.last_model = model.clone();
                }

                if let Some(pb) = cli_pool_bucket {
                    let pool_key = app_id
                        .map(|a| a.as_str().to_string())
                        .unwrap_or_else(|| pb.app_id.as_str().to_string());
                    self.cli_pools.insert(pool_key, pb.clone());
                } else if self.config.quota_scope == QuotaScope::PerCli {
                    if let Some(aid) = app_id {
                        let pool_key = aid.as_str().to_string();
                        let pool = self.cli_pools.entry(pool_key.clone()).or_insert_with(|| {
                            SessionBucket {
                                session_key: format!("cli:{pool_key}"),
                                app_id: *aid,
                                label: pool_key,
                                window_address: window_address.clone(),
                                ..Default::default()
                            }
                        });
                        pool.accumulated_usd = *accumulated_usd;
                        pool.session_count = *session_count;
                        pool.total_spent_usd = *total_spent_usd;
                        pool.last_model = model.clone();
                    }
                }

                OverlayAction::TurnDelta {
                    address: window_address.clone().filter(|a| !a.is_empty()),
                    app_id: *app_id,
                    spawn_count: (*spawn_count).min(u32::MAX as u64) as u32,
                    fill_ratio: *fill_ratio,
                }
            }
            OverlayEvent::StateReset {
                session_key,
                window_address,
                item,
                state,
            } => {
                if !item.id.is_empty() {
                    self.item = item.clone();
                }
                if let Some(skey) = session_key.as_ref().filter(|s| !s.is_empty()) {
                    if let Some(bucket) = self.sessions.get_mut(skey) {
                        bucket.accumulated_usd = 0.0;
                        bucket.session_count = 0;
                        bucket.total_spent_usd = 0.0;
                    }
                    let pool_key = skey.strip_prefix("cli:").unwrap_or(skey);
                    if let Some(pool) = self.cli_pools.get_mut(pool_key) {
                        pool.accumulated_usd = 0.0;
                        pool.session_count = 0;
                        pool.total_spent_usd = 0.0;
                    }
                    if !state.cli_pools.is_empty() {
                        self.cli_pools = state.cli_pools.clone();
                    }
                } else {
                    for bucket in self.sessions.values_mut() {
                        bucket.accumulated_usd = 0.0;
                        bucket.session_count = 0;
                        bucket.total_spent_usd = 0.0;
                    }
                    self.cli_pools = state.cli_pools.clone();
                    self.global_state.accumulated_usd = state.accumulated_usd;
                    self.global_state.session_count = state.session_count;
                    self.global_state.total_spent_usd = state.total_spent_usd;
                }
                OverlayAction::SyncAndRedraw {
                    address: window_address.clone().filter(|a| !a.is_empty()),
                }
            }
            OverlayEvent::TestRain {
                spawn_count,
                window_address,
                item,
                config,
                ..
            } => {
                self.apply_config_slice(config);
                if !item.id.is_empty() {
                    self.item = item.clone();
                }
                OverlayAction::TestRain {
                    address: window_address.clone().filter(|a| !a.is_empty()),
                    spawn_count: (*spawn_count).clamp(1, u32::MAX as u64) as u32,
                }
            }
        }
    }

    fn resolve_active_item_in_memory(&self) -> CatalogItem {
        let mut all = default_items();
        all.extend(self.custom_items.iter().cloned());
        all.into_iter()
            .find(|i| i.id == self.config.selected_item_id)
            .or_else(|| {
                default_items()
                    .into_iter()
                    .find(|i| i.id == DEFAULT_SELECTED_ITEM_ID)
            })
            .unwrap_or_default()
    }

    fn persist_config(&mut self) {
        let _ = save_plugin_config(&self.config, &self.data_dir);
        self.refresh_disk_mtimes();
    }

    pub fn hide_window_icon(&mut self, key: &str, label: &str) {
        self.config
            .hidden_icons
            .insert(key.to_string(), label.to_string());
        let mut disk_cfg = load_plugin_config(&self.data_dir);
        disk_cfg
            .hidden_icons
            .insert(key.to_string(), label.to_string());
        let _ = save_plugin_config(&disk_cfg, &self.data_dir);
        self.refresh_disk_mtimes();
    }

    pub fn save_window_offset(&mut self, key: &str, anchor: RelativeAnchor) {
        let clamped = clamp_anchor(anchor.rel_x, anchor.rel_y);
        self.config
            .window_icon_offsets
            .insert(key.to_string(), clamped);
        let mut disk_cfg = load_plugin_config(&self.data_dir);
        disk_cfg
            .window_icon_offsets
            .insert(key.to_string(), clamped);
        let _ = save_plugin_config(&disk_cfg, &self.data_dir);
        self.refresh_disk_mtimes();
    }

    pub fn save_default_anchor(&mut self, anchor: RelativeAnchor) {
        let clamped = clamp_anchor(anchor.rel_x, anchor.rel_y);
        self.config.default_icon_anchor = clamped;
        self.config.window_icon_offsets.clear();
        let mut disk_cfg = load_plugin_config(&self.data_dir);
        disk_cfg.default_icon_anchor = clamped;
        disk_cfg.window_icon_offsets.clear();
        let _ = save_plugin_config(&disk_cfg, &self.data_dir);
        self.refresh_disk_mtimes();
    }

    pub fn set_muted(&mut self, muted: bool) {
        self.config.audio.muted = muted;
        self.persist_config();
    }

    pub fn set_volume(&mut self, volume: u32) {
        let v = volume.min(100);
        self.config.audio.master_volume = v;
        if v > 0 {
            self.config.audio.muted = false;
        }
        self.persist_config();
    }

    pub fn set_sound_bundle(&mut self, bundle_id: &str) {
        self.config.audio.active_bundle_id = Some(bundle_id.to_string());
        if let Some(timbre) = AudioTimbre::from_id(bundle_id) {
            self.config.audio.timbre = timbre;
        }
        self.persist_config();
    }

    pub fn set_fall_distance(&mut self, fall_px: u32) {
        self.config.fall_distance_px = fall_px;
        self.persist_config();
    }

    pub fn set_rain_scope(&mut self, scope: RainScope) {
        self.config.rain_scope = scope;
        self.persist_config();
    }

    pub fn set_selected_item(&mut self, item_id: &str) {
        self.config.selected_item_id = item_id.to_string();
        self.item = self.resolve_active_item_in_memory();
        self.persist_config();
    }

    pub fn reset_window_session(&mut self, address: &str, app_id: Option<TrackedAppId>) {
        if address == PINNED_DESKTOP_ADDR {
            let fresh = reset_session_state(&self.data_dir);
            self.sessions = fresh.sessions;
            self.cli_pools = fresh.cli_pools;
            self.global_state.accumulated_usd = 0.0;
            self.global_state.session_count = 0;
            self.global_state.total_spent_usd = 0.0;
            return;
        }
        if self.config.quota_scope == QuotaScope::PerCli {
            if let Some(aid) = app_id {
                let cli_key = format!("cli:{}", aid.as_str());
                let fresh = reset_single_session_state(&cli_key, &self.data_dir);
                self.sessions = fresh.sessions;
                self.cli_pools = fresh.cli_pools;
                self.global_state.accumulated_usd = fresh.accumulated_usd;
                self.global_state.session_count = fresh.session_count;
                self.global_state.total_spent_usd = fresh.total_spent_usd;
                return;
            }
        }
        if let Some(skey) = self.window_to_session.get(address).cloned() {
            let app_matches = match (app_id, self.sessions.get(&skey).map(|b| b.app_id)) {
                (Some(a), Some(b)) if b != TrackedAppId::Unknown => a == b,
                _ => true,
            };
            if app_matches {
                let fresh = reset_single_session_state(&skey, &self.data_dir);
                self.sessions = fresh.sessions;
                self.cli_pools = fresh.cli_pools;
                self.global_state.accumulated_usd = fresh.accumulated_usd;
                self.global_state.session_count = fresh.session_count;
                self.global_state.total_spent_usd = fresh.total_spent_usd;
            }
        }
    }

    /// Returns `true` if `config.json` or `custom-items.json` changed on disk and was reloaded.
    pub fn poll_disk_config(&mut self) -> bool {
        let cfg_mt = file_mtime_nanos(&self.data_dir.join("config.json"));
        let custom_mt = file_mtime_nanos(&self.data_dir.join("custom-items.json"));
        if cfg_mt == self.last_cfg_mtime && custom_mt == self.last_custom_mtime {
            return false;
        }
        self.last_cfg_mtime = cfg_mt;
        self.last_custom_mtime = custom_mt;

        let prev_scope = self.config.quota_scope;
        let cfg = load_plugin_config(&self.data_dir);
        let custom = load_custom_items(&self.data_dir);
        if cfg.quota_scope != prev_scope {
            let st = load_plugin_state(&self.data_dir);
            self.sessions = st.sessions;
            self.cli_pools = st.cli_pools;
            self.window_to_session = st.window_to_session;
            self.global_state.accumulated_usd = st.accumulated_usd;
            self.global_state.session_count = st.session_count;
            self.global_state.total_spent_usd = st.total_spent_usd;
        }
        self.reduced_fx = cfg.reduced_fx;
        self.config = cfg;
        self.custom_items = custom;
        self.item = self.resolve_active_item_in_memory();
        true
    }

    pub fn resolve_sibling_binary(name: &str) -> Option<PathBuf> {
        let exe_name = if cfg!(target_os = "windows") && !name.ends_with(".exe") {
            format!("{name}.exe")
        } else {
            name.to_string()
        };
        if let Ok(cur_exe) = std::env::current_exe() {
            if let Some(dir) = cur_exe.parent() {
                let candidate = dir.join(&exe_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_data_dir(tag: &str) -> PathBuf {
        let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "quota_overlay_state_test_{tag}_{}_{}",
            std::process::id(),
            id
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn zero_token_gate_and_always_show_and_hidden_icons() {
        let dir = temp_data_dir("gate");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());
        let addr = "0xabc123";

        // 0 tokens & always_show_icon=false -> hidden by zero-token gate
        assert!(!st.should_show_window(addr, None));

        // always_show_icon=true overrides zero-token gate
        st.config.always_show_icon = true;
        assert!(st.should_show_window(addr, None));

        // hiddenIcons hides even when always_show_icon=true
        st.hide_window_icon(addr, "Test Window");
        assert!(st.is_window_hidden(addr));
        assert!(!st.should_show_window(addr, None));

        // Session with spent tokens shows when not hidden
        st.config.always_show_icon = false;
        st.config.hidden_icons.clear();
        st.window_to_session
            .insert(addr.to_string(), "sess-1".to_string());
        st.sessions.insert(
            "sess-1".to_string(),
            SessionBucket {
                session_key: "sess-1".to_string(),
                total_spent_usd: 1.1,
                accumulated_usd: 1.1,
                session_count: 0,
                ..Default::default()
            },
        );
        assert!(st.should_show_window(addr, None));

        // Hiding by session key also hides the window address
        st.hide_window_icon("sess-1", "Session 1");
        assert!(st.is_window_hidden(addr));
        assert!(!st.should_show_window(addr, None));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn fill_and_count_math_recomputes_from_total_spent_usd() {
        let dir = temp_data_dir("fill");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());
        st.item.price_usd = 2.2;
        st.window_to_session
            .insert("0x1".to_string(), "s1".to_string());
        st.sessions.insert(
            "s1".to_string(),
            SessionBucket {
                session_key: "s1".to_string(),
                total_spent_usd: 5.5, // 2 bowls ($4.40) + $1.10 remainder (50%)
                accumulated_usd: 0.0,
                session_count: 0,
                ..Default::default()
            },
        );
        let (fill, count) = st.fill_and_count_for("0x1", None);
        assert_eq!(count, 2);
        assert!((fill - 0.5).abs() < 1e-4);

        // Fallback when total_spent_usd == 0
        st.sessions.get_mut("s1").unwrap().total_spent_usd = 0.0;
        st.sessions.get_mut("s1").unwrap().accumulated_usd = 1.1;
        st.sessions.get_mut("s1").unwrap().session_count = 3;
        let (fill2, count2) = st.fill_and_count_for("0x1", None);
        assert_eq!(count2, 3);
        assert!((fill2 - 0.5).abs() < 1e-4);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn per_cli_vs_per_session_bucket_resolution_across_two_windows() {
        let dir = temp_data_dir("scope");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());
        st.item.price_usd = 2.2;

        // Window A spent $4.40 in session A; Window B has a different session B with $0.55.
        st.window_to_session
            .insert("0xwinA".to_string(), "sessA".to_string());
        st.window_to_session
            .insert("0xwinB".to_string(), "sessB".to_string());
        st.sessions.insert(
            "sessA".to_string(),
            SessionBucket {
                session_key: "sessA".to_string(),
                app_id: TrackedAppId::ClaudeCodeCli,
                total_spent_usd: 4.4,
                accumulated_usd: 0.0,
                session_count: 2,
                ..Default::default()
            },
        );
        st.sessions.insert(
            "sessB".to_string(),
            SessionBucket {
                session_key: "sessB".to_string(),
                app_id: TrackedAppId::ClaudeCodeCli,
                total_spent_usd: 0.55,
                accumulated_usd: 0.55,
                session_count: 0,
                ..Default::default()
            },
        );

        // Unified CLI pool has $5.50 (2 bowls + 50% fill)
        let ev = OverlayEvent::TurnDelta {
            timestamp: "2026-12-06T00:00:00Z".to_string(),
            session_key: Some("sessA".to_string()),
            app_id: Some(TrackedAppId::ClaudeCodeCli),
            window_address: Some("0xwinA".to_string()),
            delta_cost_usd: 1.1,
            delta_tokens: 500,
            model: "claude-sonnet-4".to_string(),
            provenance_label: "Snapshot".to_string(),
            spawn_count: 0,
            accumulated_usd: 1.1,
            session_count: 2,
            total_spent_usd: 5.5,
            fill_ratio: 0.5,
            session_bucket: None,
            cli_pool_bucket: None,
            item: st.item.clone(),
            quota: None,
            config: OverlayConfigSlice {
                quota_scope: QuotaScope::PerCli,
                ..Default::default()
            },
        };
        let act = st.apply_ipc_event(&ev);
        assert_eq!(
            act,
            OverlayAction::TurnDelta {
                address: Some("0xwinA".to_string()),
                app_id: Some(TrackedAppId::ClaudeCodeCli),
                spawn_count: 0,
                fill_ratio: 0.5,
            }
        );

        // In PerCli mode, BOTH windows (even an unbound 3rd window of the same CLI!) see the exact same pool
        let (fill_a, cnt_a) = st.fill_and_count_for("0xwinA", Some(TrackedAppId::ClaudeCodeCli));
        let (fill_b, cnt_b) = st.fill_and_count_for("0xwinB", Some(TrackedAppId::ClaudeCodeCli));
        let (fill_c, cnt_c) = st.fill_and_count_for("0xwinC", Some(TrackedAppId::ClaudeCodeCli));
        assert_eq!((cnt_a, cnt_b, cnt_c), (2, 2, 2));
        assert!((fill_a - 0.5).abs() < 1e-4);
        assert!((fill_b - 0.5).abs() < 1e-4);
        assert!((fill_c - 0.5).abs() < 1e-4);
        assert!(st.should_show_window("0xwinC", Some(TrackedAppId::ClaudeCodeCli)));

        // Switch to PerSession mode -> each window sees its own session bucket
        st.config.quota_scope = QuotaScope::PerSession;
        let (fill_b_sess, cnt_b_sess) =
            st.fill_and_count_for("0xwinB", Some(TrackedAppId::ClaudeCodeCli));
        assert_eq!(cnt_b_sess, 0);
        assert!((fill_b_sess - 0.25).abs() < 1e-4);
        assert!(!st.should_show_window("0xwinC", Some(TrackedAppId::ClaudeCodeCli)));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_summary_event_dispatches_show_daily_summary() {
        let dir = temp_data_dir("daily");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());
        let summary = DailySummaryPayload {
            date: "2026-12-06".to_string(),
            is_catchup: false,
            total_spent_usd: 7.524,
            total_tokens: 1_250_000,
            turn_count: 42,
            exact_units: 3.42,
            whole_count: 3,
            item: st.item.clone(),
            top_apps: vec![("claude-code-cli".to_string(), 6.0, 900_000)],
            top_models: vec![("claude-sonnet-4".to_string(), 6.0, 900_000)],
        };
        let ev = OverlayEvent::DailySummary {
            summary: summary.clone(),
        };
        assert_eq!(
            st.apply_ipc_event(&ev),
            OverlayAction::ShowDailySummary(Box::new(summary))
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ipc_event_dispatch_and_icon_metrics_and_anchor_clamping() {
        let dir = temp_data_dir("ipc");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());

        assert_eq!(st.apply_ipc_event(&OverlayEvent::Ping), OverlayAction::None);
        assert_eq!(st.apply_ipc_event(&OverlayEvent::Quit), OverlayAction::Quit);

        // Metrics clamping
        st.config.components.icon_size_px = 10;
        st.config.components.icon_opacity = 5;
        assert_eq!(st.icon_metrics(), (44, 60, 0.35));

        st.config.components.icon_size_px = 500;
        st.config.components.icon_opacity = 200;
        assert_eq!(st.icon_metrics(), (112, 128, 1.0));

        // Anchor clamping & persistence
        st.save_window_offset(
            "0x99",
            RelativeAnchor {
                rel_x: 1.75,
                rel_y: -0.25,
            },
        );
        let a = st.anchor_for_window("0x99");
        assert_eq!(a.rel_x, 1.0);
        assert_eq!(a.rel_y, 0.0);

        // TurnDelta event dispatch
        let ev = OverlayEvent::TurnDelta {
            timestamp: "2026-01-01T00:00:00Z".to_string(),
            session_key: Some("s-turn".to_string()),
            app_id: Some(TrackedAppId::ClaudeCodeCli),
            window_address: Some("0xfeed".to_string()),
            delta_cost_usd: 2.5,
            delta_tokens: 1000,
            model: "claude-sonnet-4".to_string(),
            provenance_label: "Snapshot".to_string(),
            spawn_count: 1,
            accumulated_usd: 0.3,
            session_count: 1,
            total_spent_usd: 2.5,
            fill_ratio: 0.136,
            session_bucket: None,
            cli_pool_bucket: None,
            item: st.item.clone(),
            quota: None,
            config: OverlayConfigSlice::default(),
        };
        let act = st.apply_ipc_event(&ev);
        assert_eq!(
            act,
            OverlayAction::TurnDelta {
                address: Some("0xfeed".to_string()),
                app_id: Some(TrackedAppId::ClaudeCodeCli),
                spawn_count: 1,
                fill_ratio: 0.136,
            }
        );
        assert!(st.should_show_window("0xfeed", Some(TrackedAppId::ClaudeCodeCli)));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cross_cli_bleed_guard_and_rain_target_routing_and_snapshot_isolation() {
        let dir = temp_data_dir("isolation");
        let mut st = OverlayDaemonState::new(dir.clone(), dir.clone());
        assert_eq!(st.config.quota_scope, QuotaScope::PerSession);
        assert_eq!(st.config.rain_scope, RainScope::CliWindow);

        // Window 0xterm1 previously ran agy:1 ($4.40)
        st.window_to_session
            .insert("0xterm1".to_string(), "agy:1".to_string());
        st.sessions.insert(
            "agy:1".to_string(),
            SessionBucket {
                session_key: "agy:1".to_string(),
                app_id: TrackedAppId::AntigravityCli,
                total_spent_usd: 4.4,
                session_count: 2,
                ..Default::default()
            },
        );
        // Same terminal now runs Claude Code CLI (0 spent) -> must NOT inherit agy:1 in PerSession or PerCli!
        assert!(st
            .get_session_for_window("0xterm1", Some(TrackedAppId::ClaudeCodeCli))
            .is_none());
        st.config.quota_scope = QuotaScope::PerCli;
        assert!(st
            .get_session_for_window("0xterm1", Some(TrackedAppId::ClaudeCodeCli))
            .is_none());

        // TurnDelta with explicit session_bucket & cli_pool_bucket keeps both maps isolated
        let ev = OverlayEvent::TurnDelta {
            timestamp: "2026-12-07T00:00:00Z".to_string(),
            session_key: Some("agy:2".to_string()),
            app_id: Some(TrackedAppId::AntigravityCli),
            window_address: Some("0xterm2".to_string()),
            delta_cost_usd: 1.1,
            delta_tokens: 100,
            model: "gemini-4-neon".to_string(),
            provenance_label: "Snapshot".to_string(),
            spawn_count: 1,
            accumulated_usd: 1.1,
            session_count: 2,
            total_spent_usd: 5.5,
            fill_ratio: 0.5,
            session_bucket: Some(SessionBucket {
                session_key: "agy:2".to_string(),
                app_id: TrackedAppId::AntigravityCli,
                total_spent_usd: 1.1,
                accumulated_usd: 1.1,
                session_count: 0,
                ..Default::default()
            }),
            cli_pool_bucket: Some(SessionBucket {
                session_key: "cli:antigravity-cli".to_string(),
                app_id: TrackedAppId::AntigravityCli,
                total_spent_usd: 5.5,
                accumulated_usd: 1.1,
                session_count: 2,
                ..Default::default()
            }),
            item: st.item.clone(),
            quota: None,
            config: OverlayConfigSlice {
                quota_scope: QuotaScope::PerCli,
                rain_scope: RainScope::CliWindow,
                ..Default::default()
            },
        };
        let _ = st.apply_ipc_event(&ev);
        assert!((st.sessions["agy:2"].total_spent_usd - 1.1).abs() < 1e-6);
        assert!((st.cli_pools["antigravity-cli"].total_spent_usd - 5.5).abs() < 1e-6);

        // RainTarget routing:
        // Only 0xterm1 (AntigravityCli) is visible; ClaudeCodeCli on another workspace triggers drop
        st.config.quota_scope = QuotaScope::PerSession;
        st.config.rain_scope = RainScope::CliWindow;
        let visible = vec![("0xterm1".to_string(), Some(TrackedAppId::AntigravityCli))];
        assert_eq!(
            st.resolve_turn_delta_rain_target(
                Some("0xclaude_bg"),
                Some(TrackedAppId::ClaudeCodeCli),
                &visible
            ),
            RainTarget::Skip
        );
        // Same CLI, different window (0xterm2) not visible -> Skip in PerSession + CliWindow
        assert_eq!(
            st.resolve_turn_delta_rain_target(
                Some("0xterm2"),
                Some(TrackedAppId::AntigravityCli),
                &visible
            ),
            RainTarget::Skip
        );
        // Source window IS visible -> Window("0xterm1")
        assert_eq!(
            st.resolve_turn_delta_rain_target(
                Some("0xterm1"),
                Some(TrackedAppId::AntigravityCli),
                &visible
            ),
            RainTarget::Window("0xterm1".to_string())
        );
        // Switch rain_scope to Everywhere -> background CLI rains on FocusedMonitor (never steals 0xterm1!)
        st.set_rain_scope(RainScope::Everywhere);
        assert_eq!(
            st.resolve_turn_delta_rain_target(
                Some("0xclaude_bg"),
                Some(TrackedAppId::ClaudeCodeCli),
                &visible
            ),
            RainTarget::FocusedMonitor
        );
        // Visible source window in Everywhere mode still rains from its own icon
        assert_eq!(
            st.resolve_turn_delta_rain_target(
                Some("0xterm1"),
                Some(TrackedAppId::AntigravityCli),
                &visible
            ),
            RainTarget::Window("0xterm1".to_string())
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}

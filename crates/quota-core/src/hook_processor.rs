use crate::accumulator::compute_live_item_metrics;
use crate::adapters::select_adapter;
use crate::daily::{
    ensure_daily_rollover, local_date_today, record_daily_deltas_batch, DailyDeltaRecord,
};
use crate::ipc::{build_overlay_config_slice, send_overlay_event, IpcEndpoint};
use crate::model_mapper::resolve_cli_model_pricing;
use crate::models::{
    AdapterContext, AgyHookPayload, CurrencyCode, HookInjectStep, HookOutputPayload,
    HookSystemMessageInner, HookSystemMessageMetadata, HyprlandWindowInfo, OverlayEvent,
    PendingTurnState, QuotaScope, RecordedTurn, TokenUsageInput, TrackedAppId, UsageQuotaSnapshot,
};
use crate::pricing_math::{
    calculate_cost_receipt, format_compact_tokens, format_money, render_progress_bar,
};
use crate::storage::{
    acquire_state_lock, get_active_catalog_item, get_data_dir, get_or_create_cli_pool,
    get_or_create_session_bucket, last_poll_elapsed_for, load_plugin_config, load_plugin_state,
    save_plugin_state, touch_poll_marker_for, SessionBucketMeta,
};
use crate::usage_quota::format_quota_summary_line;
use crate::window_matcher::resolve_hyprland_window_for_pid;
use chrono::{DateTime, Utc};
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_RECENT_TURNS: usize = 50;

fn round10(val: f64) -> f64 {
    let factor = 1e10_f64;
    let r = (val * factor).round() / factor;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

#[derive(Debug, Clone)]
pub struct InlineCardSummary {
    pub item_name: String,
    pub item_price_usd: f64,
    pub fill_ratio: f64,
    pub accumulated_usd: f64,
    pub session_count: u64,
    pub total_spent_usd: f64,
    pub turn_cost_usd: f64,
    pub turn_uncached_input: u64,
    pub turn_cache_write: u64,
    pub turn_cache_read: u64,
    pub turn_output: u64,
    pub subagent_step_count: u64,
    pub model: String,
    pub provenance_label: String,
    pub spawned_in_turn: u64,
    pub currency: CurrencyCode,
    pub vnd_rate: f64,
    pub quota: Option<UsageQuotaSnapshot>,
}

pub fn render_inline_markdown_card(summary: &InlineCardSummary) -> String {
    let pct = (summary.fill_ratio.clamp(0.0, 0.9999) * 100.0).round() as u32;
    let bar = render_progress_bar(summary.fill_ratio, 10);
    let turn_money = format_money(summary.turn_cost_usd, summary.currency, summary.vnd_rate);
    let total_money = format_money(summary.total_spent_usd, summary.currency, summary.vnd_rate);
    let rem_money = format_money(summary.accumulated_usd, summary.currency, summary.vnd_rate);
    let item_money = format_money(summary.item_price_usd, summary.currency, summary.vnd_rate);
    let spawned_tag = if summary.spawned_in_turn > 0 {
        format!(" · **+{} chốt lượt này**", summary.spawned_in_turn)
    } else {
        String::new()
    };
    let sub_tag = if summary.subagent_step_count > 0 {
        format!(" · +{} bước subagent", summary.subagent_step_count)
    } else {
        String::new()
    };
    let quota_str = format_quota_summary_line(summary.quota.as_ref());
    let quota_suffix = if quota_str.is_empty() {
        String::new()
    } else {
        format!(" · Hạn mức: {}", quota_str)
    };

    let line1 = format!(
        "◆ **XƯỞNG QUOTA** · `{}` ({}) · {} **{}%** · Tổng **+{}** món{}",
        summary.item_name, item_money, bar, pct, summary.session_count, spawned_tag
    );
    let cache_write_part = if summary.turn_cache_write > 0 {
        format!(
            " · CacheW {}",
            format_compact_tokens(summary.turn_cache_write as f64)
        )
    } else {
        String::new()
    };
    let line2 = format!(
        "  Lượt này **+{}** (`In {}{} · Cache {} · Out {}`{}) · `{}` ({})",
        turn_money,
        format_compact_tokens(summary.turn_uncached_input as f64),
        cache_write_part,
        format_compact_tokens(summary.turn_cache_read as f64),
        format_compact_tokens(summary.turn_output as f64),
        sub_tag,
        summary.model,
        summary.provenance_label
    );
    let line3 = format!(
        "  Phiên: **{}** · Phần dư: `{}/{}`{}",
        total_money, rem_money, item_money, quota_suffix
    );
    format!("{}\n{}\n{}", line1, line2, line3)
}

pub type OverlayLauncherFn<'a> = &'a dyn Fn(Option<&Path>);
pub type QuotaRefresherFn<'a> = &'a dyn Fn(&Path, Option<&Path>);
pub type QuotaFetcherFn<'a> =
    &'a dyn Fn(Option<&UsageQuotaSnapshot>, bool) -> Option<UsageQuotaSnapshot>;

#[derive(Default)]
pub struct ProcessHookDeps<'a> {
    pub data_dir: Option<PathBuf>,
    pub plugin_root: Option<PathBuf>,
    pub ipc_endpoint: Option<IpcEndpoint>,
    pub skip_overlay_spawn: bool,
    pub skip_quota_fetch: bool,
    pub overlay_launcher: Option<OverlayLauncherFn<'a>>,
    pub quota_refresher: Option<QuotaRefresherFn<'a>>,
    pub quota_fetcher: Option<QuotaFetcherFn<'a>>,
    pub overlay_sender: Option<&'a dyn Fn(&OverlayEvent) -> bool>,
    pub window_resolver: Option<&'a dyn Fn() -> Option<HyprlandWindowInfo>>,
    pub enforce_poll_interval: bool,
}

fn infer_app_and_prefix(transcript_path: &str) -> (TrackedAppId, &'static str) {
    let norm = transcript_path.replace('\\', "/");
    if norm.contains("/.claude/") || norm.contains(".claude/") {
        return (TrackedAppId::ClaudeCodeCli, "claude");
    }
    if norm.contains("/.codex/") || norm.contains(".codex/") {
        return (TrackedAppId::CodexCli, "codex");
    }
    if norm.contains("/.gemini/tmp/") || norm.contains(".gemini/tmp/") {
        return (TrackedAppId::GeminiCli, "gemini-cli");
    }
    if norm.contains("/.gemini/antigravity/") || norm.contains("/.gemini/antigravity-ide/") {
        return (TrackedAppId::AntigravityDesktop, "agy-desktop");
    }
    if norm.ends_with("ui_messages.json")
        && (norm.contains("saoudrizwan.claude-dev") || norm.contains("rooveterinaryinc.roo-cline"))
    {
        if norm.contains("/Cursor/") {
            return (TrackedAppId::CursorExt, "cursor-ext");
        }
        return (TrackedAppId::VscodeExt, "vscode-ext");
    }
    (TrackedAppId::AntigravityCli, "agy")
}

pub fn process_hook_event(
    payload: &AgyHookPayload,
    deps: &ProcessHookDeps<'_>,
) -> HookOutputPayload {
    let data_dir = deps.data_dir.clone().unwrap_or_else(get_data_dir);
    let event_name = payload
        .hook_event_name
        .as_deref()
        .unwrap_or("PostInvocation");
    let config = load_plugin_config(&data_dir);

    let conversation_id = payload
        .conversation_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("main");
    let transcript_path = payload.transcript_path.as_deref().unwrap_or("");
    let (app_id, key_prefix) = infer_app_and_prefix(transcript_path);
    let session_key = format!("{}:{}", key_prefix, conversation_id);

    if deps.enforce_poll_interval
        && event_name == "PostInvocation"
        && !config.inline_card_enabled
    {
        let interval = Duration::from_secs(config.token_poll_interval_seconds.clamp(5, 3600));
        if last_poll_elapsed_for(&data_dir, &session_key)
            .map(|el| el < interval)
            .unwrap_or(false)
        {
            return HookOutputPayload::default();
        }
    }

    let _state_lock = acquire_state_lock(&data_dir);
    let mut state = load_plugin_state(&data_dir);
    let active_item = get_active_catalog_item(&config, &data_dir);
    let mut state_dirty = false;

    let send_ev = |ev: &OverlayEvent| -> bool {
        if let Some(sender) = deps.overlay_sender {
            sender(ev)
        } else {
            send_overlay_event(ev, deps.ipc_endpoint.as_ref(), 150)
        }
    };

    let today = local_date_today();
    if ensure_daily_rollover(&mut state, &config, &data_dir, &today) {
        state_dirty = true;
        let _ = send_ev(&OverlayEvent::StateReset {
            session_key: None,
            window_address: None,
            item: active_item.clone(),
            state: state.clone(),
        });
    }

    if config.overlay_auto_start && !deps.skip_overlay_spawn {
        if let Some(launcher) = deps.overlay_launcher {
            launcher(deps.plugin_root.as_deref());
        }
    }

    let win_info = if let Some(resolver) = deps.window_resolver {
        resolver()
    } else {
        resolve_hyprland_window_for_pid(std::process::id())
    };
    let window_address = win_info.as_ref().map(|w| w.address.clone());

    let short_id: String = conversation_id.chars().take(8).collect();
    let session_label = format!("{} · {}", key_prefix, short_id);
    let session_changed = match state.sessions.get(&session_key) {
        None => true,
        Some(existing) => {
            (window_address.is_some() && existing.window_address != window_address)
                || existing.label != session_label
                || payload
                    .model_name
                    .as_deref()
                    .map(|m| existing.last_model != m)
                    .unwrap_or(false)
        }
    };
    if session_changed {
        state_dirty = true;
    }
    let bucket_snapshot = {
        let bucket = get_or_create_session_bucket(
            &mut state,
            &session_key,
            SessionBucketMeta {
                app_id: Some(app_id),
                label: Some(session_label),
                window_address: window_address.clone(),
                last_model: payload.model_name.clone(),
                provenance_label: None,
            },
        );
        bucket.clone()
    };

    let cli_pool_key = app_id.as_str().to_string();
    let pool_changed = match state.cli_pools.get(&cli_pool_key) {
        None => true,
        Some(existing) => {
            (window_address.is_some() && existing.window_address != window_address)
                || payload
                    .model_name
                    .as_deref()
                    .map(|m| existing.last_model != m)
                    .unwrap_or(false)
        }
    };
    if pool_changed {
        state_dirty = true;
    }
    let _ = get_or_create_cli_pool(
        &mut state,
        app_id,
        SessionBucketMeta {
            app_id: Some(app_id),
            label: Some(cli_pool_key.clone()),
            window_address: window_address.clone(),
            last_model: payload.model_name.clone(),
            provenance_label: None,
        },
    );

    if let Some(ref addr) = window_address {
        if state
            .window_to_session
            .get(addr)
            .map(|s| s.as_str())
            != Some(session_key.as_str())
        {
            state
                .window_to_session
                .insert(addr.clone(), session_key.clone());
            state_dirty = true;
        }
    }

    if event_name == "SessionStart" {
        if state_dirty {
            let _ = save_plugin_state(&state, &data_dir);
        }
        if let Some(addr) = window_address {
            let ev = OverlayEvent::SessionBound {
                session_key,
                app_id,
                window_address: addr,
                session: bucket_snapshot,
                item: active_item,
            };
            let _ = send_ev(&ev);
        }
        return HookOutputPayload::default();
    }

    if transcript_path.is_empty() {
        return HookOutputPayload::default();
    }

    let adapter_ctx = AdapterContext {
        conversation_id: conversation_id.to_string(),
        transcript_path: transcript_path.to_string(),
        model_name: payload.model_name.clone(),
        include_subagents: config.include_subagents,
        cursor_prefix: Some(app_id.as_str().to_string()),
    };
    let adapter = select_adapter(&adapter_ctx);
    let read_result = adapter.read_turn_deltas(&adapter_ctx, &state.cursors);
    if state.cursors != read_result.updated_cursors {
        state_dirty = true;
    }
    state.cursors = read_result.updated_cursors;

    let mut delta_cost_usd = 0.0;
    let mut delta_input_cost_usd = 0.0;
    let mut delta_cache_write_cost_usd = 0.0;
    let mut delta_cache_read_cost_usd = 0.0;
    let mut delta_output_cost_usd = 0.0;
    let mut delta_input: u64 = 0;
    let mut delta_cache_write: u64 = 0;
    let mut delta_cache_read: u64 = 0;
    let mut delta_output: u64 = 0;
    let mut delta_thinking: u64 = 0;
    let mut subagent_step_count: u64 = 0;
    let mut latest_model = read_result
        .latest_main_model
        .clone()
        .or_else(|| payload.model_name.clone())
        .unwrap_or_else(|| "unknown-model".to_string());
    let mut latest_provenance = "Snapshot Chuẩn".to_string();

    let mut recorded_turns: Vec<RecordedTurn> = Vec::new();
    let mut daily_entries: Vec<DailyDeltaRecord> = Vec::new();

    for delta in &read_result.deltas {
        let resolution =
            resolve_cli_model_pricing(&delta.model, &config.pricing_models, &config.model_overrides);
        let receipt = calculate_cost_receipt(
            &TokenUsageInput {
                uncached_input_tokens: delta.uncached_input_tokens as f64,
                cache_write_tokens: delta.cache_write_tokens as f64,
                cache_read_tokens: delta.cache_read_tokens as f64,
                output_tokens: delta.output_tokens as f64,
                thinking_tokens: delta.thinking_tokens as f64,
                agentic_turns: 1.0,
            },
            &resolution.pricing,
        );

        delta_cost_usd += receipt.total_prompt_cost_usd;
        delta_input_cost_usd += receipt.uncached_input_usd;
        delta_cache_write_cost_usd += receipt.cache_write_usd;
        delta_cache_read_cost_usd += receipt.cache_read_usd;
        delta_output_cost_usd += receipt.output_and_thinking_usd;
        delta_input += delta.uncached_input_tokens;
        delta_cache_write += delta.cache_write_tokens;
        delta_cache_read += delta.cache_read_tokens;
        delta_output += delta.output_tokens;
        delta_thinking += delta.thinking_tokens;
        if delta.is_subagent {
            subagent_step_count += 1;
        }

        if !delta.is_subagent || latest_model == "unknown-model" {
            latest_model = delta.model.clone();
            latest_provenance = resolution.provenance_label.clone();
        }

        daily_entries.push(DailyDeltaRecord {
            date: today.clone(),
            app_id: app_id.as_str().to_string(),
            model: delta.model.clone(),
            input_tokens: delta.uncached_input_tokens,
            cache_write_tokens: delta.cache_write_tokens,
            cache_read_tokens: delta.cache_read_tokens,
            output_tokens: delta.output_tokens,
            thinking_tokens: delta.thinking_tokens,
            input_cost_usd: receipt.uncached_input_usd,
            cache_write_cost_usd: receipt.cache_write_usd,
            cache_read_cost_usd: receipt.cache_read_usd,
            output_cost_usd: receipt.output_and_thinking_usd,
            total_cost_usd: receipt.total_prompt_cost_usd,
            turn_count: 1,
        });

        recorded_turns.push(RecordedTurn {
            id: format!("{}:{}", delta.conversation_id, delta.step_index),
            session_key: Some(session_key.clone()),
            app_id: Some(app_id),
            timestamp: delta.created_at.clone(),
            conversation_id: delta.conversation_id.clone(),
            model: delta.model.clone(),
            matched_model_id: resolution.matched_model_id,
            match_type: resolution.match_type,
            provenance_label: resolution.provenance_label,
            uncached_input_tokens: delta.uncached_input_tokens,
            cache_write_tokens: delta.cache_write_tokens,
            cache_read_tokens: delta.cache_read_tokens,
            output_tokens: delta.output_tokens,
            thinking_tokens: delta.thinking_tokens,
            input_cost_usd: receipt.uncached_input_usd,
            cache_write_cost_usd: receipt.cache_write_usd,
            cache_read_cost_usd: receipt.cache_read_usd,
            output_cost_usd: receipt.output_and_thinking_usd,
            cost_usd: receipt.total_prompt_cost_usd,
            is_subagent: delta.is_subagent,
        });
    }

    let prev_session_spent = state
        .sessions
        .get(&session_key)
        .map(|s| s.total_spent_usd)
        .unwrap_or(0.0);
    let prev_session_metrics = compute_live_item_metrics(prev_session_spent, active_item.price_usd);
    let next_session_total = round10(prev_session_spent + delta_cost_usd);
    let next_session_metrics = compute_live_item_metrics(next_session_total, active_item.price_usd);
    let session_spawn_count = next_session_metrics
        .count
        .saturating_sub(prev_session_metrics.count);

    let cli_pool_key = app_id.as_str().to_string();
    let prev_pool_spent = state
        .cli_pools
        .get(&cli_pool_key)
        .map(|p| p.total_spent_usd)
        .unwrap_or(0.0);
    let prev_pool_metrics = compute_live_item_metrics(prev_pool_spent, active_item.price_usd);
    let next_pool_total = round10(prev_pool_spent + delta_cost_usd);
    let next_pool_metrics = compute_live_item_metrics(next_pool_total, active_item.price_usd);
    let pool_spawn_count = next_pool_metrics
        .count
        .saturating_sub(prev_pool_metrics.count);

    let active_spawn_count = match config.quota_scope {
        QuotaScope::PerCli => pool_spawn_count,
        QuotaScope::PerSession => session_spawn_count,
    };
    let active_fill_ratio = match config.quota_scope {
        QuotaScope::PerCli => next_pool_metrics.fill_ratio,
        QuotaScope::PerSession => next_session_metrics.fill_ratio,
    };

    let next_global_total = round10(state.total_spent_usd + delta_cost_usd);
    let next_global_metrics = compute_live_item_metrics(next_global_total, active_item.price_usd);

    if delta_cost_usd > 0.0 || !recorded_turns.is_empty() {
        state_dirty = true;
        let now_iso = Utc::now().to_rfc3339();

        if let Some(bucket) = state.sessions.get_mut(&session_key) {
            bucket.accumulated_usd = next_session_metrics.remainder_usd;
            bucket.session_count = next_session_metrics.count;
            bucket.total_spent_usd = next_session_total;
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
            bucket.last_model = latest_model.clone();
            bucket.provenance_label = latest_provenance.clone();
            bucket.updated_at = now_iso.clone();
        }

        if let Some(pool) = state.cli_pools.get_mut(&cli_pool_key) {
            pool.accumulated_usd = next_pool_metrics.remainder_usd;
            pool.session_count = next_pool_metrics.count;
            pool.total_spent_usd = next_pool_total;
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
            pool.last_model = latest_model.clone();
            pool.provenance_label = latest_provenance.clone();
            pool.updated_at = now_iso;
        }

        record_daily_deltas_batch(&data_dir, &daily_entries);

        state.accumulated_usd = next_global_metrics.remainder_usd;
        state.session_count = next_global_metrics.count;
        state.total_spent_usd = next_global_total;
        state.total_input_cost_usd = round10(state.total_input_cost_usd + delta_input_cost_usd);
        state.total_cache_write_cost_usd =
            round10(state.total_cache_write_cost_usd + delta_cache_write_cost_usd);
        state.total_cache_read_cost_usd =
            round10(state.total_cache_read_cost_usd + delta_cache_read_cost_usd);
        state.total_output_cost_usd = round10(state.total_output_cost_usd + delta_output_cost_usd);
        state.total_input_tokens += delta_input;
        state.total_cache_write_tokens += delta_cache_write;
        state.total_cache_read_tokens += delta_cache_read;
        state.total_output_tokens += delta_output;
        state.total_thinking_tokens += delta_thinking;

        recorded_turns.reverse();
        recorded_turns.append(&mut state.recent_turns);
        recorded_turns.truncate(MAX_RECENT_TURNS);
        state.recent_turns = recorded_turns;

        let prev_pending = state
            .pending_turns
            .get(&session_key)
            .cloned()
            .or_else(|| {
                state
                    .pending_turn
                    .as_ref()
                    .filter(|p| p.conversation_id == conversation_id)
                    .cloned()
            })
            .unwrap_or_else(|| PendingTurnState {
                conversation_id: conversation_id.to_string(),
                uncached_input_tokens: 0,
                cache_write_tokens: 0,
                cache_read_tokens: 0,
                output_tokens: 0,
                thinking_tokens: 0,
                input_cost_usd: 0.0,
                cache_write_cost_usd: 0.0,
                cache_read_cost_usd: 0.0,
                output_cost_usd: 0.0,
                cost_usd: 0.0,
                subagent_step_count: 0,
                model: latest_model.clone(),
                provenance_label: latest_provenance.clone(),
                spawned_in_turn: 0,
            });
        if state
            .pending_turn
            .as_ref()
            .map(|p| p.conversation_id == conversation_id)
            .unwrap_or(false)
        {
            state.pending_turn = None;
        }

        state.pending_turns.insert(
            session_key.clone(),
            PendingTurnState {
                conversation_id: prev_pending.conversation_id,
                uncached_input_tokens: prev_pending.uncached_input_tokens + delta_input,
                cache_write_tokens: prev_pending.cache_write_tokens + delta_cache_write,
                cache_read_tokens: prev_pending.cache_read_tokens + delta_cache_read,
                output_tokens: prev_pending.output_tokens + delta_output,
                thinking_tokens: prev_pending.thinking_tokens + delta_thinking,
                input_cost_usd: round10(prev_pending.input_cost_usd + delta_input_cost_usd),
                cache_write_cost_usd: round10(
                    prev_pending.cache_write_cost_usd + delta_cache_write_cost_usd,
                ),
                cache_read_cost_usd: round10(
                    prev_pending.cache_read_cost_usd + delta_cache_read_cost_usd,
                ),
                output_cost_usd: round10(prev_pending.output_cost_usd + delta_output_cost_usd),
                cost_usd: round10(prev_pending.cost_usd + delta_cost_usd),
                subagent_step_count: prev_pending.subagent_step_count + subagent_step_count,
                model: latest_model.clone(),
                provenance_label: latest_provenance.clone(),
                spawned_in_turn: prev_pending.spawned_in_turn + active_spawn_count,
            },
        );
    }

    let mut quota = state.last_quota_snapshot.clone();
    if !deps.skip_quota_fetch && (read_result.is_terminal_turn || event_name == "Stop") {
        if let Some(fetcher) = deps.quota_fetcher {
            quota = fetcher(state.last_quota_snapshot.as_ref(), false);
            if quota != state.last_quota_snapshot {
                state.last_quota_snapshot = quota.clone();
                state_dirty = true;
            }
        } else if let Some(refresher) = deps.quota_refresher {
            let is_stale = quota
                .as_ref()
                .and_then(|q| DateTime::parse_from_rfc3339(&q.fetched_at).ok())
                .map(|dt| (Utc::now() - dt.with_timezone(&Utc)).num_milliseconds() >= 60_000)
                .unwrap_or(true);
            if is_stale {
                refresher(&data_dir, deps.plugin_root.as_deref());
            }
        }
    }

    let delta_tokens =
        delta_input + delta_cache_write + delta_cache_read + delta_output + delta_thinking;

    let session_bucket_snap = state.sessions.get(&session_key).cloned();
    let cli_pool_snap = state.cli_pools.get(&cli_pool_key).cloned();
    let active_bucket = match config.quota_scope {
        QuotaScope::PerCli => cli_pool_snap.clone().unwrap_or_default(),
        QuotaScope::PerSession => session_bucket_snap.clone().unwrap_or_default(),
    };

    if delta_tokens > 0 || active_spawn_count > 0 {
        let ev = OverlayEvent::TurnDelta {
            timestamp: Utc::now().to_rfc3339(),
            session_key: Some(session_key.clone()),
            app_id: Some(app_id),
            window_address,
            delta_cost_usd,
            delta_tokens,
            model: latest_model,
            provenance_label: latest_provenance,
            spawn_count: active_spawn_count,
            accumulated_usd: active_bucket.accumulated_usd,
            session_count: active_bucket.session_count,
            total_spent_usd: active_bucket.total_spent_usd,
            fill_ratio: active_fill_ratio,
            session_bucket: session_bucket_snap,
            cli_pool_bucket: cli_pool_snap,
            item: active_item.clone(),
            quota: quota.clone(),
            config: build_overlay_config_slice(&config),
        };
        let _ = send_ev(&ev);
    }

    let mut output = HookOutputPayload::default();
    if event_name == "PostInvocation"
        && config.inline_card_enabled
        && read_result.is_terminal_turn
    {
        if let Some(pending) = state.pending_turns.remove(&session_key) {
            state_dirty = true;
            if pending.cost_usd > 0.0 {
                let fill_ratio = if active_item.price_usd > 0.0 {
                    (active_bucket.accumulated_usd / active_item.price_usd).clamp(0.0, 0.999999)
                } else {
                    0.0
                };
                let md = render_inline_markdown_card(&InlineCardSummary {
                    item_name: active_item.name.clone(),
                    item_price_usd: active_item.price_usd,
                    fill_ratio,
                    accumulated_usd: active_bucket.accumulated_usd,
                    session_count: active_bucket.session_count,
                    total_spent_usd: active_bucket.total_spent_usd,
                    turn_cost_usd: pending.cost_usd,
                    turn_uncached_input: pending.uncached_input_tokens,
                    turn_cache_write: pending.cache_write_tokens,
                    turn_cache_read: pending.cache_read_tokens,
                    turn_output: pending.output_tokens + pending.thinking_tokens,
                    subagent_step_count: pending.subagent_step_count,
                    model: pending.model,
                    provenance_label: pending.provenance_label,
                    spawned_in_turn: pending.spawned_in_turn,
                    currency: config.currency,
                    vnd_rate: config.vnd_rate,
                    quota,
                });
                output = HookOutputPayload {
                    inject_steps: Some(vec![HookInjectStep {
                        system_message: HookSystemMessageInner {
                            system_message: String::new(),
                            metadata: Some(HookSystemMessageMetadata {
                                user_markdown: Some(md),
                            }),
                        },
                    }]),
                };
            }
        }
    } else if read_result.is_terminal_turn && state.pending_turns.remove(&session_key).is_some() {
        state_dirty = true;
    }

    touch_poll_marker_for(&data_dir, &session_key);
    if state_dirty {
        let _ = save_plugin_state(&state, &data_dir);
    }
    output
}

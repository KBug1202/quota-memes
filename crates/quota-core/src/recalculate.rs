use crate::accumulator::compute_live_item_metrics;
use crate::adapters::select_adapter;
use crate::daily::{
    apply_daily_delta_record, load_daily_history, save_daily_history, DailyDeltaRecord,
};
use crate::ipc::{build_overlay_config_slice, send_overlay_event, IpcEndpoint};
use crate::model_mapper::resolve_cli_model_pricing;
use crate::models::{
    AdapterContext, DailyHistoryFile, DailyUsageRecord, OverlayEvent, PluginConfig, PluginState,
    PriceSource, TokenUsageInput,
};
use crate::price_registry::maybe_auto_sync_pricing_with_fetcher;
use crate::pricing_math::calculate_cost_receipt;
use crate::storage::{
    acquire_state_lock, get_active_catalog_item, load_plugin_config, load_plugin_state,
    save_plugin_state,
};
use crate::watcher::discover_candidates_for_home;
use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

const TRANSCRIPT_RECALC_MAX_AGE_MS: u128 = 365 * 24 * 60 * 60 * 1000;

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
pub struct RecalculateOptions {
    pub sync_prices_first: bool,
    pub scan_transcripts: bool,
    pub home_dir_override: Option<PathBuf>,
    pub broadcast_ipc: bool,
    pub ipc_endpoint_override: Option<IpcEndpoint>,
}

impl Default for RecalculateOptions {
    fn default() -> Self {
        Self {
            sync_prices_first: false,
            scan_transcripts: true,
            home_dir_override: None,
            broadcast_ipc: true,
            ipc_endpoint_override: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RecalculateSummary {
    #[serde(rename = "oldTotalSpentUSD")]
    pub old_total_spent_usd: f64,
    #[serde(rename = "newTotalSpentUSD")]
    pub new_total_spent_usd: f64,
    #[serde(rename = "oldDailyTotalUSD")]
    pub old_daily_total_usd: f64,
    #[serde(rename = "newDailyTotalUSD")]
    pub new_daily_total_usd: f64,
    pub sessions_updated: usize,
    pub cli_pools_updated: usize,
    pub days_updated: usize,
    pub turns_updated: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_source: Option<PriceSource>,
    pub synced_models_count: usize,
    pub item_count_before: u64,
    pub item_count_after: u64,
    pub item_name: String,
}

#[derive(Debug, Clone)]
pub struct RecalculateResult {
    pub summary: RecalculateSummary,
    pub config: PluginConfig,
    pub state: PluginState,
    pub daily_history: DailyHistoryFile,
}

#[derive(Debug, Clone, Default)]
struct SessionTranscriptTotals {
    input_tokens: u64,
    cache_write_tokens: u64,
    cache_read_tokens: u64,
    output_tokens: u64,
    thinking_tokens: u64,
    input_cost_usd: f64,
    cache_write_cost_usd: f64,
    cache_read_cost_usd: f64,
    output_cost_usd: f64,
    total_cost_usd: f64,
    last_model: String,
    provenance_label: String,
}

fn parse_local_date(raw_ts: &str) -> Option<String> {
    let trimmed = raw_ts.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Local).format("%Y-%m-%d").to_string());
    }
    if trimmed.len() >= 10
        && trimmed.as_bytes()[4] == b'-'
        && trimmed.as_bytes()[7] == b'-'
    {
        return Some(trimmed[..10].to_string());
    }
    None
}

fn scan_transcripts_readonly(
    home: &Path,
    config: &PluginConfig,
    target_dates: &HashSet<String>,
    active_date: &str,
) -> (
    BTreeMap<String, DailyUsageRecord>,
    HashMap<String, SessionTranscriptTotals>,
) {
    let mut rebuilt_history = DailyHistoryFile::default();
    let mut session_totals: HashMap<String, SessionTranscriptTotals> = HashMap::new();

    if target_dates.is_empty() && active_date.is_empty() {
        return (rebuilt_history.days, session_totals);
    }

    let candidates =
        discover_candidates_for_home(home, TRANSCRIPT_RECALC_MAX_AGE_MS, config.include_subagents);
    let mut seen_turns: HashSet<(String, String, String, u64)> = HashSet::new();

    for cand in candidates {
        let ctx = AdapterContext {
            conversation_id: cand.conversation_id.clone(),
            transcript_path: cand.file_path.to_string_lossy().into_owned(),
            model_name: None,
            include_subagents: false,
            cursor_prefix: Some(cand.app_id.as_str().to_string()),
        };
        let adapter = select_adapter(&ctx);
        let empty_cursors = BTreeMap::new();
        let res = adapter.read_turn_deltas(&ctx, &empty_cursors);

        for d in &res.deltas {
            let dedup_key = (
                cand.app_id.as_str().to_string(),
                cand.session_key.clone(),
                d.conversation_id.clone(),
                d.step_index,
            );
            if !seen_turns.insert(dedup_key) {
                continue;
            }

            let Some(date_key) = parse_local_date(&d.created_at) else {
                continue;
            };
            let matches_day = target_dates.contains(&date_key);
            let matches_active = !active_date.is_empty() && date_key == active_date;
            if !matches_day && !matches_active {
                continue;
            }

            let resolved = resolve_cli_model_pricing(
                &d.model,
                &config.pricing_models,
                &config.model_overrides,
            );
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

            if matches_day {
                apply_daily_delta_record(
                    &mut rebuilt_history,
                    &DailyDeltaRecord {
                        date: date_key.clone(),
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
                    },
                );
            }

            if matches_active {
                let entry = session_totals
                    .entry(cand.session_key.clone())
                    .or_default();
                entry.input_tokens += d.uncached_input_tokens;
                entry.cache_write_tokens += d.cache_write_tokens;
                entry.cache_read_tokens += d.cache_read_tokens;
                entry.output_tokens += d.output_tokens;
                entry.thinking_tokens += d.thinking_tokens;
                entry.input_cost_usd = round10(entry.input_cost_usd + receipt.uncached_input_usd);
                entry.cache_write_cost_usd =
                    round10(entry.cache_write_cost_usd + receipt.cache_write_usd);
                entry.cache_read_cost_usd =
                    round10(entry.cache_read_cost_usd + receipt.cache_read_usd);
                entry.output_cost_usd =
                    round10(entry.output_cost_usd + receipt.output_and_thinking_usd);
                entry.total_cost_usd =
                    round10(entry.total_cost_usd + receipt.total_prompt_cost_usd);
                entry.last_model = d.model.clone();
                entry.provenance_label = resolved.provenance_label;
            }
        }
    }

    (rebuilt_history.days, session_totals)
}

fn recalculate_day_from_stored(day: &mut DailyUsageRecord, config: &PluginConfig) {
    if day.by_model.is_empty() {
        return;
    }

    let has_per_model_splits = day.by_model.values().any(|e| {
        e.input_tokens > 0
            || e.cache_write_tokens > 0
            || e.cache_read_tokens > 0
            || e.output_tokens > 0
            || e.thinking_tokens > 0
    });

    if !has_per_model_splits {
        if day.by_model.len() == 1 {
            if let Some((_k, entry)) = day.by_model.iter_mut().next() {
                entry.input_tokens = day.input_tokens;
                entry.cache_write_tokens = day.cache_write_tokens;
                entry.cache_read_tokens = day.cache_read_tokens;
                entry.output_tokens = day.output_tokens;
                entry.thinking_tokens = day.thinking_tokens;
            }
        } else {
            let total_model_toks: u64 = day.by_model.values().map(|e| e.total_tokens).sum();
            if total_model_toks > 0 {
                for entry in day.by_model.values_mut() {
                    let ratio = entry.total_tokens as f64 / total_model_toks as f64;
                    entry.input_tokens = (day.input_tokens as f64 * ratio).round() as u64;
                    entry.cache_write_tokens =
                        (day.cache_write_tokens as f64 * ratio).round() as u64;
                    entry.cache_read_tokens =
                        (day.cache_read_tokens as f64 * ratio).round() as u64;
                    entry.output_tokens = (day.output_tokens as f64 * ratio).round() as u64;
                    entry.thinking_tokens = (day.thinking_tokens as f64 * ratio).round() as u64;
                }
            }
        }
    }

    let mut day_in_usd = 0.0;
    let mut day_cw_usd = 0.0;
    let mut day_cr_usd = 0.0;
    let mut day_out_usd = 0.0;
    let mut day_total_usd = 0.0;

    for (model_id, entry) in day.by_model.iter_mut() {
        let resolved =
            resolve_cli_model_pricing(model_id, &config.pricing_models, &config.model_overrides);
        let turns = entry.turn_count.max(1) as f64;
        let receipt = calculate_cost_receipt(
            &TokenUsageInput {
                uncached_input_tokens: entry.input_tokens as f64 / turns,
                cache_write_tokens: entry.cache_write_tokens as f64 / turns,
                cache_read_tokens: entry.cache_read_tokens as f64 / turns,
                output_tokens: entry.output_tokens as f64 / turns,
                thinking_tokens: entry.thinking_tokens as f64 / turns,
                agentic_turns: turns,
            },
            &resolved.pricing,
        );
        entry.input_cost_usd = round10(receipt.uncached_input_usd * turns);
        entry.cache_write_cost_usd = round10(receipt.cache_write_usd * turns);
        entry.cache_read_cost_usd = round10(receipt.cache_read_usd * turns);
        entry.output_cost_usd = round10(receipt.output_and_thinking_usd * turns);
        entry.total_spent_usd = round10(receipt.total_prompt_cost_usd);

        day_in_usd = round10(day_in_usd + entry.input_cost_usd);
        day_cw_usd = round10(day_cw_usd + entry.cache_write_cost_usd);
        day_cr_usd = round10(day_cr_usd + entry.cache_read_cost_usd);
        day_out_usd = round10(day_out_usd + entry.output_cost_usd);
        day_total_usd = round10(day_total_usd + entry.total_spent_usd);
    }

    let old_day_total = day.total_spent_usd;
    day.input_cost_usd = day_in_usd;
    day.cache_write_cost_usd = day_cw_usd;
    day.cache_read_cost_usd = day_cr_usd;
    day.output_cost_usd = day_out_usd;
    day.total_spent_usd = day_total_usd;

    // Keep by_app consistent with recalculated day totals
    if day.by_app.len() == 1 {
        if let Some((_k, app_entry)) = day.by_app.iter_mut().next() {
            app_entry.input_tokens = day.input_tokens;
            app_entry.cache_write_tokens = day.cache_write_tokens;
            app_entry.cache_read_tokens = day.cache_read_tokens;
            app_entry.output_tokens = day.output_tokens;
            app_entry.thinking_tokens = day.thinking_tokens;
            app_entry.input_cost_usd = day_in_usd;
            app_entry.cache_write_cost_usd = day_cw_usd;
            app_entry.cache_read_cost_usd = day_cr_usd;
            app_entry.output_cost_usd = day_out_usd;
            app_entry.total_spent_usd = day_total_usd;
        }
    } else if !day.by_app.is_empty() {
        let total_app_tokens: u64 = day.by_app.values().map(|a| a.total_tokens).sum();
        for app_entry in day.by_app.values_mut() {
            let ratio = if old_day_total > 0.0 && app_entry.total_spent_usd > 0.0 {
                app_entry.total_spent_usd / old_day_total
            } else if total_app_tokens > 0 {
                app_entry.total_tokens as f64 / total_app_tokens as f64
            } else {
                0.0
            };
            app_entry.input_cost_usd = round10(day_in_usd * ratio);
            app_entry.cache_write_cost_usd = round10(day_cw_usd * ratio);
            app_entry.cache_read_cost_usd = round10(day_cr_usd * ratio);
            app_entry.output_cost_usd = round10(day_out_usd * ratio);
            app_entry.total_spent_usd = round10(day_total_usd * ratio);
        }
    }
}

fn tokens_roughly_match(a: u64, b: u64) -> bool {
    if a == 0 && b == 0 {
        return true;
    }
    if a == 0 || b == 0 {
        return false;
    }
    let hi = a.max(b) as f64;
    let lo = a.min(b) as f64;
    (hi - lo) / hi <= 0.05
}

/// Non-destructively recalculates all token costs (Input / Cache Write / Cache Read / Output)
/// and item conversions across `state.json` and `daily-history.json`, preserving all cursors
/// and broadcasting updated state to any running overlay without restarting any processes.
pub fn recalculate_all_costs(data_dir: &Path, opts: &RecalculateOptions) -> RecalculateResult {
    let mut synced_source: Option<PriceSource> = None;
    if opts.sync_prices_first {
        if let Some(res) = maybe_auto_sync_pricing_with_fetcher(data_dir, true, None, false) {
            synced_source = res.source_used;
        }
    }

    let _lock = acquire_state_lock(data_dir);
    let config = load_plugin_config(data_dir);
    let active_item = get_active_catalog_item(&config, data_dir);
    let mut state = load_plugin_state(data_dir);
    let mut history = load_daily_history(data_dir);

    let old_total_spent_usd = state.total_spent_usd;
    let old_daily_total_usd: f64 = round10(
        history
            .days
            .values()
            .map(|d| d.total_spent_usd)
            .sum::<f64>(),
    );
    let item_count_before = compute_live_item_metrics(old_total_spent_usd, active_item.price_usd).count;

    // Optional read-only transcript scan for exact turn-by-turn model + context-tier pricing
    let target_dates: HashSet<String> = history.days.keys().cloned().collect();
    let home_dir = opts.home_dir_override.clone().or_else(dirs::home_dir);
    let (scanned_days, scanned_sessions) = if opts.scan_transcripts {
        if let Some(ref home) = home_dir {
            scan_transcripts_readonly(home, &config, &target_dates, &state.active_date)
        } else {
            (BTreeMap::new(), HashMap::new())
        }
    } else {
        (BTreeMap::new(), HashMap::new())
    };

    // 1. Recalculate daily-history.json
    let mut days_updated = 0usize;
    for (date_key, day) in history.days.iter_mut() {
        let has_legacy_empty_model_splits = !day.by_model.is_empty()
            && day.by_model.values().all(|e| {
                e.input_tokens == 0
                    && e.cache_write_tokens == 0
                    && e.cache_read_tokens == 0
                    && e.output_tokens == 0
                    && e.thinking_tokens == 0
            });

        if let Some(scanned) = scanned_days.get(date_key) {
            let scanned_covers = scanned.total_tokens > 0
                && (tokens_roughly_match(scanned.total_tokens, day.total_tokens)
                    || (has_legacy_empty_model_splits && scanned.total_tokens >= day.total_tokens / 2));
            if scanned_covers {
                *day = scanned.clone();
                days_updated += 1;
                continue;
            }
        }

        recalculate_day_from_stored(day, &config);
        days_updated += 1;
    }

    // 2. Recalculate recent_turns
    let mut turns_updated = 0usize;
    for turn in &mut state.recent_turns {
        let resolved = resolve_cli_model_pricing(
            &turn.model,
            &config.pricing_models,
            &config.model_overrides,
        );
        let receipt = calculate_cost_receipt(
            &TokenUsageInput {
                uncached_input_tokens: turn.uncached_input_tokens as f64,
                cache_write_tokens: turn.cache_write_tokens as f64,
                cache_read_tokens: turn.cache_read_tokens as f64,
                output_tokens: turn.output_tokens as f64,
                thinking_tokens: turn.thinking_tokens as f64,
                agentic_turns: 1.0,
            },
            &resolved.pricing,
        );
        turn.matched_model_id = resolved.matched_model_id;
        turn.match_type = resolved.match_type;
        turn.provenance_label = resolved.provenance_label;
        turn.input_cost_usd = round10(receipt.uncached_input_usd);
        turn.cache_write_cost_usd = round10(receipt.cache_write_usd);
        turn.cache_read_cost_usd = round10(receipt.cache_read_usd);
        turn.output_cost_usd = round10(receipt.output_and_thinking_usd);
        turn.cost_usd = round10(receipt.total_prompt_cost_usd);
        turns_updated += 1;
    }

    // 3. Recalculate sessions
    let mut sessions_updated = 0usize;
    for (skey, bucket) in state.sessions.iter_mut() {
        let bucket_tokens = bucket.total_input_tokens
            + bucket.total_cache_write_tokens
            + bucket.total_cache_read_tokens
            + bucket.total_output_tokens
            + bucket.total_thinking_tokens;

        if let Some(st) = scanned_sessions.get(skey) {
            let st_tokens = st.input_tokens
                + st.cache_write_tokens
                + st.cache_read_tokens
                + st.output_tokens
                + st.thinking_tokens;
            if st_tokens > 0 && tokens_roughly_match(st_tokens, bucket_tokens) {
                bucket.input_cost_usd = st.input_cost_usd;
                bucket.cache_write_cost_usd = st.cache_write_cost_usd;
                bucket.cache_read_cost_usd = st.cache_read_cost_usd;
                bucket.output_cost_usd = st.output_cost_usd;
                bucket.total_spent_usd = st.total_cost_usd;
                bucket.provenance_label = st.provenance_label.clone();
                let m = compute_live_item_metrics(bucket.total_spent_usd, active_item.price_usd);
                bucket.session_count = m.count;
                bucket.accumulated_usd = m.remainder_usd;
                sessions_updated += 1;
                continue;
            }
        }

        if bucket_tokens > 0 {
            let resolved = resolve_cli_model_pricing(
                &bucket.last_model,
                &config.pricing_models,
                &config.model_overrides,
            );
            let mut base_pricing = resolved.pricing.clone();
            base_pricing.context_tier = None;
            let receipt = calculate_cost_receipt(
                &TokenUsageInput {
                    uncached_input_tokens: bucket.total_input_tokens as f64,
                    cache_write_tokens: bucket.total_cache_write_tokens as f64,
                    cache_read_tokens: bucket.total_cache_read_tokens as f64,
                    output_tokens: bucket.total_output_tokens as f64,
                    thinking_tokens: bucket.total_thinking_tokens as f64,
                    agentic_turns: 1.0,
                },
                &base_pricing,
            );
            bucket.input_cost_usd = round10(receipt.uncached_input_usd);
            bucket.cache_write_cost_usd = round10(receipt.cache_write_usd);
            bucket.cache_read_cost_usd = round10(receipt.cache_read_usd);
            bucket.output_cost_usd = round10(receipt.output_and_thinking_usd);
            bucket.total_spent_usd = round10(receipt.total_prompt_cost_usd);
            bucket.provenance_label = resolved.provenance_label;
            let m = compute_live_item_metrics(bucket.total_spent_usd, active_item.price_usd);
            bucket.session_count = m.count;
            bucket.accumulated_usd = m.remainder_usd;
            sessions_updated += 1;
        }
    }

    // 4. Recalculate cli_pools
    let mut cli_pools_updated = 0usize;
    for (app_key, pool) in state.cli_pools.iter_mut() {
        let pool_tokens = pool.total_input_tokens
            + pool.total_cache_write_tokens
            + pool.total_cache_read_tokens
            + pool.total_output_tokens
            + pool.total_thinking_tokens;

        let matching_sessions: Vec<_> = state
            .sessions
            .values()
            .filter(|s| s.app_id.as_str() == app_key.as_str())
            .collect();
        let sess_tok_sum: u64 = matching_sessions
            .iter()
            .map(|s| {
                s.total_input_tokens
                    + s.total_cache_write_tokens
                    + s.total_cache_read_tokens
                    + s.total_output_tokens
                    + s.total_thinking_tokens
            })
            .sum();

        if !matching_sessions.is_empty() && tokens_roughly_match(sess_tok_sum, pool_tokens) {
            pool.input_cost_usd = round10(
                matching_sessions.iter().map(|s| s.input_cost_usd).sum::<f64>(),
            );
            pool.cache_write_cost_usd = round10(
                matching_sessions
                    .iter()
                    .map(|s| s.cache_write_cost_usd)
                    .sum::<f64>(),
            );
            pool.cache_read_cost_usd = round10(
                matching_sessions
                    .iter()
                    .map(|s| s.cache_read_cost_usd)
                    .sum::<f64>(),
            );
            pool.output_cost_usd = round10(
                matching_sessions
                    .iter()
                    .map(|s| s.output_cost_usd)
                    .sum::<f64>(),
            );
            pool.total_spent_usd = round10(
                matching_sessions
                    .iter()
                    .map(|s| s.total_spent_usd)
                    .sum::<f64>(),
            );
            let m = compute_live_item_metrics(pool.total_spent_usd, active_item.price_usd);
            pool.session_count = m.count;
            pool.accumulated_usd = m.remainder_usd;
            cli_pools_updated += 1;
        } else if pool_tokens > 0 {
            let resolved = resolve_cli_model_pricing(
                &pool.last_model,
                &config.pricing_models,
                &config.model_overrides,
            );
            let mut base_pricing = resolved.pricing.clone();
            base_pricing.context_tier = None;
            let receipt = calculate_cost_receipt(
                &TokenUsageInput {
                    uncached_input_tokens: pool.total_input_tokens as f64,
                    cache_write_tokens: pool.total_cache_write_tokens as f64,
                    cache_read_tokens: pool.total_cache_read_tokens as f64,
                    output_tokens: pool.total_output_tokens as f64,
                    thinking_tokens: pool.total_thinking_tokens as f64,
                    agentic_turns: 1.0,
                },
                &base_pricing,
            );
            pool.input_cost_usd = round10(receipt.uncached_input_usd);
            pool.cache_write_cost_usd = round10(receipt.cache_write_usd);
            pool.cache_read_cost_usd = round10(receipt.cache_read_usd);
            pool.output_cost_usd = round10(receipt.output_and_thinking_usd);
            pool.total_spent_usd = round10(receipt.total_prompt_cost_usd);
            pool.provenance_label = resolved.provenance_label;
            let m = compute_live_item_metrics(pool.total_spent_usd, active_item.price_usd);
            pool.session_count = m.count;
            pool.accumulated_usd = m.remainder_usd;
            cli_pools_updated += 1;
        }
    }

    // 5. Recompute global state totals cleanly (preserving cursors & window bindings)
    if !state.cli_pools.is_empty() {
        state.total_input_cost_usd =
            round10(state.cli_pools.values().map(|p| p.input_cost_usd).sum::<f64>());
        state.total_cache_write_cost_usd = round10(
            state
                .cli_pools
                .values()
                .map(|p| p.cache_write_cost_usd)
                .sum::<f64>(),
        );
        state.total_cache_read_cost_usd = round10(
            state
                .cli_pools
                .values()
                .map(|p| p.cache_read_cost_usd)
                .sum::<f64>(),
        );
        state.total_output_cost_usd =
            round10(state.cli_pools.values().map(|p| p.output_cost_usd).sum::<f64>());
        state.total_spent_usd =
            round10(state.cli_pools.values().map(|p| p.total_spent_usd).sum::<f64>());
    } else if !state.sessions.is_empty() {
        state.total_input_cost_usd =
            round10(state.sessions.values().map(|s| s.input_cost_usd).sum::<f64>());
        state.total_cache_write_cost_usd = round10(
            state
                .sessions
                .values()
                .map(|s| s.cache_write_cost_usd)
                .sum::<f64>(),
        );
        state.total_cache_read_cost_usd = round10(
            state
                .sessions
                .values()
                .map(|s| s.cache_read_cost_usd)
                .sum::<f64>(),
        );
        state.total_output_cost_usd =
            round10(state.sessions.values().map(|s| s.output_cost_usd).sum::<f64>());
        state.total_spent_usd =
            round10(state.sessions.values().map(|s| s.total_spent_usd).sum::<f64>());
    } else {
        let global_tokens = state.total_input_tokens
            + state.total_cache_write_tokens
            + state.total_cache_read_tokens
            + state.total_output_tokens
            + state.total_thinking_tokens;
        if global_tokens > 0 {
            let model_hint = state
                .recent_turns
                .first()
                .map(|t| t.model.as_str())
                .unwrap_or("gemini-2.5-pro");
            let resolved = resolve_cli_model_pricing(
                model_hint,
                &config.pricing_models,
                &config.model_overrides,
            );
            let mut base_pricing = resolved.pricing.clone();
            base_pricing.context_tier = None;
            let receipt = calculate_cost_receipt(
                &TokenUsageInput {
                    uncached_input_tokens: state.total_input_tokens as f64,
                    cache_write_tokens: state.total_cache_write_tokens as f64,
                    cache_read_tokens: state.total_cache_read_tokens as f64,
                    output_tokens: state.total_output_tokens as f64,
                    thinking_tokens: state.total_thinking_tokens as f64,
                    agentic_turns: 1.0,
                },
                &base_pricing,
            );
            state.total_input_cost_usd = round10(receipt.uncached_input_usd);
            state.total_cache_write_cost_usd = round10(receipt.cache_write_usd);
            state.total_cache_read_cost_usd = round10(receipt.cache_read_usd);
            state.total_output_cost_usd = round10(receipt.output_and_thinking_usd);
            state.total_spent_usd = round10(receipt.total_prompt_cost_usd);
        }
    }

    let global_metrics = compute_live_item_metrics(state.total_spent_usd, active_item.price_usd);
    state.session_count = global_metrics.count;
    state.accumulated_usd = global_metrics.remainder_usd;

    let _ = save_daily_history(&history, data_dir);
    let _ = save_plugin_state(&state, data_dir);

    // 6. Hot-update any running overlay without killing or restarting it
    if opts.broadcast_ipc {
        let slice = build_overlay_config_slice(&config);
        if let Ok(cfg_val) = serde_json::to_value(&slice) {
            let ev = OverlayEvent::ConfigUpdated {
                config: cfg_val,
                item: active_item.clone(),
                custom_items: None,
                state: Some(state.clone()),
            };
            let _ = send_overlay_event(&ev, opts.ipc_endpoint_override.as_ref(), 200);
        }
    }

    let new_daily_total_usd = round10(
        history
            .days
            .values()
            .map(|d| d.total_spent_usd)
            .sum::<f64>(),
    );

    let summary = RecalculateSummary {
        old_total_spent_usd,
        new_total_spent_usd: state.total_spent_usd,
        old_daily_total_usd,
        new_daily_total_usd,
        sessions_updated,
        cli_pools_updated,
        days_updated,
        turns_updated,
        synced_source,
        synced_models_count: config.pricing_models.len(),
        item_count_before,
        item_count_after: global_metrics.count,
        item_name: crate::i18n::item_name(config.language, &active_item.id, Some(&active_item.name)),
    };

    RecalculateResult {
        summary,
        config,
        state,
        daily_history: history,
    }
}

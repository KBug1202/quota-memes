use crate::accumulator::compute_live_item_metrics;
use crate::models::{
    CatalogItem, DailyBreakdownEntry, DailyConversionMetrics, DailyHistoryFile,
    DailySummaryPayload, DailyUsageRecord, PluginConfig, PluginState, MIN_ITEM_PRICE_USD,
};
use crate::storage::atomic_write_json;
use chrono::{DateTime, Duration, Local, Timelike};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

const MIN_ENGINE_ITEM_PRICE_USD: f64 = 0.001;

fn round10(val: f64) -> f64 {
    let factor = 1e10_f64;
    let r = (val * factor).round() / factor;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

pub fn local_date_today() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

pub fn local_date_yesterday() -> String {
    (Local::now() - Duration::days(1))
        .format("%Y-%m-%d")
        .to_string()
}

pub fn load_daily_history(data_dir: &Path) -> DailyHistoryFile {
    let path = data_dir.join("daily-history.json");
    let Ok(raw) = fs::read_to_string(&path) else {
        return DailyHistoryFile::default();
    };
    serde_json::from_str::<DailyHistoryFile>(&raw).unwrap_or_default()
}

pub fn save_daily_history(history: &DailyHistoryFile, data_dir: &Path) -> std::io::Result<()> {
    atomic_write_json(&data_dir.join("daily-history.json"), history)
}

#[allow(clippy::too_many_arguments)]
pub fn record_daily_delta(
    data_dir: &Path,
    date: &str,
    app_id: &str,
    model: &str,
    cost_usd: f64,
    input: u64,
    cache_write: u64,
    cache_read: u64,
    output: u64,
    thinking: u64,
    turn_count: u64,
) {
    let safe_cost = if cost_usd.is_finite() && cost_usd > 0.0 {
        cost_usd
    } else {
        0.0
    };
    let delta_tokens = input + cache_write + cache_read + output + thinking;
    if safe_cost == 0.0 && delta_tokens == 0 && turn_count == 0 {
        return;
    }

    let mut history = load_daily_history(data_dir);
    history.last_active_date = date.to_string();

    let day = history
        .days
        .entry(date.to_string())
        .or_insert_with(|| DailyUsageRecord {
            date: date.to_string(),
            ..Default::default()
        });

    day.total_spent_usd = round10(day.total_spent_usd + safe_cost);
    day.total_tokens += delta_tokens;
    day.input_tokens += input;
    day.cache_write_tokens += cache_write;
    day.cache_read_tokens += cache_read;
    day.output_tokens += output;
    day.thinking_tokens += thinking;
    day.turn_count += turn_count;

    let app_key = if app_id.trim().is_empty() {
        "unknown"
    } else {
        app_id.trim()
    };
    let app_entry = day.by_app.entry(app_key.to_string()).or_default();
    app_entry.total_spent_usd = round10(app_entry.total_spent_usd + safe_cost);
    app_entry.total_tokens += delta_tokens;
    app_entry.turn_count += turn_count;

    let model_key = if model.trim().is_empty() {
        "unknown-model"
    } else {
        model.trim()
    };
    let model_entry = day.by_model.entry(model_key.to_string()).or_default();
    model_entry.total_spent_usd = round10(model_entry.total_spent_usd + safe_cost);
    model_entry.total_tokens += delta_tokens;
    model_entry.turn_count += turn_count;

    let _ = save_daily_history(&history, data_dir);
}

pub fn compute_daily_conversion(
    total_spent_usd: f64,
    item_price_usd: f64,
) -> DailyConversionMetrics {
    let safe_spent = if total_spent_usd.is_finite() && total_spent_usd > 0.0 {
        total_spent_usd
    } else {
        0.0
    };
    let safe_price = if item_price_usd.is_finite() && item_price_usd >= MIN_ENGINE_ITEM_PRICE_USD {
        item_price_usd
    } else {
        MIN_ITEM_PRICE_USD
    };
    let live = compute_live_item_metrics(safe_spent, safe_price);
    DailyConversionMetrics {
        exact_units: safe_spent / safe_price,
        whole_count: live.count,
        remainder_usd: live.remainder_usd,
        fill_ratio: live.fill_ratio,
    }
}

/// Checks if a local calendar day rollover occurred and resets active overlay counters if configured.
/// Preserves `cursors`, `window_to_session`, `last_quota_snapshot`, and never deletes `daily-history.json`.
pub fn ensure_daily_rollover(
    state: &mut PluginState,
    config: &PluginConfig,
    data_dir: &Path,
    today: &str,
) -> bool {
    if state.active_date.is_empty() {
        state.active_date = today.to_string();
        return false;
    }

    if config.daily_reset_overlay_at_midnight && state.active_date != today {
        state.accumulated_usd = 0.0;
        state.session_count = 0;
        state.total_spent_usd = 0.0;
        state.total_input_tokens = 0;
        state.total_cache_write_tokens = 0;
        state.total_cache_read_tokens = 0;
        state.total_output_tokens = 0;
        state.total_thinking_tokens = 0;
        state.pending_turn = None;
        state.recent_turns.clear();
        state.sessions.clear();
        state.cli_pools.clear();
        state.active_date = today.to_string();

        let mut history = load_daily_history(data_dir);
        history.last_active_date = today.to_string();
        let _ = save_daily_history(&history, data_dir);
        return true;
    }

    false
}

fn build_top_breakdown(map: &BTreeMap<String, DailyBreakdownEntry>) -> Vec<(String, f64, u64)> {
    let mut rows: Vec<(String, f64, u64)> = map
        .iter()
        .map(|(k, v)| (k.clone(), v.total_spent_usd, v.total_tokens))
        .collect();
    rows.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.2.cmp(&a.2))
            .then_with(|| a.0.cmp(&b.0))
    });
    rows.truncate(5);
    rows
}

fn build_summary_payload(
    record: &DailyUsageRecord,
    is_catchup: bool,
    active_item: &CatalogItem,
) -> DailySummaryPayload {
    let conv = compute_daily_conversion(record.total_spent_usd, active_item.price_usd);
    DailySummaryPayload {
        date: record.date.clone(),
        is_catchup,
        total_spent_usd: record.total_spent_usd,
        total_tokens: record.total_tokens,
        turn_count: record.turn_count,
        exact_units: conv.exact_units,
        whole_count: conv.whole_count,
        item: active_item.clone(),
        top_apps: build_top_breakdown(&record.by_app),
        top_models: build_top_breakdown(&record.by_model),
    }
}

pub fn check_due_daily_summary(
    data_dir: &Path,
    config: &PluginConfig,
    active_item: &CatalogItem,
    now_local: DateTime<Local>,
) -> Option<DailySummaryPayload> {
    if !config.daily_summary_enabled {
        return None;
    }

    let mut history = load_daily_history(data_dir);
    let today = now_local.format("%Y-%m-%d").to_string();
    let yesterday = (now_local - Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();

    // 1. Check yesterday catch-up first
    if let Some(y_rec) = history.days.get(&yesterday) {
        let not_notified_yet = history
            .last_notified_date
            .as_deref()
            .map(|d| d < yesterday.as_str())
            .unwrap_or(true);
        if y_rec.total_spent_usd > 0.0 && not_notified_yet {
            let payload = build_summary_payload(y_rec, true, active_item);
            history.last_notified_date = Some(yesterday);
            let _ = save_daily_history(&history, data_dir);
            return Some(payload);
        }
    }

    // 2. Check today's scheduled summary time
    let now_hm = (now_local.hour() as u8, now_local.minute() as u8);
    let target_hm = (
        config.daily_summary_hour.min(23),
        config.daily_summary_minute.min(59),
    );
    if now_hm >= target_hm && history.last_notified_date.as_deref() != Some(today.as_str()) {
        if let Some(t_rec) = history.days.get(&today) {
            if t_rec.total_spent_usd > 0.0 {
                let payload = build_summary_payload(t_rec, false, active_item);
                history.last_notified_date = Some(today);
                let _ = save_daily_history(&history, data_dir);
                return Some(payload);
            }
        }
    }

    None
}

pub fn compute_heatmap_level(value: f64, max_value: f64) -> u8 {
    if !value.is_finite() || value <= 0.0 || !max_value.is_finite() || max_value <= 0.0 {
        return 0;
    }
    let ratio = value / max_value;
    if ratio <= 0.25 {
        1
    } else if ratio <= 0.50 {
        2
    } else if ratio <= 0.75 {
        3
    } else {
        4
    }
}

pub fn aggregate_period(history: &DailyHistoryFile, prefix: &str) -> DailyUsageRecord {
    let mut agg = DailyUsageRecord {
        date: prefix.to_string(),
        ..Default::default()
    };

    for (date, rec) in &history.days {
        if !prefix.is_empty() && !date.starts_with(prefix) {
            continue;
        }
        agg.total_spent_usd = round10(agg.total_spent_usd + rec.total_spent_usd);
        agg.total_tokens += rec.total_tokens;
        agg.input_tokens += rec.input_tokens;
        agg.cache_write_tokens += rec.cache_write_tokens;
        agg.cache_read_tokens += rec.cache_read_tokens;
        agg.output_tokens += rec.output_tokens;
        agg.thinking_tokens += rec.thinking_tokens;
        agg.turn_count += rec.turn_count;

        for (app, entry) in &rec.by_app {
            let dest = agg.by_app.entry(app.clone()).or_default();
            dest.total_spent_usd = round10(dest.total_spent_usd + entry.total_spent_usd);
            dest.total_tokens += entry.total_tokens;
            dest.turn_count += entry.turn_count;
        }
        for (model, entry) in &rec.by_model {
            let dest = agg.by_model.entry(model.clone()).or_default();
            dest.total_spent_usd = round10(dest.total_spent_usd + entry.total_spent_usd);
            dest.total_tokens += entry.total_tokens;
            dest.turn_count += entry.turn_count;
        }
    }

    agg
}

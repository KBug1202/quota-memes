use crate::models::{AccumulationResult, LiveItemMetrics, MIN_ITEM_PRICE_USD};

const MIN_ENGINE_ITEM_PRICE_USD: f64 = 0.001;

fn non_negative_finite(value: f64) -> f64 {
    if value.is_finite() && value > 0.0 {
        value
    } else {
        0.0
    }
}

fn round_decimals(value: f64, decimals: i32) -> f64 {
    let factor = 10_f64.powi(decimals);
    let rounded = (value * factor).round() / factor;
    if rounded == 0.0 {
        0.0 // avoid -0.0
    } else {
        rounded
    }
}

pub fn accumulate_cost(
    accumulated_usd: f64,
    total_prompt_cost_usd: f64,
    item_price_usd: f64,
) -> AccumulationResult {
    let safe_acc = non_negative_finite(accumulated_usd);
    let safe_prompt = non_negative_finite(total_prompt_cost_usd);
    let safe_price = if item_price_usd.is_finite() && item_price_usd >= MIN_ENGINE_ITEM_PRICE_USD {
        item_price_usd
    } else {
        MIN_ITEM_PRICE_USD
    };

    let total = round_decimals(safe_acc + safe_prompt, 10);
    let eps = safe_price * 1e-9;

    let mut spawn_count = ((total + eps) / safe_price).floor() as u64;
    let mut next_remainder = round_decimals((total - (spawn_count as f64) * safe_price).max(0.0), 6);

    if next_remainder >= safe_price {
        spawn_count += 1;
        next_remainder = 0.0;
    }

    let fill_ratio = (next_remainder / safe_price).clamp(0.0, 0.999999);

    AccumulationResult {
        total,
        spawn_count,
        next_remainder,
        fill_ratio,
    }
}

/// Lossless live conversion from cumulative `totalSpentUSD` to any target item price.
/// Switching items never loses spend: switching back restores its exact +N count & fill %.
pub fn compute_live_item_metrics(total_spent_usd: f64, item_price_usd: f64) -> LiveItemMetrics {
    let safe_spent = non_negative_finite(total_spent_usd);
    let safe_price = if item_price_usd.is_finite() && item_price_usd >= MIN_ENGINE_ITEM_PRICE_USD {
        item_price_usd
    } else {
        MIN_ITEM_PRICE_USD
    };
    let eps = safe_price * 1e-9;
    let mut count = ((safe_spent + eps) / safe_price).floor() as u64;
    let mut remainder_usd = round_decimals((safe_spent - (count as f64) * safe_price).max(0.0), 6);
    if remainder_usd >= safe_price {
        count += 1;
        remainder_usd = 0.0;
    }
    let fill_ratio = (remainder_usd / safe_price).clamp(0.0, 0.999999);
    LiveItemMetrics {
        count,
        remainder_usd,
        fill_ratio,
    }
}

use crate::models::{CostReceipt, CurrencyCode, ModelPricing, TokenUsageInput, DEFAULT_VND_RATE};

const TOKENS_PER_MILLION: f64 = 1_000_000.0;

fn non_negative_finite(value: f64) -> f64 {
    if value.is_finite() && value > 0.0 {
        value
    } else {
        0.0
    }
}

pub fn calculate_cost_receipt(usage: &TokenUsageInput, pricing: &ModelPricing) -> CostReceipt {
    let uncached_tokens = non_negative_finite(usage.uncached_input_tokens);
    let cache_write_tokens = non_negative_finite(usage.cache_write_tokens);
    let cache_read_tokens = non_negative_finite(usage.cache_read_tokens);
    let output_and_thinking_tokens =
        non_negative_finite(usage.output_tokens) + non_negative_finite(usage.thinking_tokens);
    let agentic_turns = non_negative_finite(usage.agentic_turns);

    let prompt_context_tokens = uncached_tokens + cache_write_tokens + cache_read_tokens;
    let (raw_in, raw_cw, raw_cr, raw_out) = match &pricing.context_tier {
        Some(tier)
            if tier.threshold_tokens > 0 && prompt_context_tokens > tier.threshold_tokens as f64 =>
        {
            (
                tier.price_in,
                tier.price_cache_write,
                tier.price_cache_read,
                tier.price_out,
            )
        }
        _ => (
            pricing.price_in,
            pricing.price_cache_write,
            pricing.price_cache_read,
            pricing.price_out,
        ),
    };

    let price_in = non_negative_finite(raw_in);
    let price_cache_write = non_negative_finite(raw_cw);
    let price_cache_read = non_negative_finite(raw_cr);
    let price_out = non_negative_finite(raw_out);

    let uncached_input_usd = (uncached_tokens * price_in) / TOKENS_PER_MILLION;
    let cache_write_usd = (cache_write_tokens * price_cache_write) / TOKENS_PER_MILLION;
    let cache_read_usd = (cache_read_tokens * price_cache_read) / TOKENS_PER_MILLION;
    let output_and_thinking_usd = (output_and_thinking_tokens * price_out) / TOKENS_PER_MILLION;

    let turn_cost_usd =
        uncached_input_usd + cache_write_usd + cache_read_usd + output_and_thinking_usd;
    let total_prompt_cost_usd = turn_cost_usd * agentic_turns;

    CostReceipt {
        uncached_input_usd,
        cache_write_usd,
        cache_read_usd,
        output_and_thinking_usd,
        turn_cost_usd,
        agentic_turns,
        total_prompt_cost_usd,
    }
}

pub fn calculate_turn_cost_usd(usage: &TokenUsageInput, pricing: &ModelPricing) -> f64 {
    calculate_cost_receipt(usage, pricing).turn_cost_usd
}

pub fn calculate_total_prompt_cost_usd(usage: &TokenUsageInput, pricing: &ModelPricing) -> f64 {
    calculate_cost_receipt(usage, pricing).total_prompt_cost_usd
}

pub fn usd_to_vnd(usd: f64, vnd_rate: f64) -> f64 {
    let safe_usd = non_negative_finite(usd);
    let safe_rate = if vnd_rate.is_finite() && vnd_rate > 0.0 {
        vnd_rate
    } else {
        DEFAULT_VND_RATE
    };
    safe_usd * safe_rate
}

fn group_digits(integer_str: &str, sep: char) -> String {
    let bytes = integer_str.as_bytes();
    let len = bytes.len();
    if len <= 3 {
        return integer_str.to_string();
    }
    let mut out = String::with_capacity(len + len / 3);
    for (i, &b) in bytes.iter().enumerate() {
        if i > 0 && (len - i).is_multiple_of(3) {
            out.push(sep);
        }
        out.push(b as char);
    }
    out
}

pub fn format_usd(usd: f64) -> String {
    let safe_usd = non_negative_finite(usd);
    if safe_usd == 0.0 {
        return "$0.00".to_string();
    }
    if safe_usd >= 0.1 {
        let fixed = format!("{:.2}", safe_usd);
        if let Some((int_part, frac_part)) = fixed.split_once('.') {
            return format!("${}.{}", group_digits(int_part, ','), frac_part);
        }
        return format!("${}", fixed);
    }
    if safe_usd >= 0.01 {
        let rounded_cents = (safe_usd * 100.0).round() / 100.0;
        if (safe_usd - rounded_cents).abs() < 5e-5 {
            return format!("${:.2}", rounded_cents);
        }
        return format!("${:.4}", safe_usd);
    }
    if safe_usd >= 0.0001 {
        return format!("${:.4}", safe_usd);
    }
    format!("${:.6}", safe_usd)
}

pub fn format_vnd(vnd: f64) -> String {
    let safe_vnd = non_negative_finite(vnd);
    if safe_vnd == 0.0 {
        return "0₫".to_string();
    }
    if safe_vnd < 1.0 {
        return "<1₫".to_string();
    }
    let rounded = safe_vnd.round() as u64;
    format!("{}₫", group_digits(&rounded.to_string(), '.'))
}

pub fn format_money(usd: f64, currency: CurrencyCode, vnd_rate: f64) -> String {
    match currency {
        CurrencyCode::VND => format_vnd(usd_to_vnd(usd, vnd_rate)),
        CurrencyCode::USD => format_usd(usd),
    }
}

pub fn format_compact_tokens(n: f64) -> String {
    if !n.is_finite() || n <= 0.0 {
        return "0".to_string();
    }
    if n >= 1_000_000.0 {
        return format!("{:.2}M", n / 1_000_000.0);
    }
    if n >= 1_000.0 {
        return format!("{:.1}k", n / 1_000.0);
    }
    format!("{}", n.round() as u64)
}

pub fn render_progress_bar(fill_ratio: f64, width: usize) -> String {
    let clamped = fill_ratio.clamp(0.0, 1.0);
    let filled = (clamped * width as f64).round() as usize;
    let filled = filled.min(width);
    let empty = width.saturating_sub(filled);
    format!("[{}{}]", "█".repeat(filled), "░".repeat(empty))
}

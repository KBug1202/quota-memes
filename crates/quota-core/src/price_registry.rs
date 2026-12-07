use crate::data::{
    official_pricing_url, snapshot_models, LITELLM_PRICING_URL, MODELS_DEV_API_URL,
    OPENROUTER_MODELS_URL,
};
use crate::ipc::{build_overlay_config_slice, send_overlay_event};
use crate::models::{
    ContextPricingTier, ModelPricing, OverlayEvent, PriceDiff, PriceRates, PriceSource,
    PricingRegistryId, PricingSyncResult, PricingSyncStatus, ProviderName,
};
use crate::storage::{get_active_catalog_item, load_plugin_config, save_plugin_config};
use chrono::{DateTime, Utc};
use regex::Regex;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const PRICE_EPSILON: f64 = 1e-6;
const AUTO_SYNC_FAILURE_BACKOFF_SECS: u64 = 15 * 60;

static LAST_AUTO_SYNC_FAILURE_EPOCH: AtomicU64 = AtomicU64::new(0);

fn noise_model_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)(embedding|embed|tts|audio|speech|realtime|whisper|transcribe|image|imagen|dall-e|video|veo|sora|moderation|search|healthcare|nano-banana|omni|preview|latest|free|extended|batch|tee|nitro|floor|online|beta|202[4-9]-\d{2}-\d{2}|202[4-9]\d{4})",
        )
        .expect("valid noise model regex")
    })
}

fn litellm_regional_prefix_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"(?i)^(us|eu|jp|apac|in|au|ca|us-gov|global)\.|^(bedrock|vertex|azure|openrouter|together|fireworks|groq|perplexity|cohere|mistral)/",
        )
        .expect("valid regional prefix regex")
    })
}

fn provider_prefix_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^(anthropic|openai|google|deepseek|x-ai|xai)/").expect("valid provider regex")
    })
}

fn digit_dash_digit_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(\d)-(\d)").expect("valid digit dash regex"))
}

fn openrouter_name_prefix_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[^:]+:\s*").expect("valid name prefix regex"))
}

fn round_decimals(value: f64, decimals: i32) -> f64 {
    let factor = 10_f64.powi(decimals);
    let r = (value * factor).round() / factor;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

pub fn parse_per_million_price(raw: Option<&Value>) -> Option<f64> {
    let val = raw?;
    let numeric = match val {
        Value::Number(n) => n.as_f64()?,
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            trimmed.parse::<f64>().ok()?
        }
        _ => return None,
    };
    if !numeric.is_finite() || numeric < 0.0 {
        return None;
    }
    Some(round_decimals(numeric * 1_000_000.0, 6))
}

fn parse_direct_per_million(raw: Option<&Value>) -> Option<f64> {
    let val = raw?;
    let numeric = match val {
        Value::Number(n) => n.as_f64()?,
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            trimmed.parse::<f64>().ok()?
        }
        _ => return None,
    };
    if !numeric.is_finite() || numeric < 0.0 {
        return None;
    }
    Some(round_decimals(numeric, 6))
}

fn default_cache_read_price(provider: ProviderName, price_in: f64) -> f64 {
    let ratio = match provider {
        ProviderName::OpenAI | ProviderName::Xai => 0.25,
        _ => 0.1,
    };
    round_decimals(price_in * ratio, 4)
}

fn default_cache_write_price(provider: ProviderName, price_in: f64) -> f64 {
    match provider {
        ProviderName::Anthropic => round_decimals(price_in * 1.25, 4),
        _ => price_in,
    }
}

fn parse_models_dev_context_tier(
    cost: Option<&Value>,
    provider: ProviderName,
    base_in: f64,
    base_cw: f64,
    base_cr: f64,
) -> Option<ContextPricingTier> {
    let cost_obj = cost?.as_object()?;

    // 1. Prefer explicit `tiers` array entry with `tier.type == "context"`
    if let Some(tiers) = cost_obj.get("tiers").and_then(|v| v.as_array()) {
        for item in tiers {
            let tier_type = item
                .get("tier")
                .and_then(|t| t.get("type"))
                .and_then(|v| v.as_str());
            let threshold = item
                .get("tier")
                .and_then(|t| t.get("size"))
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|v| v.round() as u64);
            if tier_type == Some("context") {
                if let (Some(threshold_tokens), Some(t_in), Some(t_out)) = (
                    threshold,
                    parse_direct_per_million(item.get("input")),
                    parse_direct_per_million(item.get("output")),
                ) {
                    let scale = if base_in > 0.0 { t_in / base_in } else { 1.0 };
                    let t_cr = parse_direct_per_million(item.get("cache_read")).unwrap_or_else(|| {
                        if base_cr > 0.0 {
                            round_decimals(base_cr * scale, 4)
                        } else {
                            default_cache_read_price(provider, t_in)
                        }
                    });
                    let t_cw = parse_direct_per_million(item.get("cache_write")).unwrap_or_else(|| {
                        if base_cw > 0.0 {
                            round_decimals(base_cw * scale, 4)
                        } else {
                            default_cache_write_price(provider, t_in)
                        }
                    });
                    return Some(ContextPricingTier {
                        threshold_tokens,
                        price_in: t_in,
                        price_cache_write: t_cw,
                        price_cache_read: t_cr,
                        price_out: t_out,
                    });
                }
            }
        }
    }

    // 2. Fallback: `context_over_200k`
    if let Some(over) = cost_obj.get("context_over_200k") {
        if let (Some(t_in), Some(t_out)) = (
            parse_direct_per_million(over.get("input")),
            parse_direct_per_million(over.get("output")),
        ) {
            let scale = if base_in > 0.0 { t_in / base_in } else { 1.0 };
            let t_cr = parse_direct_per_million(over.get("cache_read")).unwrap_or_else(|| {
                if base_cr > 0.0 {
                    round_decimals(base_cr * scale, 4)
                } else {
                    default_cache_read_price(provider, t_in)
                }
            });
            let t_cw = parse_direct_per_million(over.get("cache_write")).unwrap_or_else(|| {
                if base_cw > 0.0 {
                    round_decimals(base_cw * scale, 4)
                } else {
                    default_cache_write_price(provider, t_in)
                }
            });
            return Some(ContextPricingTier {
                threshold_tokens: 200_000,
                price_in: t_in,
                price_cache_write: t_cw,
                price_cache_read: t_cr,
                price_out: t_out,
            });
        }
    }

    None
}

fn parse_litellm_context_tier(
    entry: &Value,
    provider: ProviderName,
    base_in: f64,
    base_cw: f64,
    base_cr: f64,
) -> Option<ContextPricingTier> {
    let t_in = parse_per_million_price(entry.get("input_cost_per_token_above_200k_tokens"))?;
    let t_out = parse_per_million_price(entry.get("output_cost_per_token_above_200k_tokens"))?;
    let scale = if base_in > 0.0 { t_in / base_in } else { 1.0 };
    let t_cr =
        parse_per_million_price(entry.get("cache_read_input_token_cost_above_200k_tokens"))
            .unwrap_or_else(|| {
                if base_cr > 0.0 {
                    round_decimals(base_cr * scale, 4)
                } else {
                    default_cache_read_price(provider, t_in)
                }
            });
    let t_cw =
        parse_per_million_price(entry.get("cache_creation_input_token_cost_above_200k_tokens"))
            .unwrap_or_else(|| {
                if base_cw > 0.0 {
                    round_decimals(base_cw * scale, 4)
                } else {
                    default_cache_write_price(provider, t_in)
                }
            });
    Some(ContextPricingTier {
        threshold_tokens: 200_000,
        price_in: t_in,
        price_cache_write: t_cw,
        price_cache_read: t_cr,
        price_out: t_out,
    })
}

pub fn canonical_key(raw_id: &str) -> String {
    let lower = raw_id.trim().to_lowercase();
    let stripped = provider_prefix_regex().replace(&lower, "");
    digit_dash_digit_regex()
        .replace_all(&stripped, "$1.$2")
        .into_owned()
}

pub fn normalize_openrouter_models(
    payload: &Value,
    base_models: &[ModelPricing],
    now_iso: &str,
) -> Vec<ModelPricing> {
    let Some(data) = payload.get("data").and_then(|d| d.as_array()) else {
        return base_models.to_vec();
    };

    let mut remote_by_id: HashMap<&str, &Value> = HashMap::new();
    let mut remote_by_canon: HashMap<String, &Value> = HashMap::new();

    for item in data {
        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
            remote_by_id.insert(id, item);
            if !id.contains(':') {
                remote_by_canon.insert(canonical_key(id), item);
            }
        }
    }

    base_models
        .iter()
        .map(|base| {
            let remote = base
                .open_router_id
                .as_deref()
                .and_then(|id| remote_by_id.get(id).copied())
                .or_else(|| remote_by_id.get(base.id.as_str()).copied())
                .or_else(|| remote_by_canon.get(&canonical_key(&base.id)).copied());

            let Some(remote) = remote else {
                return base.clone();
            };
            let Some(pricing) = remote.get("pricing").and_then(|p| p.as_object()) else {
                return base.clone();
            };

            let Some(price_in) = parse_per_million_price(pricing.get("prompt")) else {
                return base.clone();
            };
            let Some(price_out) = parse_per_million_price(pricing.get("completion")) else {
                return base.clone();
            };

            let parsed_cache_read = parse_per_million_price(pricing.get("input_cache_read"));
            let parsed_cache_write = parse_per_million_price(pricing.get("input_cache_write"));

            let context_window = remote
                .get("context_length")
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|v| v.round() as u64)
                .unwrap_or(base.context_window);

            let mut next = base.clone();
            next.price_in = price_in;
            next.price_out = price_out;
            next.price_cache_read = parsed_cache_read.unwrap_or(base.price_cache_read);
            next.price_cache_write = parsed_cache_write.unwrap_or(base.price_cache_write);
            next.context_window = context_window;
            next.source = PriceSource::OpenRouter;
            next.updated_at = now_iso.to_string();
            next
        })
        .collect()
}

pub fn discover_openrouter_models(
    payload: &Value,
    base_models: &[ModelPricing],
    now_iso: &str,
) -> (Vec<ModelPricing>, Vec<ModelPricing>) {
    let updated = normalize_openrouter_models(payload, base_models, now_iso);
    let Some(data) = payload.get("data").and_then(|d| d.as_array()) else {
        return (updated, Vec::new());
    };

    let mut existing_keys: HashSet<String> = updated.iter().map(|m| canonical_key(&m.id)).collect();
    let mut buckets: HashMap<ProviderName, Vec<(i64, ModelPricing)>> = HashMap::new();

    for raw in data {
        let Some(id) = raw.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        if id.contains(':') {
            continue;
        }
        let Some((prov_slug, slug)) = id.split_once('/') else {
            continue;
        };
        if slug.is_empty() {
            continue;
        }
        let provider = match prov_slug {
            "anthropic" => ProviderName::Anthropic,
            "openai" => ProviderName::OpenAI,
            "google" => ProviderName::Google,
            "deepseek" => ProviderName::DeepSeek,
            "x-ai" => ProviderName::Xai,
            _ => continue,
        };
        if noise_model_regex().is_match(slug) {
            continue;
        }
        let canon = canonical_key(slug);
        if existing_keys.contains(&canon) {
            continue;
        }

        let pricing = raw.get("pricing");
        let Some(price_in) = parse_per_million_price(pricing.and_then(|p| p.get("prompt"))) else {
            continue;
        };
        let Some(price_out) = parse_per_million_price(pricing.and_then(|p| p.get("completion")))
        else {
            continue;
        };
        if price_in == 0.0 && price_out == 0.0 {
            continue;
        }

        let price_cache_read =
            parse_per_million_price(pricing.and_then(|p| p.get("input_cache_read")))
                .unwrap_or_else(|| default_cache_read_price(provider, price_in));
        let price_cache_write =
            parse_per_million_price(pricing.and_then(|p| p.get("input_cache_write")))
                .unwrap_or_else(|| default_cache_write_price(provider, price_in));
        let raw_name = raw
            .get("name")
            .and_then(|v| v.as_str())
            .map(|s| {
                openrouter_name_prefix_regex()
                    .replace(s, "")
                    .trim()
                    .to_string()
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| slug.to_string());
        let ctx = raw
            .get("context_length")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|v| v.round() as u64)
            .unwrap_or(200_000);
        let created = raw.get("created").and_then(|v| v.as_i64()).unwrap_or(0);

        let model = ModelPricing {
            id: canon,
            open_router_id: Some(id.to_string()),
            name: raw_name,
            provider,
            price_in,
            price_cache_write,
            price_cache_read,
            price_out,
            context_window: ctx,
            source: PriceSource::OpenRouter,
            updated_at: now_iso.to_string(),
            official_pricing_url: official_pricing_url(provider).to_string(),
            is_custom_override: None,
            context_tier: None,
        };
        buckets.entry(provider).or_default().push((created, model));
    }

    let mut added_models = Vec::new();
    for (_prov, mut rows) in buckets {
        rows.sort_by_key(|a| std::cmp::Reverse(a.0));
        for (_, m) in rows.into_iter().take(16) {
            if existing_keys.insert(m.id.clone()) {
                added_models.push(m);
            }
        }
    }

    let mut models = Vec::with_capacity(added_models.len() + updated.len());
    models.extend(added_models.iter().cloned());
    models.extend(updated);
    (models, added_models)
}

pub fn normalize_models_dev_models(
    payload: &Value,
    base_models: &[ModelPricing],
    now_iso: &str,
    discover_new: bool,
) -> (Vec<ModelPricing>, Vec<ModelPricing>) {
    let Some(root_obj) = payload.as_object() else {
        return (base_models.to_vec(), Vec::new());
    };

    let provider_buckets: &[(&str, ProviderName, &str)] = &[
        ("google", ProviderName::Google, "google"),
        ("anthropic", ProviderName::Anthropic, "anthropic"),
        ("openai", ProviderName::OpenAI, "openai"),
        ("deepseek", ProviderName::DeepSeek, "deepseek"),
        ("xai", ProviderName::Xai, "x-ai"),
    ];

    let mut remote_by_canon: HashMap<String, &Value> = HashMap::new();
    let mut discovered_by_provider: HashMap<ProviderName, Vec<(String, ModelPricing)>> =
        HashMap::new();

    for &(key, provider, or_prefix) in provider_buckets {
        let Some(mods) = root_obj
            .get(key)
            .and_then(|v| v.get("models"))
            .and_then(|v| v.as_object())
        else {
            continue;
        };

        for (raw_key, entry) in mods {
            if !entry.is_object() {
                continue;
            }
            let canon = canonical_key(raw_key);
            remote_by_canon.entry(canon.clone()).or_insert(entry);

            if !discover_new || noise_model_regex().is_match(raw_key) {
                continue;
            }
            let cost = entry.get("cost");
            let Some(price_in) = parse_direct_per_million(cost.and_then(|c| c.get("input"))) else {
                continue;
            };
            let Some(price_out) = parse_direct_per_million(cost.and_then(|c| c.get("output")))
            else {
                continue;
            };
            if price_in == 0.0 && price_out == 0.0 {
                continue;
            }

            let price_cache_read =
                parse_direct_per_million(cost.and_then(|c| c.get("cache_read")))
                    .unwrap_or_else(|| default_cache_read_price(provider, price_in));
            let price_cache_write =
                parse_direct_per_million(cost.and_then(|c| c.get("cache_write")))
                    .unwrap_or_else(|| default_cache_write_price(provider, price_in));
            let context_tier = parse_models_dev_context_tier(
                cost,
                provider,
                price_in,
                price_cache_write,
                price_cache_read,
            );
            let ctx = entry
                .get("limit")
                .and_then(|l| l.get("context"))
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|v| v.round() as u64)
                .unwrap_or(200_000);
            let release_date = entry
                .get("release_date")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let display_name = entry
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or(raw_key.as_str())
                .to_string();

            let model = ModelPricing {
                id: canon.clone(),
                open_router_id: Some(format!("{}/{}", or_prefix, canon)),
                name: display_name,
                provider,
                price_in,
                price_cache_write,
                price_cache_read,
                price_out,
                context_window: ctx,
                source: PriceSource::ModelsDev,
                updated_at: now_iso.to_string(),
                official_pricing_url: official_pricing_url(provider).to_string(),
                is_custom_override: None,
                context_tier,
            };
            discovered_by_provider
                .entry(provider)
                .or_default()
                .push((release_date, model));
        }
    }

    let updated: Vec<ModelPricing> = base_models
        .iter()
        .map(|base| {
            let Some(entry) = remote_by_canon.get(&canonical_key(&base.id)).copied() else {
                return base.clone();
            };
            let cost = entry.get("cost");
            let Some(price_in) = parse_direct_per_million(cost.and_then(|c| c.get("input"))) else {
                return base.clone();
            };
            let Some(price_out) = parse_direct_per_million(cost.and_then(|c| c.get("output")))
            else {
                return base.clone();
            };

            let price_cache_read = parse_direct_per_million(cost.and_then(|c| c.get("cache_read")));
            let price_cache_write =
                parse_direct_per_million(cost.and_then(|c| c.get("cache_write")));
            let resolved_cache_read = price_cache_read.unwrap_or(base.price_cache_read);
            let resolved_cache_write = match price_cache_write {
                Some(cw) => cw,
                None if base.provider != ProviderName::Anthropic
                    && base.price_cache_write > price_in =>
                {
                    price_in
                }
                None => base.price_cache_write,
            };
            let parsed_tier = parse_models_dev_context_tier(
                cost,
                base.provider,
                price_in,
                resolved_cache_write,
                resolved_cache_read,
            );
            let ctx = entry
                .get("limit")
                .and_then(|l| l.get("context"))
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|v| v.round() as u64)
                .unwrap_or(base.context_window);

            let mut next = base.clone();
            next.price_in = price_in;
            next.price_out = price_out;
            next.price_cache_read = resolved_cache_read;
            next.price_cache_write = resolved_cache_write;
            next.context_window = ctx;
            if parsed_tier.is_some() {
                next.context_tier = parsed_tier;
            }
            next.source = PriceSource::ModelsDev;
            next.updated_at = now_iso.to_string();
            next
        })
        .collect();

    let mut existing_keys: HashSet<String> = updated.iter().map(|m| canonical_key(&m.id)).collect();
    let mut added_models = Vec::new();

    if discover_new {
        for (_prov, mut rows) in discovered_by_provider {
            rows.sort_by(|a, b| b.0.cmp(&a.0));
            for (_, m) in rows.into_iter().take(20) {
                if existing_keys.insert(m.id.clone()) {
                    added_models.push(m);
                }
            }
        }
    }

    let mut models = Vec::with_capacity(added_models.len() + updated.len());
    models.extend(added_models.iter().cloned());
    models.extend(updated);
    (models, added_models)
}

fn infer_provider_from_litellm(key: &str, raw_prov: Option<&str>) -> Option<ProviderName> {
    let k = key.to_lowercase();
    let p = raw_prov.unwrap_or("").to_lowercase();
    if k.starts_with("claude") || p == "anthropic" {
        return Some(ProviderName::Anthropic);
    }
    if k.starts_with("gpt-") || k.starts_with("o3") || k.starts_with("o4") || p == "openai" {
        return Some(ProviderName::OpenAI);
    }
    if k.starts_with("gemini-") || p == "gemini" {
        return Some(ProviderName::Google);
    }
    if k.starts_with("deepseek") || p == "deepseek" {
        return Some(ProviderName::DeepSeek);
    }
    if k.starts_with("grok") || p == "xai" {
        return Some(ProviderName::Xai);
    }
    None
}

pub fn discover_litellm_models(
    payload: &Value,
    base_models: &[ModelPricing],
    now_iso: &str,
) -> (Vec<ModelPricing>, Vec<ModelPricing>) {
    let Some(obj) = payload.as_object() else {
        return (base_models.to_vec(), Vec::new());
    };

    let mut remote_by_canon: HashMap<String, &Value> = HashMap::new();
    let mut discovered: Vec<ModelPricing> = Vec::new();
    let mut existing_keys: HashSet<String> =
        base_models.iter().map(|m| canonical_key(&m.id)).collect();

    for (raw_key, val) in obj {
        if !val.is_object() {
            continue;
        }
        if raw_key.contains('/') || litellm_regional_prefix_regex().is_match(raw_key) {
            continue;
        }
        let canon = canonical_key(raw_key);
        remote_by_canon.entry(canon.clone()).or_insert(val);

        if noise_model_regex().is_match(raw_key) || existing_keys.contains(&canon) {
            continue;
        }
        let raw_prov = val.get("litellm_provider").and_then(|v| v.as_str());
        let Some(provider) = infer_provider_from_litellm(raw_key, raw_prov) else {
            continue;
        };
        let Some(price_in) = parse_per_million_price(val.get("input_cost_per_token")) else {
            continue;
        };
        let Some(price_out) = parse_per_million_price(val.get("output_cost_per_token")) else {
            continue;
        };
        if price_in == 0.0 && price_out == 0.0 {
            continue;
        }

        let price_cache_read = parse_per_million_price(val.get("cache_read_input_token_cost"))
            .unwrap_or_else(|| default_cache_read_price(provider, price_in));
        let price_cache_write = parse_per_million_price(val.get("cache_creation_input_token_cost"))
            .unwrap_or_else(|| default_cache_write_price(provider, price_in));
        let context_tier = parse_litellm_context_tier(
            val,
            provider,
            price_in,
            price_cache_write,
            price_cache_read,
        );
        let ctx = val
            .get("max_input_tokens")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|v| v.round() as u64)
            .unwrap_or(200_000);

        if discovered.len() < 48 {
            existing_keys.insert(canon.clone());
            discovered.push(ModelPricing {
                id: canon,
                open_router_id: None,
                name: raw_key.clone(),
                provider,
                price_in,
                price_cache_write,
                price_cache_read,
                price_out,
                context_window: ctx,
                source: PriceSource::LiteLlmLive,
                updated_at: now_iso.to_string(),
                official_pricing_url: official_pricing_url(provider).to_string(),
                is_custom_override: None,
                context_tier,
            });
        }
    }

    let updated: Vec<ModelPricing> = base_models
        .iter()
        .map(|base| {
            let Some(entry) = remote_by_canon.get(&canonical_key(&base.id)).copied() else {
                return base.clone();
            };
            let Some(price_in) = parse_per_million_price(entry.get("input_cost_per_token")) else {
                return base.clone();
            };
            let Some(price_out) = parse_per_million_price(entry.get("output_cost_per_token"))
            else {
                return base.clone();
            };
            let price_cache_read =
                parse_per_million_price(entry.get("cache_read_input_token_cost"));
            let price_cache_write =
                parse_per_million_price(entry.get("cache_creation_input_token_cost"));
            let resolved_cache_read = price_cache_read.unwrap_or(base.price_cache_read);
            let resolved_cache_write = price_cache_write.unwrap_or(base.price_cache_write);
            let parsed_tier = parse_litellm_context_tier(
                entry,
                base.provider,
                price_in,
                resolved_cache_write,
                resolved_cache_read,
            );
            let ctx = entry
                .get("max_input_tokens")
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .map(|v| v.round() as u64)
                .unwrap_or(base.context_window);

            let mut next = base.clone();
            next.price_in = price_in;
            next.price_out = price_out;
            next.price_cache_read = resolved_cache_read;
            next.price_cache_write = resolved_cache_write;
            next.context_window = ctx;
            if parsed_tier.is_some() {
                next.context_tier = parsed_tier;
            }
            next.source = PriceSource::LiteLlmLive;
            next.updated_at = now_iso.to_string();
            next
        })
        .collect();

    let mut models = Vec::with_capacity(discovered.len() + updated.len());
    models.extend(discovered.iter().cloned());
    models.extend(updated);
    (models, discovered)
}

fn prices_differ(a: f64, b: f64) -> bool {
    (a - b).abs() > PRICE_EPSILON
}

pub fn compute_price_diffs(
    current_models: &[ModelPricing],
    candidate_models: &[ModelPricing],
) -> Vec<PriceDiff> {
    let candidate_by_id: HashMap<&str, &ModelPricing> = candidate_models
        .iter()
        .map(|m| (m.id.as_str(), m))
        .collect();
    let mut diffs = Vec::new();

    for current in current_models {
        if current.is_custom_override == Some(true) {
            continue;
        }
        let Some(candidate) = candidate_by_id.get(current.id.as_str()).copied() else {
            continue;
        };

        if prices_differ(current.price_in, candidate.price_in)
            || prices_differ(current.price_cache_write, candidate.price_cache_write)
            || prices_differ(current.price_cache_read, candidate.price_cache_read)
            || prices_differ(current.price_out, candidate.price_out)
        {
            diffs.push(PriceDiff {
                model_id: current.id.clone(),
                model_name: current.name.clone(),
                old_pricing: PriceRates {
                    price_in: current.price_in,
                    price_cache_write: current.price_cache_write,
                    price_cache_read: current.price_cache_read,
                    price_out: current.price_out,
                },
                new_pricing: PriceRates {
                    price_in: candidate.price_in,
                    price_cache_write: candidate.price_cache_write,
                    price_cache_read: candidate.price_cache_read,
                    price_out: candidate.price_out,
                },
            });
        }
    }

    diffs
}

pub fn apply_price_diffs(
    current_models: &[ModelPricing],
    diffs: &[PriceDiff],
    source: Option<PriceSource>,
    updated_at: Option<&str>,
) -> Vec<ModelPricing> {
    let diff_by_id: HashMap<&str, &PriceDiff> =
        diffs.iter().map(|d| (d.model_id.as_str(), d)).collect();
    let next_source = source.unwrap_or(PriceSource::OpenRouter);
    let next_updated_at = updated_at
        .map(|s| s.to_string())
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    current_models
        .iter()
        .map(|model| {
            if model.is_custom_override == Some(true) {
                return model.clone();
            }
            let Some(diff) = diff_by_id.get(model.id.as_str()).copied() else {
                return model.clone();
            };
            let mut next = model.clone();
            next.price_in = diff.new_pricing.price_in;
            next.price_cache_write = diff.new_pricing.price_cache_write;
            next.price_cache_read = diff.new_pricing.price_cache_read;
            next.price_out = diff.new_pricing.price_out;
            next.source = next_source;
            next.updated_at = next_updated_at.clone();
            next
        })
        .collect()
}

fn build_offline_fallback_models(current_models: &[ModelPricing]) -> Vec<ModelPricing> {
    let current_by_id: HashMap<&str, &ModelPricing> =
        current_models.iter().map(|m| (m.id.as_str(), m)).collect();
    let snaps = snapshot_models();
    let snapshot_ids: HashSet<String> = snaps.iter().map(|m| m.id.clone()).collect();

    let mut merged: Vec<ModelPricing> = snaps
        .into_iter()
        .map(|snap| {
            if let Some(existing) = current_by_id.get(snap.id.as_str()) {
                if existing.is_custom_override == Some(true) {
                    return (*existing).clone();
                }
            }
            snap
        })
        .collect();

    for current in current_models {
        if !snapshot_ids.contains(&current.id) {
            merged.push(current.clone());
        }
    }

    merged
}

fn default_http_fetch_json(url: &str, timeout_ms: u64) -> Result<Value, String> {
    let resp = ureq::get(url)
        .timeout(Duration::from_millis(timeout_ms))
        .set("Accept", "application/json")
        .call()
        .map_err(|e| e.to_string())?;
    resp.into_json::<Value>().map_err(|e| e.to_string())
}

pub type PriceJsonFetcher<'a> = &'a dyn Fn(&str, u64) -> Result<Value, String>;

pub struct SyncOptions<'a> {
    pub locked: bool,
    pub offline_only: bool,
    pub source: PricingRegistryId,
    pub discover_new: bool,
    pub apply_immediately: bool,
    pub timeout_ms: u64,
    pub now_iso: Option<String>,
    pub fetcher: Option<PriceJsonFetcher<'a>>,
}

impl<'a> Default for SyncOptions<'a> {
    fn default() -> Self {
        Self {
            locked: false,
            offline_only: false,
            source: PricingRegistryId::OpenRouter,
            discover_new: false,
            apply_immediately: false,
            timeout_ms: 10_000,
            now_iso: None,
            fetcher: None,
        }
    }
}

pub fn sync_model_prices(
    current_models: &[ModelPricing],
    options: &SyncOptions<'_>,
) -> PricingSyncResult {
    let synced_at = options
        .now_iso
        .clone()
        .unwrap_or_else(|| Utc::now().to_rfc3339());

    // Offline check first
    if options.offline_only {
        return PricingSyncResult {
            status: PricingSyncStatus::Locked,
            models: current_models.to_vec(),
            diffs: Vec::new(),
            added_models: Vec::new(),
            source_used: None,
            synced_at,
            error_message: Some("offline-manual-mode".to_string()),
        };
    }

    // Locked check second
    if options.locked {
        return PricingSyncResult {
            status: PricingSyncStatus::Locked,
            models: current_models.to_vec(),
            diffs: Vec::new(),
            added_models: Vec::new(),
            source_used: None,
            synced_at,
            error_message: None,
        };
    }

    let attempt_order: &[PricingRegistryId] = match options.source {
        PricingRegistryId::Auto => &[
            PricingRegistryId::ModelsDev,
            PricingRegistryId::OpenRouter,
            PricingRegistryId::LiteLlm,
        ],
        PricingRegistryId::ModelsDev => &[PricingRegistryId::ModelsDev],
        PricingRegistryId::OpenRouter => &[PricingRegistryId::OpenRouter],
        PricingRegistryId::LiteLlm => &[PricingRegistryId::LiteLlm],
    };

    let mut last_error = "Network error".to_string();

    for &target in attempt_order {
        let fetch_res = |url: &str| -> Result<Value, String> {
            if let Some(f) = options.fetcher {
                f(url, options.timeout_ms)
            } else {
                default_http_fetch_json(url, options.timeout_ms)
            }
        };

        let attempt: Result<(Vec<ModelPricing>, Vec<ModelPricing>, PriceSource), String> =
            match target {
                PricingRegistryId::ModelsDev => fetch_res(MODELS_DEV_API_URL).map(|payload| {
                    let (models, added) = normalize_models_dev_models(
                        &payload,
                        current_models,
                        &synced_at,
                        options.discover_new,
                    );
                    (models, added, PriceSource::ModelsDev)
                }),
                PricingRegistryId::LiteLlm => fetch_res(LITELLM_PRICING_URL).map(|payload| {
                    let (mut models, added_all) =
                        discover_litellm_models(&payload, current_models, &synced_at);
                    let added = if options.discover_new {
                        added_all
                    } else {
                        let current_ids: HashSet<&str> =
                            current_models.iter().map(|m| m.id.as_str()).collect();
                        models.retain(|m| current_ids.contains(m.id.as_str()));
                        Vec::new()
                    };
                    (models, added, PriceSource::LiteLlmLive)
                }),
                PricingRegistryId::OpenRouter | PricingRegistryId::Auto => {
                    fetch_res(OPENROUTER_MODELS_URL).and_then(|payload| {
                        if !payload.get("data").map(|d| d.is_array()).unwrap_or(false) {
                            return Err("Invalid OpenRouter payload".to_string());
                        }
                        if options.discover_new {
                            let (models, added) =
                                discover_openrouter_models(&payload, current_models, &synced_at);
                            Ok((models, added, PriceSource::OpenRouter))
                        } else {
                            let models =
                                normalize_openrouter_models(&payload, current_models, &synced_at);
                            Ok((models, Vec::new(), PriceSource::OpenRouter))
                        }
                    })
                }
            };

        match attempt {
            Ok((candidate_models, added_models, source_used)) => {
                let diffs = compute_price_diffs(current_models, &candidate_models);

                if options.apply_immediately {
                    let pre_updated: Vec<ModelPricing> = current_models
                        .iter()
                        .map(|m| {
                            if m.is_custom_override == Some(true) {
                                return m.clone();
                            }
                            if let Some(matched) = candidate_models.iter().find(|c| c.id == m.id) {
                                let mut next = m.clone();
                                next.context_window = matched.context_window;
                                if matched.context_tier.is_some() {
                                    next.context_tier = matched.context_tier.clone();
                                }
                                next.source = source_used;
                                next.updated_at = synced_at.clone();
                                return next;
                            }
                            m.clone()
                        })
                        .collect();
                    let applied_existing = apply_price_diffs(
                        &pre_updated,
                        &diffs,
                        Some(source_used),
                        Some(&synced_at),
                    );
                    let mut models = Vec::with_capacity(added_models.len() + applied_existing.len());
                    models.extend(added_models.iter().cloned());
                    models.extend(applied_existing);
                    return PricingSyncResult {
                        status: PricingSyncStatus::Synced,
                        models,
                        diffs,
                        added_models,
                        source_used: Some(source_used),
                        synced_at,
                        error_message: None,
                    };
                }

                if !diffs.is_empty() {
                    return PricingSyncResult {
                        status: PricingSyncStatus::Synced,
                        models: current_models.to_vec(),
                        diffs,
                        added_models,
                        source_used: Some(source_used),
                        synced_at,
                        error_message: None,
                    };
                }

                let preserved: Vec<ModelPricing> = candidate_models
                    .into_iter()
                    .map(|cand| {
                        if let Some(prev) = current_models.iter().find(|m| m.id == cand.id) {
                            if prev.is_custom_override == Some(true) {
                                return prev.clone();
                            }
                        }
                        cand
                    })
                    .collect();

                return PricingSyncResult {
                    status: PricingSyncStatus::Synced,
                    models: preserved,
                    diffs: Vec::new(),
                    added_models,
                    source_used: Some(source_used),
                    synced_at,
                    error_message: None,
                };
            }
            Err(err) => {
                last_error = err;
            }
        }
    }

    PricingSyncResult {
        status: PricingSyncStatus::OfflineFallback,
        models: build_offline_fallback_models(current_models),
        diffs: Vec::new(),
        added_models: Vec::new(),
        source_used: None,
        synced_at,
        error_message: Some(last_error),
    }
}

#[derive(Debug, Clone, Default)]
pub struct ManualPricePatch {
    pub price_in: Option<f64>,
    pub price_cache_write: Option<f64>,
    pub price_cache_read: Option<f64>,
    pub price_out: Option<f64>,
}

pub fn apply_manual_price_override(model: &ModelPricing, patch: &ManualPricePatch) -> ModelPricing {
    let pick = |next_val: Option<f64>, fallback: f64| -> f64 {
        match next_val {
            Some(v) if v.is_finite() && v >= 0.0 => v,
            _ => fallback,
        }
    };
    let mut next = model.clone();
    next.price_in = pick(patch.price_in, model.price_in);
    next.price_cache_write = pick(patch.price_cache_write, model.price_cache_write);
    next.price_cache_read = pick(patch.price_cache_read, model.price_cache_read);
    next.price_out = pick(patch.price_out, model.price_out);
    next.context_tier = None;
    next.source = PriceSource::Custom;
    next.is_custom_override = Some(true);
    next.updated_at = Utc::now().to_rfc3339();
    next
}

pub fn reset_model_price_override(
    model_id: &str,
    reference_models: &[ModelPricing],
    current_models: &[ModelPricing],
) -> Vec<ModelPricing> {
    let ref_by_id: HashMap<&str, &ModelPricing> = reference_models
        .iter()
        .map(|m| (m.id.as_str(), m))
        .collect();

    current_models
        .iter()
        .map(|model| {
            if model.id != model_id {
                return model.clone();
            }
            let mut next = model.clone();
            if let Some(reference) = ref_by_id.get(model_id).copied() {
                next.price_in = reference.price_in;
                next.price_cache_write = reference.price_cache_write;
                next.price_cache_read = reference.price_cache_read;
                next.price_out = reference.price_out;
                next.context_tier = reference.context_tier.clone();
                next.source = reference.source;
                next.updated_at = reference.updated_at.clone();
            }
            next.is_custom_override = Some(false);
            next
        })
        .collect()
}

fn current_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Automatic background pricing sync with offline/lock/interval/failure-backoff guards.
pub fn maybe_auto_sync_pricing(data_dir: &Path, force: bool) -> Option<PricingSyncResult> {
    maybe_auto_sync_pricing_with_fetcher(data_dir, force, None, true)
}

pub fn maybe_auto_sync_pricing_with_fetcher(
    data_dir: &Path,
    force: bool,
    fetcher: Option<PriceJsonFetcher<'_>>,
    broadcast_ipc: bool,
) -> Option<PricingSyncResult> {
    let mut config = load_plugin_config(data_dir);
    if config.offline_manual_pricing || config.pricing_locked || (!force && !config.auto_pricing_sync) {
        return None;
    }

    let now_epoch = current_epoch_secs();
    if !force {
        if let Ok(last_dt) = DateTime::parse_from_rfc3339(&config.last_pricing_sync_at) {
            let elapsed_secs = (Utc::now() - last_dt.with_timezone(&Utc)).num_seconds();
            let interval_secs = (config.pricing_sync_interval_minutes.clamp(15, 10_080) * 60) as i64;
            if elapsed_secs >= 0 && elapsed_secs < interval_secs {
                return None;
            }
        }
        let last_fail = LAST_AUTO_SYNC_FAILURE_EPOCH.load(Ordering::Relaxed);
        if last_fail > 0 && now_epoch.saturating_sub(last_fail) < AUTO_SYNC_FAILURE_BACKOFF_SECS {
            return None;
        }
    }

    let res = sync_model_prices(
        &config.pricing_models,
        &SyncOptions {
            locked: false,
            offline_only: false,
            source: config.pricing_source_id,
            discover_new: true,
            apply_immediately: true,
            timeout_ms: 10_000,
            now_iso: None,
            fetcher,
        },
    );

    if res.status == PricingSyncStatus::Synced {
        LAST_AUTO_SYNC_FAILURE_EPOCH.store(0, Ordering::Relaxed);
        config.pricing_models = res.models.clone();
        config.last_pricing_sync_at = res.synced_at.clone();
        if let Some(src) = res.source_used {
            config.last_pricing_source = src;
        }
        let _ = save_plugin_config(&config, data_dir);

        if broadcast_ipc {
            let active_item = get_active_catalog_item(&config, data_dir);
            let slice = build_overlay_config_slice(&config);
            if let Ok(cfg_val) = serde_json::to_value(&slice) {
                let ev = OverlayEvent::ConfigUpdated {
                    config: cfg_val,
                    item: active_item,
                    custom_items: None,
                    state: None,
                };
                let _ = send_overlay_event(&ev, None, 150);
            }
        }
    } else if res.status == PricingSyncStatus::OfflineFallback {
        LAST_AUTO_SYNC_FAILURE_EPOCH.store(now_epoch, Ordering::Relaxed);
    }

    Some(res)
}

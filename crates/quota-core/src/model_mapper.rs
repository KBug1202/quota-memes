use crate::data::snapshot_models;
use crate::models::{
    ModelMatchType, ModelPricing, ModelPricingResolution, ModelRateOverride, PriceSource,
    ProviderName,
};
use chrono::Utc;
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub fn normalize_cli_model_id(raw_model_id: &str) -> String {
    let lower = raw_model_id.trim().to_lowercase();
    lower.strip_prefix("models/").unwrap_or(&lower).to_string()
}

fn find_model_by_id(models: &[ModelPricing], id: &str) -> Option<ModelPricing> {
    if let Some(m) = models.iter().find(|m| m.id == id) {
        return Some(m.clone());
    }
    snapshot_models().into_iter().find(|m| m.id == id)
}

struct FamilyRule {
    pattern: Regex,
    target_model_id: &'static str,
}

fn family_rules() -> &'static [FamilyRule] {
    static RULES: OnceLock<Vec<FamilyRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        let raw_rules: &[(&str, &'static str)] = &[
            // Google / Antigravity Gemini 4 & 3.8 flagships (exact 2026 models first!)
            (r"(?i)^gemini-4-neon", "gemini-4-neon"),
            (r"(?i)^gemini-pro-orchestrator", "gemini-4-neon"),
            (r"(?i)^gemini-4-carbon", "gemini-4-carbon"),
            (r"(?i)^gemini-4-hydrogen", "gemini-4-hydrogen"),
            (r"(?i)^gemini-4-argon", "gemini-4-argon"),
            (r"(?i)^gemini-3\.8-flash", "gemini-3.8-flash"),
            (r"(?i)gemini.*flash", "gemini-2.5-flash"),
            (r"(?i)gemini.*pro", "gemini-2.5-pro"),
            // Anthropic / Claude 5.x flagships (before legacy Claude 4 fallback)
            (r"(?i)(^|[/-])claude.*fable", "claude-fable-5.2"),
            (r"(?i)(^|[/-])claude.*mythos", "claude-mythos-5.2"),
            (r"(?i)(^|[/-])claude.*opus.*5[-.]5", "claude-opus-5.5"),
            (r"(?i)(^|[/-])claude.*sonnet.*5[-.]5", "claude-sonnet-5.5"),
            (r"(?i)(^|[/-])claude.*haiku.*5[-.]5", "claude-haiku-5.5"),
            (r"(?i)(^|[/-])claude.*opus.*5([-.]|$)", "claude-opus-5"),
            (r"(?i)(^|[/-])claude.*opus", "claude-opus-4"),
            (r"(?i)(^|[/-])claude.*sonnet", "claude-sonnet-4"),
            (r"(?i)(^|[/-])claude.*haiku", "claude-3-5-haiku"),
            (r"(?i)(^|[/-])opus", "claude-opus-5.5"),
            (r"(?i)(^|[/-])sonnet", "claude-sonnet-5.5"),
            (r"(?i)(^|[/-])haiku", "claude-haiku-5.5"),
            // OpenAI GPT-6 & GPT-5 flagships
            (r"(?i)(^|[/-])gpt-6\.2-astra", "gpt-6.2-astra"),
            (r"(?i)(^|[/-])gpt-6\.2-sol", "gpt-6.2-sol"),
            (r"(?i)(^|[/-])gpt-6\.1-terra", "gpt-6.1-terra"),
            (r"(?i)(^|[/-])gpt-6-luna", "gpt-6-luna-pro"),
            (r"(?i)(^|[/-])gpt-5\.6-cyber", "gpt-5.6-cyber"),
            (r"(?i)(^|[/-])gpt-5", "gpt-5.4"),
            (r"(?i)(^|[/-])gpt-4o", "gpt-4o"),
            (r"(?i)(^|[/-])gpt-4\.1", "gpt-4.1"),
            (r"(?i)(^|[/-])o4-mini", "o4-mini"),
            (r"(?i)(^|[/-])o3([-.]|$)", "o3"),
            // DeepSeek V4 & legacy
            (r"(?i)deepseek.*v4.*flash", "deepseek-v4-flash"),
            (r"(?i)deepseek.*v4", "deepseek-v4-pro"),
            (r"(?i)deepseek.*(r1|reasoner)", "deepseek-reasoner"),
            (r"(?i)deepseek", "deepseek-chat"),
            // xAI Grok 4
            (r"(?i)grok-4", "grok-4.7"),
        ];
        raw_rules
            .iter()
            .map(|(pat, target)| FamilyRule {
                pattern: Regex::new(pat).expect("valid family regex"),
                target_model_id: target,
            })
            .collect()
    })
}

pub fn format_model_pricing_badge(resolution: &ModelPricingResolution) -> String {
    match resolution.match_type {
        ModelMatchType::CustomOverride => "Tùy chỉnh".to_string(),
        ModelMatchType::Exact => match resolution.pricing.source {
            PriceSource::ModelsDev => "models.dev".to_string(),
            PriceSource::OpenRouter => "OpenRouter".to_string(),
            PriceSource::LiteLlmLive => "LiteLLM Live".to_string(),
            _ => "Snapshot Chuẩn".to_string(),
        },
        ModelMatchType::FamilyMapped => format!("Ước tính ánh xạ · {}", resolution.pricing.name),
        ModelMatchType::Fallback => "Mặc định tạm tính".to_string(),
    }
}

pub fn resolve_cli_model_pricing(
    raw_model_id: &str,
    models: &[ModelPricing],
    overrides: &BTreeMap<String, ModelRateOverride>,
) -> ModelPricingResolution {
    let trimmed = raw_model_id.trim();
    let safe_raw = if trimmed.is_empty() {
        "unknown-model"
    } else {
        trimmed
    };
    let normalized = normalize_cli_model_id(safe_raw);
    let fallback_snapshot = snapshot_models();
    let catalog: &[ModelPricing] = if models.is_empty() {
        &fallback_snapshot
    } else {
        models
    };

    // 1. User manual per-model override (exact raw or normalized key)
    if let Some(override_entry) = overrides.get(safe_raw).or_else(|| overrides.get(&normalized)) {
        let base = find_model_by_id(catalog, "gemini-2.5-pro")
            .unwrap_or_else(|| fallback_snapshot[0].clone());
        let pricing = ModelPricing {
            id: normalized.clone(),
            name: override_entry
                .name
                .clone()
                .unwrap_or_else(|| safe_raw.to_string()),
            provider: ProviderName::Custom,
            price_in: override_entry.price_in,
            price_cache_write: override_entry.price_cache_write,
            price_cache_read: override_entry.price_cache_read,
            price_out: override_entry.price_out,
            source: PriceSource::Custom,
            is_custom_override: Some(true),
            updated_at: override_entry
                .updated_at
                .clone()
                .unwrap_or_else(|| Utc::now().to_rfc3339()),
            ..base
        };
        return ModelPricingResolution {
            matched_model_id: pricing.id.clone(),
            pricing,
            raw_model_id: safe_raw.to_string(),
            match_type: ModelMatchType::CustomOverride,
            provenance_label: "Tùy chỉnh".to_string(),
        };
    }

    // 2. Exact match on id, openRouterId, or openRouterId suffix
    if let Some(exact) = catalog.iter().find(|m| {
        let m_id = normalize_cli_model_id(&m.id);
        let or_id = m
            .open_router_id
            .as_deref()
            .map(normalize_cli_model_id)
            .unwrap_or_default();
        let or_suffix = if let Some((_, rest)) = or_id.split_once('/') {
            rest.to_string()
        } else {
            or_id.clone()
        };
        normalized == m_id
            || (!or_id.is_empty() && normalized == or_id)
            || (!or_suffix.is_empty() && normalized == or_suffix)
    }) {
        let match_type = if exact.is_custom_override == Some(true) {
            ModelMatchType::CustomOverride
        } else {
            ModelMatchType::Exact
        };
        let mut res = ModelPricingResolution {
            pricing: exact.clone(),
            raw_model_id: safe_raw.to_string(),
            match_type,
            matched_model_id: exact.id.clone(),
            provenance_label: String::new(),
        };
        res.provenance_label = format_model_pricing_badge(&res);
        return res;
    }

    // 3. Smart family mapping
    for rule in family_rules() {
        if rule.pattern.is_match(&normalized) {
            if let Some(target) = find_model_by_id(catalog, rule.target_model_id) {
                let mut res = ModelPricingResolution {
                    matched_model_id: target.id.clone(),
                    pricing: target,
                    raw_model_id: safe_raw.to_string(),
                    match_type: ModelMatchType::FamilyMapped,
                    provenance_label: String::new(),
                };
                res.provenance_label = format_model_pricing_badge(&res);
                return res;
            }
        }
    }

    // 4. Safe fallback
    let fallback_model = find_model_by_id(catalog, "gemini-2.5-pro")
        .or_else(|| catalog.first().cloned())
        .unwrap_or_else(|| fallback_snapshot[0].clone());
    ModelPricingResolution {
        matched_model_id: fallback_model.id.clone(),
        pricing: fallback_model,
        raw_model_id: safe_raw.to_string(),
        match_type: ModelMatchType::Fallback,
        provenance_label: "Mặc định tạm tính".to_string(),
    }
}

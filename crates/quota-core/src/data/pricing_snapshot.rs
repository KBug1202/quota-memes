use crate::models::{ModelPricing, PriceSource, ProviderName};

pub const MODELS_DEV_API_URL: &str = "https://models.dev/api.json";
pub const OPENROUTER_MODELS_URL: &str = "https://openrouter.ai/api/v1/models";
pub const LITELLM_PRICING_URL: &str =
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

pub const SNAPSHOT_UPDATED_AT: &str = "2026-12-06T00:00:00.000Z";

pub fn official_pricing_url(provider: ProviderName) -> &'static str {
    match provider {
        ProviderName::Anthropic => "https://www.anthropic.com/pricing#anthropic-api",
        ProviderName::OpenAI => "https://openai.com/api/pricing/",
        ProviderName::Google => "https://ai.google.dev/gemini-api/docs/pricing",
        ProviderName::DeepSeek => "https://api-docs.deepseek.com/quick_start/pricing",
        ProviderName::Xai => "https://docs.x.ai/docs/models",
        ProviderName::Custom => "",
    }
}

#[allow(clippy::too_many_arguments)]
fn model(
    id: &str,
    open_router_id: &str,
    name: &str,
    provider: ProviderName,
    price_in: f64,
    price_cache_write: f64,
    price_cache_read: f64,
    price_out: f64,
    context_window: u64,
) -> ModelPricing {
    ModelPricing {
        id: id.to_string(),
        open_router_id: Some(open_router_id.to_string()),
        name: name.to_string(),
        provider,
        price_in,
        price_cache_write,
        price_cache_read,
        price_out,
        context_window,
        source: PriceSource::LiteLlmSnapshot,
        updated_at: SNAPSHOT_UPDATED_AT.to_string(),
        official_pricing_url: official_pricing_url(provider).to_string(),
        is_custom_override: None,
    }
}

/// Exact 32 flagship + legacy models matching `src/data/pricingSnapshot.ts`.
pub fn snapshot_models() -> Vec<ModelPricing> {
    vec![
        // --- Google Gemini 4 & 3.8 (2026 Flagships) ---
        model("gemini-4-neon", "google/gemini-4-neon", "Gemini 4 Neon", ProviderName::Google, 3.0, 0.0833, 0.15, 15.0, 1_048_576),
        model("gemini-4-carbon", "google/gemini-4-carbon", "Gemini 4 Carbon", ProviderName::Google, 4.0, 0.375, 0.2, 20.0, 1_048_576),
        model("gemini-4-hydrogen", "google/gemini-4-hydrogen", "Gemini 4 Hydrogen", ProviderName::Google, 1.5, 0.0833, 0.075, 7.5, 1_048_576),
        model("gemini-4-argon", "google/gemini-4-argon", "Gemini 4 Argon", ProviderName::Google, 4.0, 0.375, 0.2, 20.0, 1_048_576),
        model("gemini-3.8-flash", "google/gemini-3.8-flash", "Gemini 3.8 Flash", ProviderName::Google, 0.75, 0.0417, 0.075, 3.75, 1_048_576),
        // --- Anthropic Claude 5.x (2026 Flagships) ---
        model("claude-fable-5.2", "anthropic/claude-fable-5.2", "Claude Fable 5.2", ProviderName::Anthropic, 8.0, 10.0, 0.2, 40.0, 1_000_000),
        model("claude-mythos-5.2", "anthropic/claude-mythos-5.2", "Claude Mythos 5.2", ProviderName::Anthropic, 8.0, 10.0, 0.2, 40.0, 1_000_000),
        model("claude-opus-5.5", "anthropic/claude-opus-5.5", "Claude Opus 5.5", ProviderName::Anthropic, 4.0, 5.0, 0.2, 20.0, 1_000_000),
        model("claude-sonnet-5.5", "anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5", ProviderName::Anthropic, 2.0, 2.5, 0.1, 10.0, 1_000_000),
        model("claude-haiku-5.5", "anthropic/claude-haiku-5.5", "Claude Haiku 5.5", ProviderName::Anthropic, 0.1, 0.125, 0.01, 0.5, 1_000_000),
        model("claude-opus-5", "anthropic/claude-opus-5", "Claude Opus 5", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 1_000_000),
        // --- OpenAI GPT-6 & GPT-5 (2026 Flagships) ---
        model("gpt-6.2-astra", "openai/gpt-6.2-astra", "GPT-6.2 Astra", ProviderName::OpenAI, 8.0, 10.0, 0.4, 40.0, 1_050_000),
        model("gpt-6.2-sol", "openai/gpt-6.2-sol", "GPT-6.2 Sol", ProviderName::OpenAI, 2.0, 2.5, 0.1, 10.0, 1_050_000),
        model("gpt-6.1-terra", "openai/gpt-6.1-terra", "GPT-6.1 Terra", ProviderName::OpenAI, 1.0, 1.25, 0.05, 5.0, 1_050_000),
        model("gpt-6-luna-pro", "openai/gpt-6-luna-pro", "GPT-6 Luna Pro", ProviderName::OpenAI, 0.1, 0.125, 0.01, 0.5, 1_050_000),
        model("gpt-5.6-cyber", "openai/gpt-5.6-cyber", "GPT-5.6 Cyber", ProviderName::OpenAI, 12.5, 15.625, 1.25, 75.0, 400_000),
        model("gpt-5.4", "openai/gpt-5.4", "GPT-5.4", ProviderName::OpenAI, 2.5, 2.5, 0.25, 15.0, 1_050_000),
        // --- DeepSeek V4 (2026 Flagships) ---
        model("deepseek-v4-pro", "deepseek/deepseek-v4-pro", "DeepSeek V4 Pro", ProviderName::DeepSeek, 0.66, 0.66, 0.022, 1.98, 1_048_576),
        model("deepseek-v4-flash", "deepseek/deepseek-v4-flash", "DeepSeek V4 Flash", ProviderName::DeepSeek, 0.15, 0.15, 0.003, 0.6, 1_048_576),
        // --- xAI Grok 4 (2026 Flagships) ---
        model("grok-4.7", "x-ai/grok-4.7", "Grok 4.7", ProviderName::Xai, 2.0, 2.0, 0.5, 6.0, 500_000),
        model("grok-4.6", "x-ai/grok-4.6", "Grok 4.6", ProviderName::Xai, 2.0, 2.0, 0.5, 6.0, 500_000),
        // --- Legacy Models (retained for backward compatibility) ---
        model("claude-sonnet-4", "anthropic/claude-sonnet-4", "Claude Sonnet 4", ProviderName::Anthropic, 3.0, 3.75, 0.3, 15.0, 200_000),
        model("claude-opus-4", "anthropic/claude-opus-4", "Claude Opus 4", ProviderName::Anthropic, 15.0, 18.75, 1.5, 75.0, 200_000),
        model("claude-3-5-haiku", "anthropic/claude-3.5-haiku", "Claude 3.5 Haiku", ProviderName::Anthropic, 0.8, 1.0, 0.08, 4.0, 200_000),
        model("gpt-4o", "openai/gpt-4o", "GPT-4o", ProviderName::OpenAI, 2.5, 2.5, 1.25, 10.0, 128_000),
        model("gpt-4.1", "openai/gpt-4.1", "GPT-4.1", ProviderName::OpenAI, 2.0, 2.0, 0.5, 8.0, 1_000_000),
        model("o3", "openai/o3", "OpenAI o3", ProviderName::OpenAI, 2.0, 2.0, 0.5, 8.0, 200_000),
        model("o4-mini", "openai/o4-mini", "OpenAI o4-mini", ProviderName::OpenAI, 1.1, 1.1, 0.275, 4.4, 200_000),
        model("gemini-2.5-pro", "google/gemini-2.5-pro", "Gemini 2.5 Pro", ProviderName::Google, 1.25, 1.25, 0.3125, 10.0, 1_000_000),
        model("gemini-2.5-flash", "google/gemini-2.5-flash", "Gemini 2.5 Flash", ProviderName::Google, 0.15, 0.15, 0.0375, 0.6, 1_000_000),
        model("deepseek-chat", "deepseek/deepseek-chat", "DeepSeek V3 (Chat)", ProviderName::DeepSeek, 0.27, 0.27, 0.07, 1.1, 128_000),
        model("deepseek-reasoner", "deepseek/deepseek-reasoner", "DeepSeek R1 (Reasoner)", ProviderName::DeepSeek, 0.55, 0.55, 0.14, 2.19, 128_000),
    ]
}

pub fn clone_snapshot_models() -> Vec<ModelPricing> {
    snapshot_models()
}

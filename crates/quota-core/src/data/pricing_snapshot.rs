use crate::models::{ContextPricingTier, ModelPricing, PriceSource, ProviderName};

pub const MODELS_DEV_API_URL: &str = "https://models.dev/api.json";
pub const OPENROUTER_MODELS_URL: &str = "https://openrouter.ai/api/v1/models";
pub const LITELLM_PRICING_URL: &str =
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

pub const SNAPSHOT_UPDATED_AT: &str = "2026-12-07T00:00:00.000Z";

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
        context_tier: None,
    }
}

fn with_tier(
    mut m: ModelPricing,
    threshold_tokens: u64,
    price_in: f64,
    price_cache_write: f64,
    price_cache_read: f64,
    price_out: f64,
) -> ModelPricing {
    m.context_tier = Some(ContextPricingTier {
        threshold_tokens,
        price_in,
        price_cache_write,
        price_cache_read,
        price_out,
    });
    m
}

/// Exact 64 flagship + active + legacy models matching `src/data/pricingSnapshot.ts`,
/// cross-verified against live `models.dev`, `OpenRouter`, and `BerriAI/LiteLLM` registries.
pub fn snapshot_models() -> Vec<ModelPricing> {
    vec![
        // --- Google Gemini 4, 3.x & 2.5 (14 models) ---
        model("gemini-4-neon", "google/gemini-4-neon", "Gemini 4 Neon", ProviderName::Google, 3.0, 0.0833, 0.15, 15.0, 1_048_576),
        model("gemini-4-carbon", "google/gemini-4-carbon", "Gemini 4 Carbon", ProviderName::Google, 4.0, 0.375, 0.2, 20.0, 1_048_576),
        model("gemini-4-hydrogen", "google/gemini-4-hydrogen", "Gemini 4 Hydrogen", ProviderName::Google, 1.5, 0.0833, 0.075, 7.5, 1_048_576),
        model("gemini-4-argon", "google/gemini-4-argon", "Gemini 4 Argon", ProviderName::Google, 4.0, 0.375, 0.2, 20.0, 1_048_576),
        model("gemini-3.8-flash", "google/gemini-3.8-flash", "Gemini 3.8 Flash", ProviderName::Google, 0.75, 0.0417, 0.075, 3.75, 1_048_576),
        model("gemini-3.7-flash", "google/gemini-3.7-flash", "Gemini 3.7 Flash", ProviderName::Google, 0.75, 0.75, 0.075, 3.75, 1_048_576),
        model("gemini-3.6-flash", "google/gemini-3.6-flash", "Gemini 3.6 Flash", ProviderName::Google, 0.75, 0.75, 0.075, 3.75, 1_048_576),
        model("gemini-3.5-flash", "google/gemini-3.5-flash", "Gemini 3.5 Flash", ProviderName::Google, 1.5, 1.5, 0.15, 9.0, 1_048_576),
        model("gemini-3.5-flash-lite", "google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", ProviderName::Google, 0.3, 0.3, 0.03, 2.5, 1_048_576),
        with_tier(
            model("gemini-3.1-pro-preview", "google/gemini-3.1-pro-preview", "Gemini 3.1 Pro", ProviderName::Google, 2.0, 2.0, 0.2, 12.0, 1_048_576),
            200_000, 4.0, 4.0, 0.4, 18.0,
        ),
        model("gemini-3-flash-preview", "google/gemini-3-flash-preview", "Gemini 3 Flash", ProviderName::Google, 0.5, 0.5, 0.05, 3.0, 1_048_576),
        with_tier(
            model("gemini-2.5-pro", "google/gemini-2.5-pro", "Gemini 2.5 Pro", ProviderName::Google, 1.25, 1.25, 0.125, 10.0, 1_048_576),
            200_000, 2.5, 2.5, 0.25, 15.0,
        ),
        model("gemini-2.5-flash", "google/gemini-2.5-flash", "Gemini 2.5 Flash", ProviderName::Google, 0.3, 0.3, 0.03, 2.5, 1_048_576),
        model("gemini-2.5-flash-lite", "google/gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", ProviderName::Google, 0.1, 0.1, 0.01, 0.4, 1_048_576),
        // --- Anthropic Claude 5.x & 4.x (18 models) ---
        model("claude-fable-5.2", "anthropic/claude-fable-5.2", "Claude Fable 5.2", ProviderName::Anthropic, 8.0, 10.0, 0.2, 40.0, 1_000_000),
        model("claude-mythos-5.2", "anthropic/claude-mythos-5.2", "Claude Mythos 5.2", ProviderName::Anthropic, 8.0, 10.0, 0.2, 40.0, 1_000_000),
        model("claude-fable-5.1", "anthropic/claude-fable-5.1", "Claude Fable 5.1", ProviderName::Anthropic, 10.0, 12.5, 0.25, 50.0, 1_000_000),
        model("claude-fable-5", "anthropic/claude-fable-5", "Claude Fable 5", ProviderName::Anthropic, 10.0, 12.5, 1.0, 50.0, 1_000_000),
        model("claude-opus-5.5", "anthropic/claude-opus-5.5", "Claude Opus 5.5", ProviderName::Anthropic, 4.0, 5.0, 0.2, 20.0, 1_000_000),
        model("claude-sonnet-5.5", "anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5", ProviderName::Anthropic, 2.0, 2.5, 0.1, 10.0, 1_000_000),
        with_tier(
            model("claude-haiku-5.5", "anthropic/claude-haiku-5.5", "Claude Haiku 5.5", ProviderName::Anthropic, 0.1, 0.125, 0.01, 0.5, 1_000_000),
            100_000, 0.5, 0.625, 0.05, 2.5,
        ),
        model("claude-opus-5", "anthropic/claude-opus-5", "Claude Opus 5", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 1_000_000),
        model("claude-sonnet-5", "anthropic/claude-sonnet-5", "Claude Sonnet 5", ProviderName::Anthropic, 2.0, 2.5, 0.2, 10.0, 1_000_000),
        model("claude-opus-4.8", "anthropic/claude-opus-4.8", "Claude Opus 4.8", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 1_000_000),
        model("claude-opus-4.7", "anthropic/claude-opus-4.7", "Claude Opus 4.7", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 1_000_000),
        model("claude-opus-4.6", "anthropic/claude-opus-4.6", "Claude Opus 4.6", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 1_000_000),
        model("claude-sonnet-4.6", "anthropic/claude-sonnet-4.6", "Claude Sonnet 4.6", ProviderName::Anthropic, 3.0, 3.75, 0.3, 15.0, 1_000_000),
        model("claude-opus-4.5", "anthropic/claude-opus-4.5", "Claude Opus 4.5", ProviderName::Anthropic, 5.0, 6.25, 0.5, 25.0, 200_000),
        model("claude-haiku-4.5", "anthropic/claude-haiku-4.5", "Claude Haiku 4.5", ProviderName::Anthropic, 1.0, 1.25, 0.1, 5.0, 200_000),
        model("claude-sonnet-4", "anthropic/claude-sonnet-4", "Claude Sonnet 4", ProviderName::Anthropic, 3.0, 3.75, 0.3, 15.0, 200_000),
        model("claude-opus-4", "anthropic/claude-opus-4", "Claude Opus 4", ProviderName::Anthropic, 15.0, 18.75, 1.5, 75.0, 200_000),
        model("claude-3-5-haiku", "anthropic/claude-3.5-haiku", "Claude 3.5 Haiku", ProviderName::Anthropic, 0.8, 1.0, 0.08, 4.0, 200_000),
        // --- OpenAI GPT-6, GPT-5, GPT-4 & Reasoning (23 models) ---
        with_tier(
            model("gpt-6.2-astra", "openai/gpt-6.2-astra", "GPT-6.2 Astra", ProviderName::OpenAI, 8.0, 10.0, 0.4, 40.0, 1_050_000),
            272_000, 16.0, 20.0, 0.8, 60.0,
        ),
        with_tier(
            model("gpt-6.2-sol", "openai/gpt-6.2-sol", "GPT-6.2 Sol", ProviderName::OpenAI, 2.0, 2.5, 0.1, 10.0, 1_050_000),
            272_000, 4.0, 5.0, 0.2, 15.0,
        ),
        with_tier(
            model("gpt-6.1-terra", "openai/gpt-6.1-terra", "GPT-6.1 Terra", ProviderName::OpenAI, 1.0, 1.25, 0.05, 5.0, 1_050_000),
            272_000, 2.0, 2.5, 0.1, 7.5,
        ),
        with_tier(
            model("gpt-6.1-sol", "openai/gpt-6.1-sol", "GPT-6.1 Sol", ProviderName::OpenAI, 2.0, 2.5, 0.1, 10.0, 1_050_000),
            272_000, 4.0, 5.0, 0.2, 15.0,
        ),
        with_tier(
            model("gpt-6-astra", "openai/gpt-6-astra", "GPT-6 Astra", ProviderName::OpenAI, 10.0, 12.5, 1.0, 50.0, 1_050_000),
            272_000, 20.0, 25.0, 2.0, 75.0,
        ),
        with_tier(
            model("gpt-6-sol", "openai/gpt-6-sol", "GPT-6 Sol", ProviderName::OpenAI, 2.0, 2.5, 0.2, 10.0, 1_050_000),
            272_000, 4.0, 5.0, 0.4, 15.0,
        ),
        with_tier(
            model("gpt-6-luna-pro", "openai/gpt-6-luna-pro", "GPT-6 Luna Pro", ProviderName::OpenAI, 0.1, 0.125, 0.01, 0.5, 1_050_000),
            272_000, 0.2, 0.25, 0.02, 0.75,
        ),
        model("gpt-5.6-cyber", "openai/gpt-5.6-cyber", "GPT-5.6 Cyber", ProviderName::OpenAI, 12.5, 15.625, 1.25, 75.0, 400_000),
        model("gpt-5.6", "openai/gpt-5.6", "GPT-5.6", ProviderName::OpenAI, 5.0, 6.25, 0.5, 30.0, 1_050_000),
        model("gpt-5.6-terra", "openai/gpt-5.6-terra", "GPT-5.6 Terra", ProviderName::OpenAI, 2.0, 2.5, 0.2, 12.0, 1_050_000),
        model("gpt-5.6-luna", "openai/gpt-5.6-luna", "GPT-5.6 Luna", ProviderName::OpenAI, 0.2, 0.25, 0.02, 1.2, 1_050_000),
        model("gpt-5.5", "openai/gpt-5.5", "GPT-5.5", ProviderName::OpenAI, 5.0, 5.0, 0.5, 30.0, 1_050_000),
        model("gpt-5.4", "openai/gpt-5.4", "GPT-5.4", ProviderName::OpenAI, 2.5, 2.5, 0.25, 15.0, 1_050_000),
        model("gpt-5.4-mini", "openai/gpt-5.4-mini", "GPT-5.4 Mini", ProviderName::OpenAI, 0.75, 0.75, 0.075, 4.5, 400_000),
        model("gpt-5.3-codex", "openai/gpt-5.3-codex", "GPT-5.3 Codex", ProviderName::OpenAI, 1.75, 1.75, 0.175, 14.0, 400_000),
        model("gpt-5.2", "openai/gpt-5.2", "GPT-5.2", ProviderName::OpenAI, 1.75, 1.75, 0.175, 14.0, 400_000),
        model("gpt-5.1", "openai/gpt-5.1", "GPT-5.1", ProviderName::OpenAI, 1.25, 1.25, 0.125, 10.0, 400_000),
        model("gpt-5", "openai/gpt-5", "GPT-5", ProviderName::OpenAI, 1.25, 1.25, 0.125, 10.0, 400_000),
        model("gpt-5-mini", "openai/gpt-5-mini", "GPT-5 Mini", ProviderName::OpenAI, 0.25, 0.25, 0.025, 2.0, 400_000),
        model("gpt-4o", "openai/gpt-4o", "GPT-4o", ProviderName::OpenAI, 2.5, 2.5, 1.25, 10.0, 128_000),
        model("gpt-4.1", "openai/gpt-4.1", "GPT-4.1", ProviderName::OpenAI, 2.0, 2.0, 0.5, 8.0, 1_047_576),
        model("o3", "openai/o3", "OpenAI o3", ProviderName::OpenAI, 2.0, 2.0, 0.5, 8.0, 200_000),
        model("o4-mini", "openai/o4-mini", "OpenAI o4-mini", ProviderName::OpenAI, 1.1, 1.1, 0.275, 4.4, 200_000),
        // --- DeepSeek V4 & V3/R1 (5 models) ---
        model("deepseek-v4-pro", "deepseek/deepseek-v4-pro", "DeepSeek V4 Pro", ProviderName::DeepSeek, 0.66, 0.66, 0.022, 1.98, 1_048_576),
        model("deepseek-v4-flash", "deepseek/deepseek-v4-flash", "DeepSeek V4 Flash", ProviderName::DeepSeek, 0.15, 0.15, 0.003, 0.6, 1_048_576),
        model("deepseek-v3.2", "deepseek/deepseek-v3.2", "DeepSeek V3.2", ProviderName::DeepSeek, 0.28, 0.28, 0.028, 0.42, 128_000),
        model("deepseek-chat", "deepseek/deepseek-chat", "DeepSeek V3 (Chat)", ProviderName::DeepSeek, 0.28, 0.28, 0.028, 0.42, 128_000),
        model("deepseek-reasoner", "deepseek/deepseek-reasoner", "DeepSeek R1 (Reasoner)", ProviderName::DeepSeek, 0.55, 0.55, 0.14, 2.19, 128_000),
        // --- xAI Grok 4 (4 models) ---
        with_tier(
            model("grok-4.7", "x-ai/grok-4.7", "Grok 4.7", ProviderName::Xai, 2.0, 2.0, 0.5, 6.0, 500_000),
            200_000, 4.0, 4.0, 1.0, 12.0,
        ),
        with_tier(
            model("grok-4.6", "x-ai/grok-4.6", "Grok 4.6", ProviderName::Xai, 2.0, 2.0, 0.5, 6.0, 500_000),
            200_000, 4.0, 4.0, 1.0, 12.0,
        ),
        with_tier(
            model("grok-4.5", "x-ai/grok-4.5", "Grok 4.5", ProviderName::Xai, 2.0, 2.0, 0.3, 6.0, 500_000),
            200_000, 4.0, 4.0, 0.6, 12.0,
        ),
        with_tier(
            model("grok-4.3", "x-ai/grok-4.3", "Grok 4.3", ProviderName::Xai, 1.25, 1.25, 0.2, 2.5, 1_000_000),
            200_000, 2.5, 2.5, 0.4, 5.0,
        ),
    ]
}

pub fn clone_snapshot_models() -> Vec<ModelPricing> {
    snapshot_models()
}

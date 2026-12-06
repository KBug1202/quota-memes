import type { ContextPricingTier, ModelPricing, ProviderName } from '../types/models';

export const MODELS_DEV_API_URL = 'https://models.dev/api.json';
export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
export const LITELLM_PRICING_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';

export const OFFICIAL_PRICING_URLS: Record<Exclude<ProviderName, 'Custom'>, string> = {
  Anthropic: 'https://www.anthropic.com/pricing#anthropic-api',
  OpenAI: 'https://openai.com/api/pricing/',
  Google: 'https://ai.google.dev/gemini-api/docs/pricing',
  DeepSeek: 'https://api-docs.deepseek.com/quick_start/pricing',
  xAI: 'https://docs.x.ai/docs/models',
};

export const SNAPSHOT_UPDATED_AT = '2026-12-07T00:00:00.000Z';

function makeModel(
  id: string,
  openRouterId: string,
  name: string,
  provider: Exclude<ProviderName, 'Custom'>,
  priceIn: number,
  priceCacheWrite: number,
  priceCacheRead: number,
  priceOut: number,
  contextWindow: number,
  contextTier?: ContextPricingTier,
): ModelPricing {
  return {
    id,
    openRouterId,
    name,
    provider,
    priceIn,
    priceCacheWrite,
    priceCacheRead,
    priceOut,
    contextWindow,
    source: 'litellm-snapshot',
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS[provider],
    ...(contextTier ? { contextTier } : {}),
  };
}

/**
 * Bundled 64-model pricing snapshot (USD per 1M tokens), cross-verified
 * against live models.dev, OpenRouter API, and BerriAI/LiteLLM registries.
 * Exact 1-to-1 parity with `crates/quota-core/src/data/pricing_snapshot.rs`.
 */
export const SNAPSHOT_MODELS: ModelPricing[] = [
  // --- Google Gemini 4, 3.x & 2.5 (14 models) ---
  makeModel('gemini-4-neon', 'google/gemini-4-neon', 'Gemini 4 Neon', 'Google', 3.0, 0.0833, 0.15, 15.0, 1_048_576),
  makeModel('gemini-4-carbon', 'google/gemini-4-carbon', 'Gemini 4 Carbon', 'Google', 4.0, 0.375, 0.2, 20.0, 1_048_576),
  makeModel('gemini-4-hydrogen', 'google/gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'Google', 1.5, 0.0833, 0.075, 7.5, 1_048_576),
  makeModel('gemini-4-argon', 'google/gemini-4-argon', 'Gemini 4 Argon', 'Google', 4.0, 0.375, 0.2, 20.0, 1_048_576),
  makeModel('gemini-3.8-flash', 'google/gemini-3.8-flash', 'Gemini 3.8 Flash', 'Google', 0.75, 0.0417, 0.075, 3.75, 1_048_576),
  makeModel('gemini-3.7-flash', 'google/gemini-3.7-flash', 'Gemini 3.7 Flash', 'Google', 0.75, 0.75, 0.075, 3.75, 1_048_576),
  makeModel('gemini-3.6-flash', 'google/gemini-3.6-flash', 'Gemini 3.6 Flash', 'Google', 0.75, 0.75, 0.075, 3.75, 1_048_576),
  makeModel('gemini-3.5-flash', 'google/gemini-3.5-flash', 'Gemini 3.5 Flash', 'Google', 1.5, 1.5, 0.15, 9.0, 1_048_576),
  makeModel('gemini-3.5-flash-lite', 'google/gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite', 'Google', 0.3, 0.3, 0.03, 2.5, 1_048_576),
  makeModel('gemini-3.1-pro-preview', 'google/gemini-3.1-pro-preview', 'Gemini 3.1 Pro', 'Google', 2.0, 2.0, 0.2, 12.0, 1_048_576, {
    thresholdTokens: 200_000,
    priceIn: 4.0,
    priceCacheWrite: 4.0,
    priceCacheRead: 0.4,
    priceOut: 18.0,
  }),
  makeModel('gemini-3-flash-preview', 'google/gemini-3-flash-preview', 'Gemini 3 Flash', 'Google', 0.5, 0.5, 0.05, 3.0, 1_048_576),
  makeModel('gemini-2.5-pro', 'google/gemini-2.5-pro', 'Gemini 2.5 Pro', 'Google', 1.25, 1.25, 0.125, 10.0, 1_048_576, {
    thresholdTokens: 200_000,
    priceIn: 2.5,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.25,
    priceOut: 15.0,
  }),
  makeModel('gemini-2.5-flash', 'google/gemini-2.5-flash', 'Gemini 2.5 Flash', 'Google', 0.3, 0.3, 0.03, 2.5, 1_048_576),
  makeModel('gemini-2.5-flash-lite', 'google/gemini-2.5-flash-lite', 'Gemini 2.5 Flash Lite', 'Google', 0.1, 0.1, 0.01, 0.4, 1_048_576),

  // --- Anthropic Claude 5.x & 4.x (18 models) ---
  makeModel('claude-fable-5.2', 'anthropic/claude-fable-5.2', 'Claude Fable 5.2', 'Anthropic', 8.0, 10.0, 0.2, 40.0, 1_000_000),
  makeModel('claude-mythos-5.2', 'anthropic/claude-mythos-5.2', 'Claude Mythos 5.2', 'Anthropic', 8.0, 10.0, 0.2, 40.0, 1_000_000),
  makeModel('claude-fable-5.1', 'anthropic/claude-fable-5.1', 'Claude Fable 5.1', 'Anthropic', 10.0, 12.5, 0.25, 50.0, 1_000_000),
  makeModel('claude-fable-5', 'anthropic/claude-fable-5', 'Claude Fable 5', 'Anthropic', 10.0, 12.5, 1.0, 50.0, 1_000_000),
  makeModel('claude-opus-5.5', 'anthropic/claude-opus-5.5', 'Claude Opus 5.5', 'Anthropic', 4.0, 5.0, 0.2, 20.0, 1_000_000),
  makeModel('claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5', 'Claude Sonnet 5.5', 'Anthropic', 2.0, 2.5, 0.1, 10.0, 1_000_000),
  makeModel('claude-haiku-5.5', 'anthropic/claude-haiku-5.5', 'Claude Haiku 5.5', 'Anthropic', 0.1, 0.125, 0.01, 0.5, 1_000_000, {
    thresholdTokens: 100_000,
    priceIn: 0.5,
    priceCacheWrite: 0.625,
    priceCacheRead: 0.05,
    priceOut: 2.5,
  }),
  makeModel('claude-opus-5', 'anthropic/claude-opus-5', 'Claude Opus 5', 'Anthropic', 5.0, 6.25, 0.5, 25.0, 1_000_000),
  makeModel('claude-sonnet-5', 'anthropic/claude-sonnet-5', 'Claude Sonnet 5', 'Anthropic', 2.0, 2.5, 0.2, 10.0, 1_000_000),
  makeModel('claude-opus-4.8', 'anthropic/claude-opus-4.8', 'Claude Opus 4.8', 'Anthropic', 5.0, 6.25, 0.5, 25.0, 1_000_000),
  makeModel('claude-opus-4.7', 'anthropic/claude-opus-4.7', 'Claude Opus 4.7', 'Anthropic', 5.0, 6.25, 0.5, 25.0, 1_000_000),
  makeModel('claude-opus-4.6', 'anthropic/claude-opus-4.6', 'Claude Opus 4.6', 'Anthropic', 5.0, 6.25, 0.5, 25.0, 1_000_000),
  makeModel('claude-sonnet-4.6', 'anthropic/claude-sonnet-4.6', 'Claude Sonnet 4.6', 'Anthropic', 3.0, 3.75, 0.3, 15.0, 1_000_000),
  makeModel('claude-opus-4.5', 'anthropic/claude-opus-4.5', 'Claude Opus 4.5', 'Anthropic', 5.0, 6.25, 0.5, 25.0, 200_000),
  makeModel('claude-haiku-4.5', 'anthropic/claude-haiku-4.5', 'Claude Haiku 4.5', 'Anthropic', 1.0, 1.25, 0.1, 5.0, 200_000),
  makeModel('claude-sonnet-4', 'anthropic/claude-sonnet-4', 'Claude Sonnet 4', 'Anthropic', 3.0, 3.75, 0.3, 15.0, 200_000),
  makeModel('claude-opus-4', 'anthropic/claude-opus-4', 'Claude Opus 4', 'Anthropic', 15.0, 18.75, 1.5, 75.0, 200_000),
  makeModel('claude-3-5-haiku', 'anthropic/claude-3.5-haiku', 'Claude 3.5 Haiku', 'Anthropic', 0.8, 1.0, 0.08, 4.0, 200_000),

  // --- OpenAI GPT-6, GPT-5, GPT-4 & Reasoning (23 models) ---
  makeModel('gpt-6.2-astra', 'openai/gpt-6.2-astra', 'GPT-6.2 Astra', 'OpenAI', 8.0, 10.0, 0.4, 40.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 16.0,
    priceCacheWrite: 20.0,
    priceCacheRead: 0.8,
    priceOut: 60.0,
  }),
  makeModel('gpt-6.2-sol', 'openai/gpt-6.2-sol', 'GPT-6.2 Sol', 'OpenAI', 2.0, 2.5, 0.1, 10.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 4.0,
    priceCacheWrite: 5.0,
    priceCacheRead: 0.2,
    priceOut: 15.0,
  }),
  makeModel('gpt-6.1-terra', 'openai/gpt-6.1-terra', 'GPT-6.1 Terra', 'OpenAI', 1.0, 1.25, 0.05, 5.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 2.0,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.1,
    priceOut: 7.5,
  }),
  makeModel('gpt-6.1-sol', 'openai/gpt-6.1-sol', 'GPT-6.1 Sol', 'OpenAI', 2.0, 2.5, 0.1, 10.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 4.0,
    priceCacheWrite: 5.0,
    priceCacheRead: 0.2,
    priceOut: 15.0,
  }),
  makeModel('gpt-6-astra', 'openai/gpt-6-astra', 'GPT-6 Astra', 'OpenAI', 10.0, 12.5, 1.0, 50.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 20.0,
    priceCacheWrite: 25.0,
    priceCacheRead: 2.0,
    priceOut: 75.0,
  }),
  makeModel('gpt-6-sol', 'openai/gpt-6-sol', 'GPT-6 Sol', 'OpenAI', 2.0, 2.5, 0.2, 10.0, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 4.0,
    priceCacheWrite: 5.0,
    priceCacheRead: 0.4,
    priceOut: 15.0,
  }),
  makeModel('gpt-6-luna-pro', 'openai/gpt-6-luna-pro', 'GPT-6 Luna Pro', 'OpenAI', 0.1, 0.125, 0.01, 0.5, 1_050_000, {
    thresholdTokens: 272_000,
    priceIn: 0.2,
    priceCacheWrite: 0.25,
    priceCacheRead: 0.02,
    priceOut: 0.75,
  }),
  makeModel('gpt-5.6-cyber', 'openai/gpt-5.6-cyber', 'GPT-5.6 Cyber', 'OpenAI', 12.5, 15.625, 1.25, 75.0, 400_000),
  makeModel('gpt-5.6', 'openai/gpt-5.6', 'GPT-5.6', 'OpenAI', 5.0, 6.25, 0.5, 30.0, 1_050_000),
  makeModel('gpt-5.6-terra', 'openai/gpt-5.6-terra', 'GPT-5.6 Terra', 'OpenAI', 2.0, 2.5, 0.2, 12.0, 1_050_000),
  makeModel('gpt-5.6-luna', 'openai/gpt-5.6-luna', 'GPT-5.6 Luna', 'OpenAI', 0.2, 0.25, 0.02, 1.2, 1_050_000),
  makeModel('gpt-5.5', 'openai/gpt-5.5', 'GPT-5.5', 'OpenAI', 5.0, 5.0, 0.5, 30.0, 1_050_000),
  makeModel('gpt-5.4', 'openai/gpt-5.4', 'GPT-5.4', 'OpenAI', 2.5, 2.5, 0.25, 15.0, 1_050_000),
  makeModel('gpt-5.4-mini', 'openai/gpt-5.4-mini', 'GPT-5.4 Mini', 'OpenAI', 0.75, 0.75, 0.075, 4.5, 400_000),
  makeModel('gpt-5.3-codex', 'openai/gpt-5.3-codex', 'GPT-5.3 Codex', 'OpenAI', 1.75, 1.75, 0.175, 14.0, 400_000),
  makeModel('gpt-5.2', 'openai/gpt-5.2', 'GPT-5.2', 'OpenAI', 1.75, 1.75, 0.175, 14.0, 400_000),
  makeModel('gpt-5.1', 'openai/gpt-5.1', 'GPT-5.1', 'OpenAI', 1.25, 1.25, 0.125, 10.0, 400_000),
  makeModel('gpt-5', 'openai/gpt-5', 'GPT-5', 'OpenAI', 1.25, 1.25, 0.125, 10.0, 400_000),
  makeModel('gpt-5-mini', 'openai/gpt-5-mini', 'GPT-5 Mini', 'OpenAI', 0.25, 0.25, 0.025, 2.0, 400_000),
  makeModel('gpt-4o', 'openai/gpt-4o', 'GPT-4o', 'OpenAI', 2.5, 2.5, 1.25, 10.0, 128_000),
  makeModel('gpt-4.1', 'openai/gpt-4.1', 'GPT-4.1', 'OpenAI', 2.0, 2.0, 0.5, 8.0, 1_047_576),
  makeModel('o3', 'openai/o3', 'OpenAI o3', 'OpenAI', 2.0, 2.0, 0.5, 8.0, 200_000),
  makeModel('o4-mini', 'openai/o4-mini', 'OpenAI o4-mini', 'OpenAI', 1.1, 1.1, 0.275, 4.4, 200_000),

  // --- DeepSeek V4 & V3/R1 (5 models) ---
  makeModel('deepseek-v4-pro', 'deepseek/deepseek-v4-pro', 'DeepSeek V4 Pro', 'DeepSeek', 0.66, 0.66, 0.022, 1.98, 1_048_576),
  makeModel('deepseek-v4-flash', 'deepseek/deepseek-v4-flash', 'DeepSeek V4 Flash', 'DeepSeek', 0.15, 0.15, 0.003, 0.6, 1_048_576),
  makeModel('deepseek-v3.2', 'deepseek/deepseek-v3.2', 'DeepSeek V3.2', 'DeepSeek', 0.28, 0.28, 0.028, 0.42, 128_000),
  makeModel('deepseek-chat', 'deepseek/deepseek-chat', 'DeepSeek V3 (Chat)', 'DeepSeek', 0.28, 0.28, 0.028, 0.42, 128_000),
  makeModel('deepseek-reasoner', 'deepseek/deepseek-reasoner', 'DeepSeek R1 (Reasoner)', 'DeepSeek', 0.55, 0.55, 0.14, 2.19, 128_000),

  // --- xAI Grok 4 (4 models) ---
  makeModel('grok-4.7', 'x-ai/grok-4.7', 'Grok 4.7', 'xAI', 2.0, 2.0, 0.5, 6.0, 500_000, {
    thresholdTokens: 200_000,
    priceIn: 4.0,
    priceCacheWrite: 4.0,
    priceCacheRead: 1.0,
    priceOut: 12.0,
  }),
  makeModel('grok-4.6', 'x-ai/grok-4.6', 'Grok 4.6', 'xAI', 2.0, 2.0, 0.5, 6.0, 500_000, {
    thresholdTokens: 200_000,
    priceIn: 4.0,
    priceCacheWrite: 4.0,
    priceCacheRead: 1.0,
    priceOut: 12.0,
  }),
  makeModel('grok-4.5', 'x-ai/grok-4.5', 'Grok 4.5', 'xAI', 2.0, 2.0, 0.3, 6.0, 500_000, {
    thresholdTokens: 200_000,
    priceIn: 4.0,
    priceCacheWrite: 4.0,
    priceCacheRead: 0.6,
    priceOut: 12.0,
  }),
  makeModel('grok-4.3', 'x-ai/grok-4.3', 'Grok 4.3', 'xAI', 1.25, 1.25, 0.2, 2.5, 1_000_000, {
    thresholdTokens: 200_000,
    priceIn: 2.5,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.4,
    priceOut: 5.0,
  }),
];

export function cloneSnapshotModels(): ModelPricing[] {
  return SNAPSHOT_MODELS.map((m) => ({
    ...m,
    ...(m.contextTier ? { contextTier: { ...m.contextTier } } : {}),
  }));
}

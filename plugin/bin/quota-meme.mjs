#!/usr/bin/env node

// src/cli/cliEntry.ts
import { execFileSync as execFileSync2, spawn as spawn2 } from "node:child_process";
import fs10 from "node:fs";
import path5 from "node:path";
import { fileURLToPath } from "node:url";

// src/engine/cliAdapters/hookProcessor.ts
import { spawn } from "node:child_process";
import fs8 from "node:fs";
import net from "node:net";
import path3 from "node:path";

// src/types/models.ts
var DEFAULT_VND_RATE = 25450;
var MIN_ITEM_PRICE_USD = 0.01;

// src/engine/accumulator.ts
var MIN_ENGINE_ITEM_PRICE_USD = 1e-3;
function nonNegativeFinite(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
function computeLiveItemMetrics(totalSpentUSD, itemPriceUSD) {
  const safeSpent = nonNegativeFinite(totalSpentUSD);
  const safePrice = Number.isFinite(itemPriceUSD) && itemPriceUSD >= MIN_ENGINE_ITEM_PRICE_USD ? itemPriceUSD : MIN_ITEM_PRICE_USD;
  const eps = safePrice * 1e-9;
  let count = Math.floor((safeSpent + eps) / safePrice);
  let remainderUSD = Number(Math.max(0, safeSpent - count * safePrice).toFixed(6));
  if (remainderUSD >= safePrice) {
    count += 1;
    remainderUSD = 0;
  }
  const fillRatio = Math.min(0.999999, Math.max(0, remainderUSD / safePrice));
  return { count, remainderUSD, fillRatio };
}

// src/data/pricingSnapshot.ts
var MODELS_DEV_API_URL = "https://models.dev/api.json";
var OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
var LITELLM_PRICING_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
var OFFICIAL_PRICING_URLS = {
  Anthropic: "https://www.anthropic.com/pricing#anthropic-api",
  OpenAI: "https://openai.com/api/pricing/",
  Google: "https://ai.google.dev/gemini-api/docs/pricing",
  DeepSeek: "https://api-docs.deepseek.com/quick_start/pricing",
  xAI: "https://docs.x.ai/docs/models"
};
var SNAPSHOT_UPDATED_AT = "2026-12-06T00:00:00.000Z";
var SNAPSHOT_MODELS = [
  // --- Google Gemini 4 & 3.8 (2026 Flagships) ---
  {
    id: "gemini-4-neon",
    openRouterId: "google/gemini-4-neon",
    name: "Gemini 4 Neon",
    provider: "Google",
    priceIn: 3,
    priceCacheWrite: 0.0833,
    priceCacheRead: 0.15,
    priceOut: 15,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "gemini-4-carbon",
    openRouterId: "google/gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: "Google",
    priceIn: 4,
    priceCacheWrite: 0.375,
    priceCacheRead: 0.2,
    priceOut: 20,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "gemini-4-hydrogen",
    openRouterId: "google/gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    provider: "Google",
    priceIn: 1.5,
    priceCacheWrite: 0.0833,
    priceCacheRead: 0.075,
    priceOut: 7.5,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "gemini-4-argon",
    openRouterId: "google/gemini-4-argon",
    name: "Gemini 4 Argon",
    provider: "Google",
    priceIn: 4,
    priceCacheWrite: 0.375,
    priceCacheRead: 0.2,
    priceOut: 20,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "gemini-3.8-flash",
    openRouterId: "google/gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "Google",
    priceIn: 0.75,
    priceCacheWrite: 0.0417,
    priceCacheRead: 0.075,
    priceOut: 3.75,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  // --- Anthropic Claude 5.x (2026 Flagships) ---
  {
    id: "claude-fable-5.2",
    openRouterId: "anthropic/claude-fable-5.2",
    name: "Claude Fable 5.2",
    provider: "Anthropic",
    priceIn: 8,
    priceCacheWrite: 10,
    priceCacheRead: 0.2,
    priceOut: 40,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-mythos-5.2",
    openRouterId: "anthropic/claude-mythos-5.2",
    name: "Claude Mythos 5.2",
    provider: "Anthropic",
    priceIn: 8,
    priceCacheWrite: 10,
    priceCacheRead: 0.2,
    priceOut: 40,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-opus-5.5",
    openRouterId: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: "Anthropic",
    priceIn: 4,
    priceCacheWrite: 5,
    priceCacheRead: 0.2,
    priceOut: 20,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-sonnet-5.5",
    openRouterId: "anthropic/claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    provider: "Anthropic",
    priceIn: 2,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.1,
    priceOut: 10,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-haiku-5.5",
    openRouterId: "anthropic/claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    provider: "Anthropic",
    priceIn: 0.1,
    priceCacheWrite: 0.125,
    priceCacheRead: 0.01,
    priceOut: 0.5,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-opus-5",
    openRouterId: "anthropic/claude-opus-5",
    name: "Claude Opus 5",
    provider: "Anthropic",
    priceIn: 5,
    priceCacheWrite: 6.25,
    priceCacheRead: 0.5,
    priceOut: 25,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  // --- OpenAI GPT-6 & GPT-5 (2026 Flagships) ---
  {
    id: "gpt-6.2-astra",
    openRouterId: "openai/gpt-6.2-astra",
    name: "GPT-6.2 Astra",
    provider: "OpenAI",
    priceIn: 8,
    priceCacheWrite: 10,
    priceCacheRead: 0.4,
    priceOut: 40,
    contextWindow: 105e4,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-6.2-sol",
    openRouterId: "openai/gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    provider: "OpenAI",
    priceIn: 2,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.1,
    priceOut: 10,
    contextWindow: 105e4,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-6.1-terra",
    openRouterId: "openai/gpt-6.1-terra",
    name: "GPT-6.1 Terra",
    provider: "OpenAI",
    priceIn: 1,
    priceCacheWrite: 1.25,
    priceCacheRead: 0.05,
    priceOut: 5,
    contextWindow: 105e4,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-6-luna-pro",
    openRouterId: "openai/gpt-6-luna-pro",
    name: "GPT-6 Luna Pro",
    provider: "OpenAI",
    priceIn: 0.1,
    priceCacheWrite: 0.125,
    priceCacheRead: 0.01,
    priceOut: 0.5,
    contextWindow: 105e4,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-5.6-cyber",
    openRouterId: "openai/gpt-5.6-cyber",
    name: "GPT-5.6 Cyber",
    provider: "OpenAI",
    priceIn: 12.5,
    priceCacheWrite: 15.625,
    priceCacheRead: 1.25,
    priceOut: 75,
    contextWindow: 4e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-5.4",
    openRouterId: "openai/gpt-5.4",
    name: "GPT-5.4",
    provider: "OpenAI",
    priceIn: 2.5,
    priceCacheWrite: 2.5,
    priceCacheRead: 0.25,
    priceOut: 15,
    contextWindow: 105e4,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  // --- DeepSeek V4 (2026 Flagships) ---
  {
    id: "deepseek-v4-pro",
    openRouterId: "deepseek/deepseek-v4-pro",
    name: "DeepSeek V4 Pro",
    provider: "DeepSeek",
    priceIn: 0.66,
    priceCacheWrite: 0.66,
    priceCacheRead: 0.022,
    priceOut: 1.98,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.DeepSeek
  },
  {
    id: "deepseek-v4-flash",
    openRouterId: "deepseek/deepseek-v4-flash",
    name: "DeepSeek V4 Flash",
    provider: "DeepSeek",
    priceIn: 0.15,
    priceCacheWrite: 0.15,
    priceCacheRead: 3e-3,
    priceOut: 0.6,
    contextWindow: 1048576,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.DeepSeek
  },
  // --- xAI Grok 4 (2026 Flagships) ---
  {
    id: "grok-4.7",
    openRouterId: "x-ai/grok-4.7",
    name: "Grok 4.7",
    provider: "xAI",
    priceIn: 2,
    priceCacheWrite: 2,
    priceCacheRead: 0.5,
    priceOut: 6,
    contextWindow: 5e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.xAI
  },
  {
    id: "grok-4.6",
    openRouterId: "x-ai/grok-4.6",
    name: "Grok 4.6",
    provider: "xAI",
    priceIn: 2,
    priceCacheWrite: 2,
    priceCacheRead: 0.5,
    priceOut: 6,
    contextWindow: 5e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.xAI
  },
  // --- Legacy Models (retained for backward compatibility) ---
  {
    id: "claude-sonnet-4",
    openRouterId: "anthropic/claude-sonnet-4",
    name: "Claude Sonnet 4",
    provider: "Anthropic",
    priceIn: 3,
    priceCacheWrite: 3.75,
    priceCacheRead: 0.3,
    priceOut: 15,
    contextWindow: 2e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-opus-4",
    openRouterId: "anthropic/claude-opus-4",
    name: "Claude Opus 4",
    provider: "Anthropic",
    priceIn: 15,
    priceCacheWrite: 18.75,
    priceCacheRead: 1.5,
    priceOut: 75,
    contextWindow: 2e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "claude-3-5-haiku",
    openRouterId: "anthropic/claude-3.5-haiku",
    name: "Claude 3.5 Haiku",
    provider: "Anthropic",
    priceIn: 0.8,
    priceCacheWrite: 1,
    priceCacheRead: 0.08,
    priceOut: 4,
    contextWindow: 2e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Anthropic
  },
  {
    id: "gpt-4o",
    openRouterId: "openai/gpt-4o",
    name: "GPT-4o",
    provider: "OpenAI",
    priceIn: 2.5,
    priceCacheWrite: 2.5,
    priceCacheRead: 1.25,
    priceOut: 10,
    contextWindow: 128e3,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gpt-4.1",
    openRouterId: "openai/gpt-4.1",
    name: "GPT-4.1",
    provider: "OpenAI",
    priceIn: 2,
    priceCacheWrite: 2,
    priceCacheRead: 0.5,
    priceOut: 8,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "o3",
    openRouterId: "openai/o3",
    name: "OpenAI o3",
    provider: "OpenAI",
    priceIn: 2,
    priceCacheWrite: 2,
    priceCacheRead: 0.5,
    priceOut: 8,
    contextWindow: 2e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "o4-mini",
    openRouterId: "openai/o4-mini",
    name: "OpenAI o4-mini",
    provider: "OpenAI",
    priceIn: 1.1,
    priceCacheWrite: 1.1,
    priceCacheRead: 0.275,
    priceOut: 4.4,
    contextWindow: 2e5,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.OpenAI
  },
  {
    id: "gemini-2.5-pro",
    openRouterId: "google/gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    provider: "Google",
    priceIn: 1.25,
    priceCacheWrite: 1.25,
    priceCacheRead: 0.3125,
    priceOut: 10,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "gemini-2.5-flash",
    openRouterId: "google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "Google",
    priceIn: 0.15,
    priceCacheWrite: 0.15,
    priceCacheRead: 0.0375,
    priceOut: 0.6,
    contextWindow: 1e6,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.Google
  },
  {
    id: "deepseek-chat",
    openRouterId: "deepseek/deepseek-chat",
    name: "DeepSeek V3 (Chat)",
    provider: "DeepSeek",
    priceIn: 0.27,
    priceCacheWrite: 0.27,
    priceCacheRead: 0.07,
    priceOut: 1.1,
    contextWindow: 128e3,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.DeepSeek
  },
  {
    id: "deepseek-reasoner",
    openRouterId: "deepseek/deepseek-reasoner",
    name: "DeepSeek R1 (Reasoner)",
    provider: "DeepSeek",
    priceIn: 0.55,
    priceCacheWrite: 0.55,
    priceCacheRead: 0.14,
    priceOut: 2.19,
    contextWindow: 128e3,
    source: "litellm-snapshot",
    updatedAt: SNAPSHOT_UPDATED_AT,
    officialPricingUrl: OFFICIAL_PRICING_URLS.DeepSeek
  }
];
function cloneSnapshotModels() {
  return SNAPSHOT_MODELS.map((m) => ({ ...m }));
}

// src/engine/cliModelMapper.ts
function normalizeCliModelId(rawModelId) {
  return rawModelId.trim().toLowerCase().replace(/^models\//, "");
}
function findModelById(models, id) {
  return models.find((m) => m.id === id) ?? SNAPSHOT_MODELS.find((m) => m.id === id);
}
var FAMILY_RULES = [
  // Google / Antigravity Gemini 4 & 3.8 flagships (exact 2026 models first!)
  { pattern: /^gemini-4-neon/i, targetModelId: "gemini-4-neon" },
  { pattern: /^gemini-pro-orchestrator/i, targetModelId: "gemini-4-neon" },
  { pattern: /^gemini-4-carbon/i, targetModelId: "gemini-4-carbon" },
  { pattern: /^gemini-4-hydrogen/i, targetModelId: "gemini-4-hydrogen" },
  { pattern: /^gemini-4-argon/i, targetModelId: "gemini-4-argon" },
  { pattern: /^gemini-3\.8-flash/i, targetModelId: "gemini-3.8-flash" },
  { pattern: /gemini.*flash/i, targetModelId: "gemini-2.5-flash" },
  { pattern: /gemini.*pro/i, targetModelId: "gemini-2.5-pro" },
  // Anthropic / Claude 5.x flagships (before legacy Claude 4 fallback)
  { pattern: /(^|[/-])claude.*fable/i, targetModelId: "claude-fable-5.2" },
  { pattern: /(^|[/-])claude.*mythos/i, targetModelId: "claude-mythos-5.2" },
  { pattern: /(^|[/-])claude.*opus.*5[-.]5/i, targetModelId: "claude-opus-5.5" },
  { pattern: /(^|[/-])claude.*sonnet.*5[-.]5/i, targetModelId: "claude-sonnet-5.5" },
  { pattern: /(^|[/-])claude.*haiku.*5[-.]5/i, targetModelId: "claude-haiku-5.5" },
  { pattern: /(^|[/-])claude.*opus.*5([-.]|$)/i, targetModelId: "claude-opus-5" },
  { pattern: /(^|[/-])claude.*opus/i, targetModelId: "claude-opus-4" },
  { pattern: /(^|[/-])claude.*sonnet/i, targetModelId: "claude-sonnet-4" },
  { pattern: /(^|[/-])claude.*haiku/i, targetModelId: "claude-3-5-haiku" },
  { pattern: /(^|[/-])opus/i, targetModelId: "claude-opus-5.5" },
  { pattern: /(^|[/-])sonnet/i, targetModelId: "claude-sonnet-5.5" },
  { pattern: /(^|[/-])haiku/i, targetModelId: "claude-haiku-5.5" },
  // OpenAI GPT-6 & GPT-5 flagships
  { pattern: /(^|[/-])gpt-6\.2-astra/i, targetModelId: "gpt-6.2-astra" },
  { pattern: /(^|[/-])gpt-6\.2-sol/i, targetModelId: "gpt-6.2-sol" },
  { pattern: /(^|[/-])gpt-6\.1-terra/i, targetModelId: "gpt-6.1-terra" },
  { pattern: /(^|[/-])gpt-6-luna/i, targetModelId: "gpt-6-luna-pro" },
  { pattern: /(^|[/-])gpt-5\.6-cyber/i, targetModelId: "gpt-5.6-cyber" },
  { pattern: /(^|[/-])gpt-5/i, targetModelId: "gpt-5.4" },
  { pattern: /(^|[/-])gpt-4o/i, targetModelId: "gpt-4o" },
  { pattern: /(^|[/-])gpt-4\.1/i, targetModelId: "gpt-4.1" },
  { pattern: /(^|[/-])o4-mini/i, targetModelId: "o4-mini" },
  { pattern: /(^|[/-])o3([-.]|$)/i, targetModelId: "o3" },
  // DeepSeek V4 & legacy
  { pattern: /deepseek.*v4.*flash/i, targetModelId: "deepseek-v4-flash" },
  { pattern: /deepseek.*v4/i, targetModelId: "deepseek-v4-pro" },
  { pattern: /deepseek.*(r1|reasoner)/i, targetModelId: "deepseek-reasoner" },
  { pattern: /deepseek/i, targetModelId: "deepseek-chat" },
  // xAI Grok 4
  { pattern: /grok-4/i, targetModelId: "grok-4.7" }
];
function formatModelPricingBadge(resolution) {
  switch (resolution.matchType) {
    case "custom-override":
      return "T\xF9y ch\u1EC9nh";
    case "exact":
      if (resolution.pricing.source === "models-dev") return "models.dev";
      if (resolution.pricing.source === "openrouter") return "OpenRouter";
      if (resolution.pricing.source === "litellm-live") return "LiteLLM Live";
      return "Snapshot Chu\u1EA9n";
    case "family-mapped":
      return `\u01AF\u1EDBc t\xEDnh \xE1nh x\u1EA1 \xB7 ${resolution.pricing.name}`;
    case "fallback":
      return "M\u1EB7c \u0111\u1ECBnh t\u1EA1m t\xEDnh";
  }
}
function resolveCliModelPricing(rawModelId, models = SNAPSHOT_MODELS, overrides = {}) {
  const safeRaw = rawModelId?.trim() || "unknown-model";
  const normalized = normalizeCliModelId(safeRaw);
  const catalog = models.length > 0 ? models : SNAPSHOT_MODELS;
  const overrideEntry = overrides[safeRaw] ?? overrides[normalized];
  if (overrideEntry) {
    const base = findModelById(catalog, "gemini-2.5-pro") ?? SNAPSHOT_MODELS[0];
    const pricing = {
      ...base,
      id: normalized,
      name: overrideEntry.name ?? safeRaw,
      provider: "Custom",
      priceIn: overrideEntry.priceIn,
      priceCacheWrite: overrideEntry.priceCacheWrite,
      priceCacheRead: overrideEntry.priceCacheRead,
      priceOut: overrideEntry.priceOut,
      source: "custom",
      isCustomOverride: true,
      updatedAt: overrideEntry.updatedAt ?? (/* @__PURE__ */ new Date()).toISOString()
    };
    const res = {
      pricing,
      rawModelId: safeRaw,
      matchType: "custom-override",
      matchedModelId: pricing.id,
      provenanceLabel: "T\xF9y ch\u1EC9nh"
    };
    return res;
  }
  const exact = catalog.find((m) => {
    const mId = normalizeCliModelId(m.id);
    const orId = m.openRouterId ? normalizeCliModelId(m.openRouterId) : "";
    const orSuffix = orId.includes("/") ? orId.split("/").slice(1).join("/") : orId;
    return normalized === mId || orId && normalized === orId || orSuffix && normalized === orSuffix;
  });
  if (exact) {
    const res = {
      pricing: exact,
      rawModelId: safeRaw,
      matchType: exact.isCustomOverride ? "custom-override" : "exact",
      matchedModelId: exact.id,
      provenanceLabel: ""
    };
    res.provenanceLabel = formatModelPricingBadge(res);
    return res;
  }
  for (const rule of FAMILY_RULES) {
    if (rule.pattern.test(normalized)) {
      const target = findModelById(catalog, rule.targetModelId);
      if (target) {
        const res = {
          pricing: target,
          rawModelId: safeRaw,
          matchType: "family-mapped",
          matchedModelId: target.id,
          provenanceLabel: ""
        };
        res.provenanceLabel = formatModelPricingBadge(res);
        return res;
      }
    }
  }
  const fallbackModel = findModelById(catalog, "gemini-2.5-pro") ?? catalog[0] ?? SNAPSHOT_MODELS[0];
  const fallbackRes = {
    pricing: fallbackModel,
    rawModelId: safeRaw,
    matchType: "fallback",
    matchedModelId: fallbackModel.id,
    provenanceLabel: "M\u1EB7c \u0111\u1ECBnh t\u1EA1m t\xEDnh"
  };
  return fallbackRes;
}

// src/engine/pricingMath.ts
var TOKENS_PER_MILLION = 1e6;
function nonNegativeFinite2(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
function calculateCostReceipt(usage, pricing) {
  const uncachedTokens = nonNegativeFinite2(usage.uncachedInputTokens);
  const cacheWriteTokens = nonNegativeFinite2(usage.cacheWriteTokens);
  const cacheReadTokens = nonNegativeFinite2(usage.cacheReadTokens);
  const outputAndThinkingTokens = nonNegativeFinite2(usage.outputTokens) + nonNegativeFinite2(usage.thinkingTokens);
  const agenticTurns = nonNegativeFinite2(usage.agenticTurns);
  const priceIn = nonNegativeFinite2(pricing.priceIn);
  const priceCacheWrite = nonNegativeFinite2(pricing.priceCacheWrite);
  const priceCacheRead = nonNegativeFinite2(pricing.priceCacheRead);
  const priceOut = nonNegativeFinite2(pricing.priceOut);
  const uncachedInputUSD = uncachedTokens * priceIn / TOKENS_PER_MILLION;
  const cacheWriteUSD = cacheWriteTokens * priceCacheWrite / TOKENS_PER_MILLION;
  const cacheReadUSD = cacheReadTokens * priceCacheRead / TOKENS_PER_MILLION;
  const outputAndThinkingUSD = outputAndThinkingTokens * priceOut / TOKENS_PER_MILLION;
  const turnCostUSD = uncachedInputUSD + cacheWriteUSD + cacheReadUSD + outputAndThinkingUSD;
  const totalPromptCostUSD = turnCostUSD * agenticTurns;
  return {
    uncachedInputUSD,
    cacheWriteUSD,
    cacheReadUSD,
    outputAndThinkingUSD,
    turnCostUSD,
    agenticTurns,
    totalPromptCostUSD
  };
}
function usdToVnd(usd, vndRate = DEFAULT_VND_RATE) {
  const safeUsd = nonNegativeFinite2(usd);
  const safeRate = Number.isFinite(vndRate) && vndRate > 0 ? vndRate : DEFAULT_VND_RATE;
  return safeUsd * safeRate;
}
function formatUsd(usd) {
  const safeUsd = nonNegativeFinite2(usd);
  if (safeUsd === 0) return "$0.00";
  if (safeUsd >= 0.01) {
    return `$${safeUsd.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }
  if (safeUsd >= 1e-4) {
    return `$${safeUsd.toFixed(4)}`;
  }
  return `$${safeUsd.toFixed(6)}`;
}
function formatVnd(vnd) {
  const safeVnd = nonNegativeFinite2(vnd);
  if (safeVnd === 0) return "0\u20AB";
  if (safeVnd < 1) return "<1\u20AB";
  return `${Math.round(safeVnd).toLocaleString("vi-VN")}\u20AB`;
}
function formatMoney(usd, currency, vndRate = DEFAULT_VND_RATE) {
  if (currency === "VND") {
    return formatVnd(usdToVnd(usd, vndRate));
  }
  return formatUsd(usd);
}

// src/engine/cliAdapters/antigravityAdapter.ts
import fs from "node:fs";
import path from "node:path";
var SUBAGENT_BLOCK_REGEX = /Created the following subagent:\s*\{[\s\S]*?"conversationId"\s*:\s*"([0-9a-f-]{36})"[\s\S]*?\}/gi;
var LOG_URI_REGEX = /"logAbsoluteUri"\s*:\s*"file:\/\/([^"]+)"/i;
var MAX_SUBAGENT_DEPTH = 6;
function safeNonNeg(val) {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
}
function deriveBrainDir(transcriptPath) {
  const normalized = transcriptPath.replace(/\\/g, "/");
  const marker = "/.system_generated/logs/";
  const idx = normalized.indexOf(marker);
  if (idx === -1) return null;
  const convDir = normalized.slice(0, idx);
  return path.dirname(convDir);
}
function discoverSubagentsInContent(content, brainDir) {
  if (!content.includes("Created the following subagent:")) return [];
  const results = [];
  SUBAGENT_BLOCK_REGEX.lastIndex = 0;
  let match;
  while ((match = SUBAGENT_BLOCK_REGEX.exec(content)) !== null) {
    const convId = match[1];
    const block = match[0];
    const uriMatch = LOG_URI_REGEX.exec(block);
    let childPath = uriMatch?.[1] ?? "";
    if (!childPath && brainDir) {
      childPath = path.join(
        brainDir,
        convId,
        ".system_generated",
        "logs",
        "transcript.jsonl"
      );
    }
    if (convId && childPath) {
      results.push({ conversationId: convId, transcriptPath: childPath });
    }
  }
  return results;
}
function parseAntigravityTranscriptFile(filePath, conversationId, seenSteps, isSubagent, fallbackModel = "unknown-model") {
  const seenSet = new Set(seenSteps);
  const deltas = [];
  const subagents = [];
  let isTerminalTurn = false;
  let latestModel = null;
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      deltas,
      newSeenSteps: Array.from(seenSet),
      isTerminalTurn,
      latestModel,
      subagents
    };
  }
  const brainDir = deriveBrainDir(filePath);
  const rawText = fs.readFileSync(filePath, "utf8");
  const lines = rawText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof entry.content === "string") {
      const found = discoverSubagentsInContent(entry.content, brainDir);
      if (found.length > 0) {
        subagents.push(...found);
      }
    }
    const hasTokenNumbers = typeof entry.input_tokens === "number" || typeof entry.output_tokens === "number" || typeof entry.cache_read_tokens === "number" || typeof entry.cache_write_tokens === "number";
    if (entry.source !== "MODEL" || !hasTokenNumbers) {
      continue;
    }
    const stepIdx = typeof entry.step_index === "number" ? entry.step_index : i;
    const model = typeof entry.model === "string" && entry.model.trim() ? entry.model.trim() : fallbackModel;
    latestModel = model;
    const hasToolCalls = Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0;
    isTerminalTurn = entry.status === "DONE" && !hasToolCalls;
    if (seenSet.has(stepIdx)) {
      continue;
    }
    const uncachedInputTokens = safeNonNeg(entry.input_tokens);
    const cacheReadTokens = safeNonNeg(entry.cache_read_tokens);
    const cacheWriteTokens = safeNonNeg(entry.cache_write_tokens);
    const outputTokens = safeNonNeg(entry.output_tokens);
    const thinkingTokens = safeNonNeg(entry.thinking_tokens);
    const totalTokens = uncachedInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens + thinkingTokens;
    seenSet.add(stepIdx);
    if (totalTokens === 0) {
      continue;
    }
    deltas.push({
      adapterId: "antigravity-cli",
      conversationId,
      stepIndex: stepIdx,
      model,
      uncachedInputTokens,
      cacheWriteTokens,
      cacheReadTokens,
      outputTokens,
      thinkingTokens,
      status: entry.status ?? "DONE",
      createdAt: entry.created_at ?? (/* @__PURE__ */ new Date()).toISOString(),
      isSubagent
    });
  }
  return {
    deltas,
    newSeenSteps: Array.from(seenSet).sort((a, b) => a - b),
    isTerminalTurn,
    latestModel,
    subagents
  };
}
var antigravityAdapter = {
  id: "antigravity-cli",
  name: "Antigravity CLI (agy)",
  canHandle(context) {
    if (!context.transcriptPath) return false;
    return context.transcriptPath.includes("antigravity") || context.transcriptPath.endsWith("transcript.jsonl");
  },
  readTurnDeltas(context, cursors) {
    const updatedCursors = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }
    const allDeltas = [];
    const visited = /* @__PURE__ */ new Set();
    const discoveredSubagentIds = /* @__PURE__ */ new Set();
    const includeSubagents = context.includeSubagents !== false;
    const queue = [
      {
        conversationId: context.conversationId || "main",
        transcriptPath: context.transcriptPath,
        isSubagent: false,
        depth: 0
      }
    ];
    let isTerminalTurn = false;
    let latestMainModel = null;
    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current.conversationId) || current.depth > MAX_SUBAGENT_DEPTH) {
        continue;
      }
      visited.add(current.conversationId);
      const prevSeen = updatedCursors[current.conversationId] ?? [];
      const parsed = parseAntigravityTranscriptFile(
        current.transcriptPath,
        current.conversationId,
        prevSeen,
        current.isSubagent,
        context.modelName ?? "unknown-model"
      );
      updatedCursors[current.conversationId] = parsed.newSeenSteps;
      allDeltas.push(...parsed.deltas);
      if (!current.isSubagent) {
        isTerminalTurn = parsed.isTerminalTurn;
        latestMainModel = parsed.latestModel;
      }
      if (includeSubagents && current.depth < MAX_SUBAGENT_DEPTH) {
        for (const sub of parsed.subagents) {
          if (!visited.has(sub.conversationId)) {
            discoveredSubagentIds.add(sub.conversationId);
            queue.push({
              conversationId: sub.conversationId,
              transcriptPath: sub.transcriptPath,
              isSubagent: true,
              depth: current.depth + 1
            });
          }
        }
      }
    }
    return {
      deltas: allDeltas,
      updatedCursors,
      isTerminalTurn,
      latestMainModel,
      subagentIds: Array.from(discoveredSubagentIds)
    };
  }
};

// src/engine/cliAdapters/claudeCodeAdapter.ts
import fs2 from "node:fs";
function safeNonNeg2(val) {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
}
var claudeCodeAdapter = {
  id: "claude-code-cli",
  name: "Claude Code CLI",
  canHandle(context) {
    if (!context.transcriptPath) return false;
    return context.transcriptPath.includes(".claude") && context.transcriptPath.endsWith(".jsonl");
  },
  readTurnDeltas(context, cursors) {
    const convId = context.conversationId || "claude-main";
    const updatedCursors = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }
    const seenSet = new Set(updatedCursors[convId] ?? []);
    const deltas = [];
    let isTerminalTurn = false;
    let latestMainModel = null;
    if (!context.transcriptPath || !fs2.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn,
        latestMainModel,
        subagentIds: []
      };
    }
    const lines = fs2.readFileSync(context.transcriptPath, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const usage = parsed.message?.usage;
      if (!usage) continue;
      const model = parsed.message?.model ?? context.modelName ?? "claude-sonnet-4";
      latestMainModel = model;
      isTerminalTurn = parsed.message?.stop_reason === "end_turn";
      if (seenSet.has(i)) continue;
      seenSet.add(i);
      const uncachedInputTokens = safeNonNeg2(usage.input_tokens);
      const cacheWriteTokens = safeNonNeg2(usage.cache_creation_input_tokens);
      const cacheReadTokens = safeNonNeg2(usage.cache_read_input_tokens);
      const outputTokens = safeNonNeg2(usage.output_tokens);
      if (uncachedInputTokens + cacheWriteTokens + cacheReadTokens + outputTokens === 0) {
        continue;
      }
      deltas.push({
        adapterId: "claude-code-cli",
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens,
        cacheReadTokens,
        outputTokens,
        thinkingTokens: 0,
        status: "DONE",
        createdAt: parsed.timestamp ?? (/* @__PURE__ */ new Date()).toISOString(),
        isSubagent: Boolean(parsed.isSidechain)
      });
    }
    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);
    return {
      deltas,
      updatedCursors,
      isTerminalTurn,
      latestMainModel,
      subagentIds: []
    };
  }
};

// src/engine/cliAdapters/codexAdapter.ts
import fs3 from "node:fs";
function safeNonNeg3(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}
var codexAdapter = {
  id: "codex-cli",
  name: "OpenAI Codex CLI",
  canHandle(context) {
    if (!context.transcriptPath) return false;
    return context.transcriptPath.includes(".codex") && context.transcriptPath.endsWith(".jsonl");
  },
  readTurnDeltas(context, cursors) {
    const convId = context.conversationId || "codex-main";
    const updatedCursors = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }
    const seenSet = new Set(updatedCursors[convId] ?? []);
    const deltas = [];
    let latestMainModel = null;
    if (!context.transcriptPath || !fs3.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: []
      };
    }
    const lines = fs3.readFileSync(context.transcriptPath, "utf8").split(/\r?\n/);
    let currentModel = context.modelName ?? "gpt-4.1";
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof parsed.payload?.model === "string" && parsed.payload.model.trim()) {
        currentModel = parsed.payload.model.trim();
        latestMainModel = currentModel;
      } else if (typeof parsed.model === "string" && parsed.model.trim()) {
        currentModel = parsed.model.trim();
        latestMainModel = currentModel;
      }
      const usage = parsed.payload?.type === "token_count" ? parsed.payload.info?.last_token_usage ?? parsed.payload.usage : parsed.payload?.usage;
      if (!usage) continue;
      latestMainModel = currentModel;
      if (seenSet.has(i)) continue;
      seenSet.add(i);
      const totalIn = safeNonNeg3(usage.input_tokens);
      const cachedIn = safeNonNeg3(usage.cached_input_tokens);
      const uncachedInputTokens = Math.max(0, totalIn - cachedIn);
      const outputTokens = safeNonNeg3(usage.output_tokens);
      const thinkingTokens = safeNonNeg3(usage.reasoning_output_tokens);
      if (uncachedInputTokens + cachedIn + outputTokens + thinkingTokens === 0) {
        continue;
      }
      deltas.push({
        adapterId: "codex-cli",
        conversationId: convId,
        stepIndex: i,
        model: currentModel,
        uncachedInputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: cachedIn,
        outputTokens,
        thinkingTokens,
        status: "DONE",
        createdAt: parsed.timestamp ?? (/* @__PURE__ */ new Date()).toISOString(),
        isSubagent: false
      });
    }
    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);
    return {
      deltas,
      updatedCursors,
      isTerminalTurn: deltas.length > 0,
      latestMainModel,
      subagentIds: []
    };
  }
};

// src/engine/cliAdapters/geminiCliAdapter.ts
import fs4 from "node:fs";
function safeNonNeg4(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}
var geminiCliAdapter = {
  id: "gemini-cli",
  name: "Gemini CLI",
  canHandle(context) {
    if (!context.transcriptPath) return false;
    return context.transcriptPath.includes(".gemini/tmp") && context.transcriptPath.endsWith(".json");
  },
  readTurnDeltas(context, cursors) {
    const convId = context.conversationId || "gemini-cli-main";
    const updatedCursors = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }
    const seenSet = new Set(updatedCursors[convId] ?? []);
    const deltas = [];
    let latestMainModel = null;
    if (!context.transcriptPath || !fs4.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: []
      };
    }
    let chat;
    try {
      chat = JSON.parse(fs4.readFileSync(context.transcriptPath, "utf8"));
    } catch {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: []
      };
    }
    const messages = Array.isArray(chat.messages) ? chat.messages : [];
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg || !msg.tokens) continue;
      const model = msg.model?.trim() || context.modelName || "gemini-2.5-pro";
      latestMainModel = model;
      if (seenSet.has(i)) continue;
      seenSet.add(i);
      const totalIn = safeNonNeg4(msg.tokens.input);
      const cached = safeNonNeg4(msg.tokens.cached);
      const uncachedInputTokens = Math.max(0, totalIn - cached);
      const outputTokens = safeNonNeg4(msg.tokens.output);
      const thinkingTokens = safeNonNeg4(msg.tokens.thoughts);
      if (uncachedInputTokens + cached + outputTokens + thinkingTokens === 0) {
        continue;
      }
      deltas.push({
        adapterId: "gemini-cli",
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: cached,
        outputTokens,
        thinkingTokens,
        status: "DONE",
        createdAt: msg.timestamp ?? (/* @__PURE__ */ new Date()).toISOString(),
        isSubagent: false
      });
    }
    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);
    return {
      deltas,
      updatedCursors,
      isTerminalTurn: deltas.length > 0,
      latestMainModel,
      subagentIds: []
    };
  }
};

// src/engine/cliAdapters/ideExtAdapter.ts
import fs5 from "node:fs";
function safeNonNeg5(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}
var ideExtAdapter = {
  id: "ide-ext",
  name: "VS Code / Cursor (Cline & Roo Code)",
  canHandle(context) {
    if (!context.transcriptPath) return false;
    return context.transcriptPath.endsWith("ui_messages.json") && (context.transcriptPath.includes("saoudrizwan.claude-dev") || context.transcriptPath.includes("rooveterinaryinc.roo-cline"));
  },
  readTurnDeltas(context, cursors) {
    const convId = context.conversationId || "ide-task";
    const updatedCursors = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }
    const seenSet = new Set(updatedCursors[convId] ?? []);
    const deltas = [];
    let latestMainModel = null;
    if (!context.transcriptPath || !fs5.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: []
      };
    }
    let messages;
    try {
      const parsed = JSON.parse(
        fs5.readFileSync(context.transcriptPath, "utf8")
      );
      if (!Array.isArray(parsed)) {
        return {
          deltas,
          updatedCursors,
          isTerminalTurn: false,
          latestMainModel,
          subagentIds: []
        };
      }
      messages = parsed;
    } catch {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: []
      };
    }
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg || msg.say !== "api_req_started" || typeof msg.text !== "string") {
        continue;
      }
      let payload;
      try {
        payload = JSON.parse(msg.text);
      } catch {
        continue;
      }
      const uncachedInputTokens = safeNonNeg5(payload.tokensIn);
      const outputTokens = safeNonNeg5(payload.tokensOut);
      const cacheWriteTokens = safeNonNeg5(payload.cacheWrites);
      const cacheReadTokens = safeNonNeg5(payload.cacheReads);
      if (uncachedInputTokens + outputTokens + cacheWriteTokens + cacheReadTokens === 0) {
        continue;
      }
      const model = payload.model?.trim() || context.modelName || "claude-sonnet-4";
      latestMainModel = model;
      if (seenSet.has(i)) continue;
      seenSet.add(i);
      deltas.push({
        adapterId: "ide-ext",
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens,
        cacheReadTokens,
        outputTokens,
        thinkingTokens: 0,
        status: "DONE",
        createdAt: typeof msg.ts === "number" ? new Date(msg.ts).toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
        isSubagent: false
      });
    }
    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);
    return {
      deltas,
      updatedCursors,
      isTerminalTurn: deltas.length > 0,
      latestMainModel,
      subagentIds: []
    };
  }
};

// src/engine/cliAdapters/pluginState.ts
import fs6 from "node:fs";
import os from "node:os";
import path2 from "node:path";

// src/data/defaultItems.ts
var DEFAULT_SELECTED_ITEM_ID = "pho-viet";
var DEFAULT_ITEMS = [
  // Tech, Hardware & Military
  {
    id: "su-57",
    name: "Chi\u1EBFn \u0110\u1EA5u C\u01A1 Su-57",
    priceUSD: 35e6,
    category: "tech",
    isCustom: false,
    svgId: "su-57",
    imagePath: "./items/su-57.png"
  },
  {
    id: "t90m-tank",
    name: "Xe T\u0103ng Nga T-90M",
    priceUSD: 45e5,
    category: "tech",
    isCustom: false,
    svgId: "t90m-tank",
    imagePath: "./items/t90m-tank.png"
  },
  {
    id: "brass-bullet",
    name: "\u0110\u1EA1n \u0110\u1ED3ng 5.56mm",
    priceUSD: 0.4,
    category: "tech",
    isCustom: false,
    svgId: "brass-bullet",
    imagePath: "./items/brass-bullet.png"
  },
  {
    id: "rtx-5090",
    name: "GPU RTX 5090",
    priceUSD: 1999,
    category: "tech",
    isCustom: false,
    svgId: "rtx-5090",
    imagePath: "./items/rtx-5090.png"
  },
  {
    id: "ram-ddr5-16gb",
    name: "RAM DDR5 16GB",
    priceUSD: 55,
    category: "tech",
    isCustom: false,
    svgId: "ram-ddr5-16gb",
    imagePath: "./items/ram-ddr5-16gb.png"
  },
  {
    id: "xbox-5",
    name: "Xbox 5",
    priceUSD: 599.99,
    category: "tech",
    isCustom: false,
    svgId: "xbox-5",
    imagePath: "./items/xbox-5.png"
  },
  {
    id: "mercedes-benz",
    name: "Xe H\u01A1i Mercedes-Benz",
    priceUSD: 65e3,
    category: "lifestyle",
    isCustom: false,
    svgId: "mercedes-benz",
    imagePath: "./items/mercedes-benz.png"
  },
  // Gaming & Online Currencies
  {
    id: "gta-6",
    name: "Game GTA 6",
    priceUSD: 79.99,
    category: "gaming",
    isCustom: false,
    svgId: "gta-6",
    imagePath: "./items/gta-6.png"
  },
  {
    id: "quan-huy",
    name: "Qu\xE2n Huy Li\xEAn Qu\xE2n",
    priceUSD: 0.4,
    category: "gaming",
    isCustom: false,
    svgId: "quan-huy",
    imagePath: "./items/quan-huy.png"
  },
  {
    id: "valorant-rr",
    name: "Valorant RR",
    priceUSD: 1,
    category: "gaming",
    isCustom: false,
    svgId: "valorant-rr",
    imagePath: "./items/valorant-rr.png"
  },
  {
    id: "robux",
    name: "Robux Roblox",
    priceUSD: 0.99,
    category: "gaming",
    isCustom: false,
    svgId: "robux",
    imagePath: "./items/robux.png"
  },
  {
    id: "primogem",
    name: "Nguy\xEAn Th\u1EA1ch Genshin",
    priceUSD: 0.99,
    category: "gaming",
    isCustom: false,
    svgId: "primogem",
    imagePath: "./items/primogem.png"
  },
  {
    id: "vbucks",
    name: "V-Bucks Fortnite",
    priceUSD: 0.9,
    category: "gaming",
    isCustom: false,
    svgId: "vbucks",
    imagePath: "./items/vbucks.png"
  },
  {
    id: "pubg-uc",
    name: "UC PUBG Mobile",
    priceUSD: 0.99,
    category: "gaming",
    isCustom: false,
    svgId: "pubg-uc",
    imagePath: "./items/pubg-uc.png"
  },
  // Vietnamese Food
  {
    id: "pho-viet",
    name: "B\xE1t Ph\u1EDF Vi\u1EC7t Nam",
    priceUSD: 2.2,
    category: "food",
    isCustom: false,
    svgId: "pho-viet",
    imagePath: "./items/pho-viet.png"
  },
  {
    id: "mi-hao-hao",
    name: "M\xEC T\xF4m H\u1EA3o H\u1EA3o",
    priceUSD: 0.2,
    category: "food",
    isCustom: false,
    svgId: "mi-hao-hao",
    imagePath: "./items/mi-hao-hao.png"
  }
];

// src/engine/soundBundles.ts
var BUILTIN_SOUND_BUNDLE_IDS = [
  "water",
  "wood-paper",
  "arcade-8bit",
  "minimal"
];
var SOUND_CHANNELS = ["ui", "progress", "stamp", "bounce"];
var BUILTIN_DEFAULT_NAMES = {
  water: "N\u01B0\u1EDBc (Water)",
  "wood-paper": "G\u1ED7 & Gi\u1EA5y",
  "arcade-8bit": "Arcade 8-bit",
  minimal: "T\u1ED1i gi\u1EA3n"
};
function isBuiltInBundleId(id) {
  return BUILTIN_SOUND_BUNDLE_IDS.includes(id);
}
function createBuiltInSoundBundles() {
  const out = {};
  for (const id of BUILTIN_SOUND_BUNDLE_IDS) {
    out[id] = {
      id,
      name: BUILTIN_DEFAULT_NAMES[id],
      isCustom: false,
      baseStyle: id,
      customFiles: {},
      customFileNames: {}
    };
  }
  return out;
}
function createCustomSoundBundle(name, baseStyle = "silent") {
  const cleanName = name.trim() || "G\xF3i t\xF9y ch\u1EC9nh";
  const slug = cleanName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
  const suffix = String(Math.floor(1e3 + Math.random() * 9e3));
  const id = `custom-${slug || "pack"}-${suffix}`;
  return {
    id,
    name: cleanName,
    isCustom: true,
    baseStyle,
    customFiles: {},
    customFileNames: {}
  };
}
function normalizeAudioBundles(audio) {
  const builtIns = createBuiltInSoundBundles();
  const hasStoredBundles = Boolean(
    audio.soundBundles && typeof audio.soundBundles === "object" && Object.keys(audio.soundBundles).length > 0
  );
  const mergedBundles = { ...builtIns };
  if (hasStoredBundles && audio.soundBundles) {
    for (const [key, raw] of Object.entries(audio.soundBundles)) {
      if (!raw || typeof raw !== "object") continue;
      const isBuiltIn = isBuiltInBundleId(key);
      const validFallback = raw.baseStyle === "silent" || isBuiltInBundleId(String(raw.baseStyle)) ? raw.baseStyle : isBuiltIn ? key : "silent";
      mergedBundles[key] = {
        id: key,
        name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : isBuiltIn ? BUILTIN_DEFAULT_NAMES[key] : key,
        isCustom: !isBuiltIn,
        baseStyle: isBuiltIn ? key : validFallback,
        customFiles: raw.customFiles && typeof raw.customFiles === "object" ? { ...raw.customFiles } : {},
        customFileNames: raw.customFileNames && typeof raw.customFileNames === "object" ? { ...raw.customFileNames } : {}
      };
    }
  }
  const candidateActive = typeof audio.activeBundleId === "string" && mergedBundles[audio.activeBundleId] ? audio.activeBundleId : isBuiltInBundleId(audio.timbre) ? audio.timbre : "water";
  if (!hasStoredBundles && audio.customSounds && typeof audio.customSounds === "object") {
    const target = mergedBundles[candidateActive];
    for (const ch of SOUND_CHANNELS) {
      const legacyPath = audio.customSounds[ch];
      if (typeof legacyPath === "string" && legacyPath.trim()) {
        target.customFiles[ch] = legacyPath;
        const legacyName = audio.customSoundNames?.[ch];
        if (typeof legacyName === "string" && legacyName.trim()) {
          target.customFileNames[ch] = legacyName;
        }
      }
    }
  }
  const activeBundle = mergedBundles[candidateActive] ?? mergedBundles.water;
  const syncedTimbre = activeBundle.baseStyle === "silent" ? "water" : activeBundle.baseStyle;
  return {
    ...audio,
    timbre: syncedTimbre,
    activeBundleId: activeBundle.id,
    soundBundles: mergedBundles,
    customSounds: void 0,
    customSoundNames: void 0
  };
}

// src/engine/cliAdapters/pluginState.ts
var DEFAULT_WINDOWS_IPC_PORT = 47891;
function getDataDir() {
  const envDir = process.env.QUOTA_MEMES_HOME?.trim();
  if (envDir) return envDir;
  if (process.platform === "win32") {
    const appData = process.env.APPDATA?.trim() || path2.join(os.homedir(), "AppData", "Roaming");
    return path2.join(appData, "quota-memes");
  }
  return path2.join(os.homedir(), ".config", "quota-memes");
}
function getOverlaySocketPath() {
  if (process.env.QUOTA_MEMES_SOCKET?.trim()) {
    return process.env.QUOTA_MEMES_SOCKET.trim();
  }
  const runtimeDir = process.env.XDG_RUNTIME_DIR?.trim() || os.tmpdir();
  return path2.join(runtimeDir, "quota-memes.sock");
}
function getOverlayIpcEndpoint() {
  const envPort = process.env.QUOTA_MEMES_PORT?.trim();
  if (envPort && Number.isFinite(Number(envPort)) && Number(envPort) > 0) {
    return { kind: "tcp", host: "127.0.0.1", port: Math.round(Number(envPort)) };
  }
  if (process.platform === "win32") {
    return { kind: "tcp", host: "127.0.0.1", port: DEFAULT_WINDOWS_IPC_PORT };
  }
  return { kind: "unix", path: getOverlaySocketPath() };
}
function createDefaultComponentsConfig() {
  return {
    showCountBadge: true,
    showHoverRing: true,
    showFadedBase: true,
    showRainEffect: true,
    showQuickPopupAudio: true,
    showQuickPopupFall: true,
    showQuickPopupItems: true,
    showStudioActiveBar: true,
    showStudioQuotaCard: true,
    iconSizePx: 64,
    iconOpacity: 100
  };
}
function ensureDir(dirPath) {
  if (!fs6.existsSync(dirPath)) {
    fs6.mkdirSync(dirPath, { recursive: true });
  }
}
function atomicWriteJson(filePath, data) {
  const dir = path2.dirname(filePath);
  ensureDir(dir);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs6.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs6.renameSync(tmpPath, filePath);
}
function readJsonSafe(filePath) {
  try {
    if (!fs6.existsSync(filePath)) return null;
    const raw = fs6.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function createDefaultPluginConfig() {
  return {
    selectedItemId: DEFAULT_SELECTED_ITEM_ID,
    currency: "USD",
    vndRate: DEFAULT_VND_RATE,
    bundleThreshold: 10,
    audio: normalizeAudioBundles({
      muted: false,
      masterVolume: 70,
      enableUiTactile: true,
      enableProgressAndStamp: false,
      enableRainBounce: true,
      timbre: "water"
    }),
    theme: "light",
    language: "vi",
    uiScale: 1,
    reducedFx: false,
    pricingLocked: false,
    offlineManualPricing: false,
    pricingSourceId: "auto",
    pricingModels: cloneSnapshotModels(),
    lastPricingSyncAt: SNAPSHOT_UPDATED_AT,
    lastPricingSource: "litellm-snapshot",
    modelOverrides: {},
    overlayAutoStart: true,
    alwaysShowIcon: false,
    inlineCardEnabled: false,
    includeSubagents: true,
    showCountBadge: true,
    fallDistancePx: 0,
    defaultIconAnchor: { relX: 0.93, relY: 0.88 },
    windowIconOffsets: {},
    hiddenIcons: {},
    components: createDefaultComponentsConfig()
  };
}
function createDefaultPluginState() {
  return {
    accumulatedUSD: 0,
    sessionCount: 0,
    totalSpentUSD: 0,
    totalInputTokens: 0,
    totalCacheWriteTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    totalThinkingTokens: 0,
    cursors: {},
    pendingTurn: null,
    recentTurns: [],
    sessions: {},
    windowToSession: {},
    lastQuotaSnapshot: null,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function loadPluginConfig(dataDir = getDataDir()) {
  const defaults = createDefaultPluginConfig();
  const stored = readJsonSafe(
    path2.join(dataDir, "config.json")
  );
  if (!stored) return defaults;
  const mergedComponents = {
    ...defaults.components,
    ...stored.components ?? {}
  };
  if (typeof stored.showCountBadge === "boolean" && stored.components?.showCountBadge === void 0) {
    mergedComponents.showCountBadge = stored.showCountBadge;
  }
  const mergedPricingModels = (() => {
    if (!Array.isArray(stored.pricingModels) || stored.pricingModels.length === 0) {
      return defaults.pricingModels;
    }
    const storedById = new Map(stored.pricingModels.map((m) => [m.id, m]));
    const defaultsById = new Map(defaults.pricingModels.map((m) => [m.id, m]));
    const mergedList = defaults.pricingModels.map((defModel) => {
      const existing = storedById.get(defModel.id);
      if (!existing) return { ...defModel };
      if (existing.isCustomOverride || existing.source !== "litellm-snapshot") {
        return existing;
      }
      return { ...defModel };
    });
    for (const extra of stored.pricingModels) {
      if (!defaultsById.has(extra.id)) {
        mergedList.unshift(extra);
      }
    }
    return mergedList;
  })();
  const validSources = /* @__PURE__ */ new Set(["auto", "models-dev", "openrouter", "litellm"]);
  const merged = {
    ...defaults,
    ...stored,
    language: stored.language === "en" ? "en" : "vi",
    alwaysShowIcon: Boolean(stored.alwaysShowIcon ?? defaults.alwaysShowIcon),
    offlineManualPricing: Boolean(stored.offlineManualPricing ?? defaults.offlineManualPricing),
    pricingSourceId: typeof stored.pricingSourceId === "string" && validSources.has(stored.pricingSourceId) ? stored.pricingSourceId : "auto",
    showCountBadge: mergedComponents.showCountBadge,
    components: mergedComponents,
    audio: normalizeAudioBundles({
      ...defaults.audio,
      ...stored.audio ?? {}
    }),
    pricingModels: mergedPricingModels,
    modelOverrides: stored.modelOverrides ?? {},
    defaultIconAnchor: stored.defaultIconAnchor ?? defaults.defaultIconAnchor,
    windowIconOffsets: stored.windowIconOffsets ?? {},
    hiddenIcons: stored.hiddenIcons ?? {}
  };
  const allItems = getAllCatalogItems(dataDir);
  if (!allItems.some((item) => item.id === merged.selectedItemId)) {
    merged.selectedItemId = DEFAULT_SELECTED_ITEM_ID;
  }
  return merged;
}
function savePluginConfig(config, dataDir = getDataDir()) {
  atomicWriteJson(path2.join(dataDir, "config.json"), config);
}
function loadPluginState(dataDir = getDataDir()) {
  const defaults = createDefaultPluginState();
  const stored = readJsonSafe(
    path2.join(dataDir, "state.json")
  );
  let merged = stored ? {
    ...defaults,
    ...stored,
    cursors: stored.cursors ?? {},
    recentTurns: Array.isArray(stored.recentTurns) ? stored.recentTurns : [],
    sessions: stored.sessions ?? {},
    windowToSession: stored.windowToSession ?? {}
  } : defaults;
  if (!process.env.QUOTA_MEMES_HOME?.trim() && path2.resolve(dataDir) === path2.resolve(getDataDir()) && merged.totalSpentUSD === 0 && Object.keys(merged.sessions).length === 0) {
    const legacyStatePath = path2.join(
      os.homedir(),
      ".gemini",
      "antigravity-cli",
      "plugin_data",
      "quota-memes",
      "state.json"
    );
    if (path2.resolve(path2.dirname(legacyStatePath)) !== path2.resolve(dataDir)) {
      const legacy = readJsonSafe(legacyStatePath);
      if (legacy && ((legacy.totalSpentUSD ?? 0) > 0 || Object.keys(legacy.sessions ?? {}).length > 0)) {
        merged = {
          ...defaults,
          ...legacy,
          cursors: legacy.cursors ?? {},
          recentTurns: Array.isArray(legacy.recentTurns) ? legacy.recentTurns : [],
          sessions: legacy.sessions ?? {},
          windowToSession: legacy.windowToSession ?? {}
        };
        try {
          atomicWriteJson(path2.join(dataDir, "state.json"), merged);
        } catch {
        }
      }
    }
  }
  return merged;
}
function savePluginState(state, dataDir = getDataDir()) {
  atomicWriteJson(path2.join(dataDir, "state.json"), {
    ...state,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function getOrCreateSessionBucket(state, sessionKey, meta = {}) {
  const existing = state.sessions[sessionKey];
  if (existing) {
    if (meta.windowAddress) existing.windowAddress = meta.windowAddress;
    if (meta.appId && existing.appId === "unknown") existing.appId = meta.appId;
    if (meta.label) existing.label = meta.label;
    if (meta.lastModel) existing.lastModel = meta.lastModel;
    if (meta.provenanceLabel) existing.provenanceLabel = meta.provenanceLabel;
    existing.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    return existing;
  }
  const created = {
    sessionKey,
    appId: meta.appId ?? "antigravity-cli",
    label: meta.label ?? sessionKey,
    windowAddress: meta.windowAddress,
    accumulatedUSD: 0,
    sessionCount: 0,
    totalSpentUSD: 0,
    totalInputTokens: 0,
    totalCacheWriteTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    totalThinkingTokens: 0,
    lastModel: meta.lastModel ?? "unknown-model",
    provenanceLabel: meta.provenanceLabel ?? "Snapshot Chu\u1EA9n",
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  state.sessions[sessionKey] = created;
  return created;
}
function loadCustomItemsFile(dataDir = getDataDir()) {
  const stored = readJsonSafe(path2.join(dataDir, "custom-items.json"));
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (item) => Boolean(item) && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string" && typeof item.priceUSD === "number"
  );
}
function getAllCatalogItems(dataDir = getDataDir()) {
  return [...DEFAULT_ITEMS, ...loadCustomItemsFile(dataDir)];
}
function getActiveCatalogItem(config, dataDir = getDataDir()) {
  const all = getAllCatalogItems(dataDir);
  return all.find((item) => item.id === config.selectedItemId) ?? DEFAULT_ITEMS.find((item) => item.id === DEFAULT_SELECTED_ITEM_ID) ?? DEFAULT_ITEMS[0];
}
function resetSingleSessionState(sessionKey, dataDir = getDataDir()) {
  const state = loadPluginState(dataDir);
  const target = state.sessions[sessionKey];
  if (target) {
    target.accumulatedUSD = 0;
    target.sessionCount = 0;
    target.totalSpentUSD = 0;
    target.totalInputTokens = 0;
    target.totalCacheWriteTokens = 0;
    target.totalCacheReadTokens = 0;
    target.totalOutputTokens = 0;
    target.totalThinkingTokens = 0;
    target.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  }
  savePluginState(state, dataDir);
  return state;
}
function resetSessionState(dataDir = getDataDir()) {
  const prev = loadPluginState(dataDir);
  const fresh = {
    ...createDefaultPluginState(),
    cursors: prev.cursors,
    windowToSession: prev.windowToSession,
    lastQuotaSnapshot: prev.lastQuotaSnapshot
  };
  savePluginState(fresh, dataDir);
  return fresh;
}

// src/engine/cliAdapters/usageQuota.ts
import { execFile } from "node:child_process";
function parseAgyUsageJson(rawJson, fetchedAt = (/* @__PURE__ */ new Date()).toISOString()) {
  try {
    const parsed = JSON.parse(rawJson);
    const groups = parsed?.command?.data?.groups;
    if (!Array.isArray(groups)) return null;
    const buckets = [];
    for (const group of groups) {
      const groupName = group.name ?? "Models";
      if (!Array.isArray(group.buckets)) continue;
      for (const b of group.buckets) {
        if (typeof b.remaining_fraction !== "number" || !Number.isFinite(b.remaining_fraction)) {
          continue;
        }
        buckets.push({
          id: b.id ?? `${groupName}-${b.window ?? "window"}`,
          groupName,
          name: b.name ?? b.window ?? "Quota",
          window: b.window ?? "unknown",
          remainingFraction: Math.max(0, Math.min(1, b.remaining_fraction)),
          resetTime: b.reset_time ?? ""
        });
      }
    }
    if (buckets.length === 0) return null;
    return { fetchedAt, buckets };
  } catch {
    return null;
  }
}
function fetchAgyUsageQuota(cachedSnapshot = null, options = {}) {
  const ttl = options.cacheTtlMs ?? 6e4;
  if (!options.forceRefresh && cachedSnapshot?.fetchedAt) {
    const ageMs = Date.now() - Date.parse(cachedSnapshot.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttl) {
      return Promise.resolve(cachedSnapshot);
    }
  }
  const agyBin = options.agyBin ?? "agy";
  const timeout = options.timeoutMs ?? 8e3;
  return new Promise((resolve) => {
    try {
      execFile(
        agyBin,
        ["usage", "--json"],
        { timeout, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(cachedSnapshot);
            return;
          }
          const parsed = parseAgyUsageJson(stdout);
          resolve(parsed ?? cachedSnapshot);
        }
      );
    } catch {
      resolve(cachedSnapshot);
    }
  });
}
function formatQuotaSummaryLine(quota) {
  if (!quota || quota.buckets.length === 0) return "";
  const gem5h = quota.buckets.find((b) => b.id === "gemini-5h");
  const gemWk = quota.buckets.find((b) => b.id === "gemini-weekly");
  const tp5h = quota.buckets.find((b) => b.id === "3p-5h");
  const tpWk = quota.buckets.find((b) => b.id === "3p-weekly");
  const parts = [];
  if (gem5h || gemWk) {
    const sub = [];
    if (gem5h) sub.push(`5h ${Math.round(gem5h.remainingFraction * 100)}%`);
    if (gemWk) sub.push(`Tu\u1EA7n ${Math.round(gemWk.remainingFraction * 100)}%`);
    parts.push(`Gemini ${sub.join(" \xB7 ")}`);
  }
  if (tp5h || tpWk) {
    const sub = [];
    if (tp5h) sub.push(`5h ${Math.round(tp5h.remainingFraction * 100)}%`);
    if (tpWk) sub.push(`Tu\u1EA7n ${Math.round(tpWk.remainingFraction * 100)}%`);
    parts.push(`Claude/GPT ${sub.join(" \xB7 ")}`);
  }
  return parts.join(" | ");
}

// src/engine/cliAdapters/windowMatcher.ts
import { execFileSync } from "node:child_process";
import fs7 from "node:fs";
function walkAncestorPids(startPid = process.pid) {
  if (process.platform === "win32") return [startPid];
  const pids = [];
  const visited = /* @__PURE__ */ new Set();
  let current = startPid;
  while (current > 1 && !visited.has(current) && pids.length < 32) {
    visited.add(current);
    pids.push(current);
    try {
      const stat = fs7.readFileSync(`/proc/${current}/stat`, "utf8");
      const closeParen = stat.lastIndexOf(")");
      if (closeParen === -1) break;
      const fields = stat.slice(closeParen + 2).trim().split(/\s+/);
      const ppid = Number.parseInt(fields[1] ?? "", 10);
      if (!Number.isFinite(ppid) || ppid <= 1) break;
      current = ppid;
    } catch {
      break;
    }
  }
  return pids;
}
function getWindowsAiClients() {
  try {
    const ps = "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress";
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], {
      encoding: "utf8",
      timeout: 1200,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const parsed = JSON.parse(out);
    const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    const results = [];
    for (const r of rows) {
      const pname = String(r.ProcessName ?? "").toLowerCase();
      const title = String(r.MainWindowTitle ?? "");
      const ltitle = title.toLowerCase();
      let appId;
      if (pname.includes("antigravity") || ltitle.includes("antigravity")) appId = "antigravity-desktop";
      else if (pname.includes("cursor")) appId = "cursor-ext";
      else if (pname === "code" || pname.includes("code")) appId = "vscode-ext";
      else if (pname.includes("claude")) appId = "claude-code-cli";
      else if (["windowsterminal", "pwsh", "powershell", "cmd", "alacritty", "wezterm-gui"].includes(pname)) {
        appId = "antigravity-cli";
      }
      if (!appId || typeof r.Id !== "number") continue;
      results.push({
        address: `win:${r.Id}`,
        pid: r.Id,
        workspaceId: 1,
        monitorId: 0,
        x: 0,
        y: 0,
        width: 1280,
        height: 800,
        className: pname,
        title,
        appId
      });
    }
    return results;
  } catch {
    return [];
  }
}
function getHyprlandClients() {
  if (process.platform === "win32") return [];
  try {
    const out = execFileSync("hyprctl", ["clients", "-j"], {
      encoding: "utf8",
      timeout: 600,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function toWindowInfo(raw, appId) {
  if (!raw.address || typeof raw.pid !== "number") return null;
  const [x, y] = Array.isArray(raw.at) ? raw.at : [0, 0];
  const [width, height] = Array.isArray(raw.size) ? raw.size : [0, 0];
  return {
    address: raw.address,
    pid: raw.pid,
    workspaceId: raw.workspace?.id ?? 0,
    monitorId: typeof raw.monitor === "number" ? raw.monitor : 0,
    x,
    y,
    width,
    height,
    className: raw.class ?? "",
    title: raw.title ?? "",
    appId
  };
}
function resolveHyprlandWindowForPid(startPid = process.pid) {
  const ancestors = new Set(walkAncestorPids(startPid));
  if (ancestors.size === 0) return null;
  const clients = getHyprlandClients();
  for (const c of clients) {
    if (typeof c.pid === "number" && ancestors.has(c.pid)) {
      return toWindowInfo(c);
    }
  }
  return null;
}
function readProcChildrenMap() {
  const childrenByPpid = /* @__PURE__ */ new Map();
  const commByPid = /* @__PURE__ */ new Map();
  try {
    const entries = fs7.readdirSync("/proc");
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number.parseInt(entry, 10);
      try {
        const stat = fs7.readFileSync(`/proc/${pid}/stat`, "utf8");
        const openP = stat.indexOf("(");
        const closeP = stat.lastIndexOf(")");
        if (openP === -1 || closeP === -1) continue;
        const comm = stat.slice(openP + 1, closeP).toLowerCase();
        const fields = stat.slice(closeP + 2).trim().split(/\s+/);
        const ppid = Number.parseInt(fields[1] ?? "", 10);
        commByPid.set(pid, comm);
        if (Number.isFinite(ppid)) {
          const arr = childrenByPpid.get(ppid) ?? [];
          arr.push(pid);
          childrenByPpid.set(ppid, arr);
        }
      } catch {
      }
    }
  } catch {
  }
  return { childrenByPpid, commByPid };
}
function detectAppFromTree(rootPid, className, title, childrenByPpid, commByPid) {
  const cls = className.toLowerCase();
  const ttl = title.toLowerCase();
  if (cls.includes("antigravity") || ttl.includes("antigravity")) {
    return "antigravity-desktop";
  }
  if (cls === "cursor" || cls.includes("cursor")) return "cursor-ext";
  if (cls === "code" || cls === "code-oss" || cls.includes("visual studio code")) {
    return "vscode-ext";
  }
  const queue = [rootPid];
  const seen = /* @__PURE__ */ new Set([rootPid]);
  while (queue.length > 0) {
    const pid = queue.shift();
    const comm = commByPid.get(pid) ?? "";
    if (comm === "agy" || comm.startsWith("antigravity")) return "antigravity-cli";
    if (comm === "claude") return "claude-code-cli";
    if (comm === "codex") return "codex-cli";
    if (comm === "gemini") return "gemini-cli";
    if (comm === "node" || comm === "bun" || comm === "python3") {
      try {
        const cmdline = fs7.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ").toLowerCase();
        if (/\bclaude\b/.test(cmdline) && !cmdline.includes("quota-meme")) {
          return "claude-code-cli";
        }
        if (/\bcodex\b/.test(cmdline)) return "codex-cli";
        if (/\bgemini\b/.test(cmdline) && !cmdline.includes("antigravity")) {
          return "gemini-cli";
        }
      } catch {
      }
    }
    for (const child of childrenByPpid.get(pid) ?? []) {
      if (!seen.has(child)) {
        seen.add(child);
        queue.push(child);
      }
    }
  }
  if (ttl === "agy" || ttl.startsWith("agy ")) return "antigravity-cli";
  return null;
}
function scanActiveAiWindows() {
  if (process.platform === "win32") {
    return getWindowsAiClients();
  }
  const clients = getHyprlandClients();
  if (clients.length === 0) return [];
  const { childrenByPpid, commByPid } = readProcChildrenMap();
  const out = [];
  for (const c of clients) {
    if (typeof c.pid !== "number") continue;
    const appId = detectAppFromTree(
      c.pid,
      c.class ?? "",
      c.title ?? "",
      childrenByPpid,
      commByPid
    );
    if (!appId) continue;
    const info = toWindowInfo(c, appId);
    if (info) out.push(info);
  }
  return out;
}

// src/engine/cliAdapters/hookProcessor.ts
var ADAPTERS = [
  antigravityAdapter,
  claudeCodeAdapter,
  codexAdapter,
  geminiCliAdapter,
  ideExtAdapter
];
var MAX_RECENT_TURNS = 50;
function formatCompactTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}
function renderProgressBar(fillRatio, width = 10) {
  const clamped = Math.max(0, Math.min(1, fillRatio));
  const filled = Math.round(clamped * width);
  return `[${"\u2588".repeat(filled)}${"\u2591".repeat(Math.max(0, width - filled))}]`;
}
function renderInlineMarkdownCard(summary) {
  const pct = Math.round(Math.max(0, Math.min(0.9999, summary.fillRatio)) * 100);
  const bar = renderProgressBar(summary.fillRatio, 10);
  const turnMoney = formatMoney(summary.turnCostUSD, summary.currency, summary.vndRate);
  const totalMoney = formatMoney(summary.totalSpentUSD, summary.currency, summary.vndRate);
  const remMoney = formatMoney(summary.accumulatedUSD, summary.currency, summary.vndRate);
  const itemMoney = formatMoney(summary.itemPriceUSD, summary.currency, summary.vndRate);
  const spawnedTag = summary.spawnedInTurn > 0 ? ` \xB7 **+${summary.spawnedInTurn} ch\u1ED1t l\u01B0\u1EE3t n\xE0y**` : "";
  const subTag = summary.subagentStepCount > 0 ? ` \xB7 +${summary.subagentStepCount} b\u01B0\u1EDBc subagent` : "";
  const quotaStr = formatQuotaSummaryLine(summary.quota);
  const lines = [
    `\u25C6 **X\u01AF\u1EDENG QUOTA** \xB7 \`${summary.itemName}\` (${itemMoney}) \xB7 ${bar} **${pct}%** \xB7 T\u1ED5ng **+${summary.sessionCount}** m\xF3n${spawnedTag}`,
    `  L\u01B0\u1EE3t n\xE0y **+${turnMoney}** (\`In ${formatCompactTokens(summary.turnUncachedInput)} \xB7 Cache ${formatCompactTokens(summary.turnCacheRead)} \xB7 Out ${formatCompactTokens(summary.turnOutput)}\`${subTag}) \xB7 \`${summary.model}\` (${summary.provenanceLabel})`,
    `  Phi\xEAn: **${totalMoney}** \xB7 Ph\u1EA7n d\u01B0: \`${remMoney}/${itemMoney}\`${quotaStr ? ` \xB7 H\u1EA1n m\u1EE9c: ${quotaStr}` : ""}`
  ];
  return lines.join("\n");
}
function sendOverlayEvent(event, endpointOrSocketPath, timeoutMs = 150) {
  return new Promise((resolve) => {
    const endpoint = typeof endpointOrSocketPath === "string" ? { kind: "unix", path: endpointOrSocketPath } : endpointOrSocketPath ?? getOverlayIpcEndpoint();
    if (endpoint.kind === "unix") {
      if (!endpoint.path || !fs8.existsSync(endpoint.path)) {
        resolve(false);
        return;
      }
    }
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };
    try {
      const client = endpoint.kind === "tcp" ? net.createConnection({
        host: endpoint.host ?? "127.0.0.1",
        port: endpoint.port ?? 47891
      }) : net.createConnection({ path: endpoint.path });
      client.setTimeout(timeoutMs);
      client.on("connect", () => {
        client.write(`${JSON.stringify(event)}
`, () => {
          client.end();
          finish(true);
        });
      });
      client.on("timeout", () => {
        client.destroy();
        finish(false);
      });
      client.on("error", () => {
        client.destroy();
        finish(false);
      });
    } catch {
      finish(false);
    }
  });
}
function tryAutoStartOverlay(pluginRoot) {
  const isWin = process.platform === "win32";
  if (!isWin) {
    const ep = getOverlayIpcEndpoint();
    if (ep.kind === "unix" && ep.path && fs8.existsSync(ep.path)) return;
    if (!process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) return;
  }
  const root = pluginRoot || process.env.PLUGIN_ROOT;
  if (!root) return;
  const overlayScript = path3.join(root, "native", isWin ? "overlay_win.py" : "overlay.py");
  if (!fs8.existsSync(overlayScript)) return;
  try {
    const pyCmd = isWin ? "python" : "python3";
    const child = spawn(pyCmd, [overlayScript], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        QUOTA_MEMES_PLUGIN_ROOT: root,
        QUOTA_MEMES_HOME: getDataDir()
      }
    });
    child.unref();
  } catch {
  }
}
function triggerBackgroundQuotaRefresh(dataDir, pluginRoot) {
  const root = pluginRoot || process.env.PLUGIN_ROOT;
  if (!root) return;
  const cliJs = path3.join(root, "bin", "quota-meme.mjs");
  if (!fs8.existsSync(cliJs)) return;
  try {
    const child = spawn("node", [cliJs, "status", "--refresh-quota", "--json"], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        QUOTA_MEMES_HOME: dataDir,
        QUOTA_MEMES_PLUGIN_ROOT: root
      }
    });
    child.unref();
  } catch {
  }
}
async function processHookEvent(payload, deps = {}) {
  try {
    const dataDir = deps.dataDir ?? getDataDir();
    const config = loadPluginConfig(dataDir);
    const state = loadPluginState(dataDir);
    const activeItem = getActiveCatalogItem(config, dataDir);
    const eventName = payload.hookEventName ?? "PostInvocation";
    const sender = deps.overlaySender ?? ((ev) => sendOverlayEvent(ev, deps.socketPath ?? getOverlayIpcEndpoint()));
    if (config.overlayAutoStart && !deps.skipOverlaySpawn) {
      tryAutoStartOverlay(deps.pluginRoot);
    }
    const conversationId = payload.conversationId ?? "main";
    const sessionKey = `agy:${conversationId}`;
    const appId = "antigravity-cli";
    const winInfo = deps.windowResolver ? deps.windowResolver() : resolveHyprlandWindowForPid();
    const windowAddress = winInfo?.address;
    const sessionBucket = getOrCreateSessionBucket(state, sessionKey, {
      appId,
      label: `agy \xB7 ${conversationId.slice(0, 8)}`,
      windowAddress,
      lastModel: payload.modelName ?? void 0
    });
    if (windowAddress) {
      state.windowToSession[windowAddress] = sessionKey;
    }
    if (eventName === "SessionStart") {
      savePluginState(state, dataDir);
      if (windowAddress) {
        await sender({
          type: "session_bound",
          sessionKey,
          appId,
          windowAddress,
          session: sessionBucket,
          item: activeItem
        });
      }
      return {};
    }
    const transcriptPath = payload.transcriptPath ?? "";
    if (!transcriptPath) {
      return {};
    }
    const adapter = ADAPTERS.find(
      (a) => a.canHandle({
        conversationId,
        transcriptPath,
        modelName: payload.modelName,
        includeSubagents: config.includeSubagents
      })
    ) ?? antigravityAdapter;
    const readResult = adapter.readTurnDeltas(
      {
        conversationId,
        transcriptPath,
        modelName: payload.modelName,
        includeSubagents: config.includeSubagents
      },
      state.cursors
    );
    state.cursors = readResult.updatedCursors;
    let deltaCostUSD = 0;
    let deltaInput = 0;
    let deltaCacheWrite = 0;
    let deltaCacheRead = 0;
    let deltaOutput = 0;
    let deltaThinking = 0;
    let subagentStepCount = 0;
    let latestModel = readResult.latestMainModel ?? payload.modelName ?? "unknown-model";
    let latestProvenance = "Snapshot Chu\u1EA9n";
    const recordedTurns = [];
    for (const delta of readResult.deltas) {
      const resolution = resolveCliModelPricing(
        delta.model,
        config.pricingModels,
        config.modelOverrides
      );
      const receipt = calculateCostReceipt(
        {
          uncachedInputTokens: delta.uncachedInputTokens,
          cacheWriteTokens: delta.cacheWriteTokens,
          cacheReadTokens: delta.cacheReadTokens,
          outputTokens: delta.outputTokens,
          thinkingTokens: delta.thinkingTokens,
          agenticTurns: 1
        },
        resolution.pricing
      );
      deltaCostUSD += receipt.totalPromptCostUSD;
      deltaInput += delta.uncachedInputTokens;
      deltaCacheWrite += delta.cacheWriteTokens;
      deltaCacheRead += delta.cacheReadTokens;
      deltaOutput += delta.outputTokens;
      deltaThinking += delta.thinkingTokens;
      if (delta.isSubagent) subagentStepCount += 1;
      if (!delta.isSubagent || latestModel === "unknown-model") {
        latestModel = delta.model;
        latestProvenance = resolution.provenanceLabel;
      }
      recordedTurns.push({
        id: `${delta.conversationId}:${delta.stepIndex}`,
        sessionKey,
        appId,
        timestamp: delta.createdAt,
        conversationId: delta.conversationId,
        model: delta.model,
        matchedModelId: resolution.matchedModelId,
        matchType: resolution.matchType,
        provenanceLabel: resolution.provenanceLabel,
        uncachedInputTokens: delta.uncachedInputTokens,
        cacheWriteTokens: delta.cacheWriteTokens,
        cacheReadTokens: delta.cacheReadTokens,
        outputTokens: delta.outputTokens,
        thinkingTokens: delta.thinkingTokens,
        costUSD: receipt.totalPromptCostUSD,
        isSubagent: delta.isSubagent
      });
    }
    const prevSessionMetrics = computeLiveItemMetrics(
      sessionBucket.totalSpentUSD,
      activeItem.priceUSD
    );
    const nextSessionTotal = Number(
      (sessionBucket.totalSpentUSD + deltaCostUSD).toFixed(10)
    );
    const nextSessionMetrics = computeLiveItemMetrics(
      nextSessionTotal,
      activeItem.priceUSD
    );
    const sessionSpawnCount = Math.max(
      0,
      nextSessionMetrics.count - prevSessionMetrics.count
    );
    const nextGlobalTotal = Number((state.totalSpentUSD + deltaCostUSD).toFixed(10));
    const nextGlobalMetrics = computeLiveItemMetrics(
      nextGlobalTotal,
      activeItem.priceUSD
    );
    if (deltaCostUSD > 0 || recordedTurns.length > 0) {
      sessionBucket.accumulatedUSD = nextSessionMetrics.remainderUSD;
      sessionBucket.sessionCount = nextSessionMetrics.count;
      sessionBucket.totalSpentUSD = nextSessionTotal;
      sessionBucket.totalInputTokens += deltaInput;
      sessionBucket.totalCacheWriteTokens += deltaCacheWrite;
      sessionBucket.totalCacheReadTokens += deltaCacheRead;
      sessionBucket.totalOutputTokens += deltaOutput;
      sessionBucket.totalThinkingTokens += deltaThinking;
      sessionBucket.lastModel = latestModel;
      sessionBucket.provenanceLabel = latestProvenance;
      sessionBucket.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      state.accumulatedUSD = nextGlobalMetrics.remainderUSD;
      state.sessionCount = nextGlobalMetrics.count;
      state.totalSpentUSD = nextGlobalTotal;
      state.totalInputTokens += deltaInput;
      state.totalCacheWriteTokens += deltaCacheWrite;
      state.totalCacheReadTokens += deltaCacheRead;
      state.totalOutputTokens += deltaOutput;
      state.totalThinkingTokens += deltaThinking;
      state.recentTurns = [...recordedTurns.reverse(), ...state.recentTurns].slice(
        0,
        MAX_RECENT_TURNS
      );
      const prevPending = state.pendingTurn && state.pendingTurn.conversationId === conversationId ? state.pendingTurn : {
        conversationId,
        uncachedInputTokens: 0,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        costUSD: 0,
        subagentStepCount: 0,
        model: latestModel,
        provenanceLabel: latestProvenance,
        spawnedInTurn: 0
      };
      state.pendingTurn = {
        ...prevPending,
        uncachedInputTokens: prevPending.uncachedInputTokens + deltaInput,
        cacheWriteTokens: prevPending.cacheWriteTokens + deltaCacheWrite,
        cacheReadTokens: prevPending.cacheReadTokens + deltaCacheRead,
        outputTokens: prevPending.outputTokens + deltaOutput,
        thinkingTokens: prevPending.thinkingTokens + deltaThinking,
        costUSD: Number((prevPending.costUSD + deltaCostUSD).toFixed(10)),
        subagentStepCount: prevPending.subagentStepCount + subagentStepCount,
        model: latestModel,
        provenanceLabel: latestProvenance,
        spawnedInTurn: prevPending.spawnedInTurn + sessionSpawnCount
      };
    }
    let quota = state.lastQuotaSnapshot;
    if (!deps.skipQuotaFetch && (readResult.isTerminalTurn || eventName === "Stop")) {
      if (deps.quotaFetcher) {
        quota = await deps.quotaFetcher(state.lastQuotaSnapshot, false);
        state.lastQuotaSnapshot = quota;
      } else {
        const ageMs = quota?.fetchedAt ? Date.now() - Date.parse(quota.fetchedAt) : Number.POSITIVE_INFINITY;
        if (!Number.isFinite(ageMs) || ageMs >= 6e4) {
          triggerBackgroundQuotaRefresh(dataDir, deps.pluginRoot);
        }
      }
    }
    const deltaTokens = deltaInput + deltaCacheWrite + deltaCacheRead + deltaOutput + deltaThinking;
    if (deltaTokens > 0 || sessionSpawnCount > 0) {
      const overlayEvent = {
        type: "turn_delta",
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        sessionKey,
        appId,
        windowAddress,
        deltaCostUSD,
        deltaTokens,
        model: latestModel,
        provenanceLabel: latestProvenance,
        spawnCount: sessionSpawnCount,
        accumulatedUSD: sessionBucket.accumulatedUSD,
        sessionCount: sessionBucket.sessionCount,
        totalSpentUSD: sessionBucket.totalSpentUSD,
        fillRatio: nextSessionMetrics.fillRatio,
        item: activeItem,
        quota,
        config: {
          currency: config.currency,
          vndRate: config.vndRate,
          theme: config.theme,
          language: config.language,
          uiScale: config.uiScale,
          reducedFx: config.reducedFx,
          audio: config.audio,
          alwaysShowIcon: config.alwaysShowIcon,
          offlineManualPricing: config.offlineManualPricing,
          showCountBadge: config.showCountBadge,
          fallDistancePx: config.fallDistancePx,
          defaultIconAnchor: config.defaultIconAnchor,
          windowIconOffsets: config.windowIconOffsets,
          hiddenIcons: config.hiddenIcons,
          components: config.components
        }
      };
      await sender(overlayEvent);
    }
    let output = {};
    if (eventName === "PostInvocation" && config.inlineCardEnabled && readResult.isTerminalTurn && state.pendingTurn && state.pendingTurn.costUSD > 0) {
      const pending = state.pendingTurn;
      const md = renderInlineMarkdownCard({
        itemName: activeItem.name,
        itemPriceUSD: activeItem.priceUSD,
        fillRatio: activeItem.priceUSD > 0 ? Math.min(0.999999, sessionBucket.accumulatedUSD / activeItem.priceUSD) : 0,
        accumulatedUSD: sessionBucket.accumulatedUSD,
        sessionCount: sessionBucket.sessionCount,
        totalSpentUSD: sessionBucket.totalSpentUSD,
        turnCostUSD: pending.costUSD,
        turnUncachedInput: pending.uncachedInputTokens,
        turnCacheRead: pending.cacheReadTokens,
        turnOutput: pending.outputTokens + pending.thinkingTokens,
        subagentStepCount: pending.subagentStepCount,
        model: pending.model,
        provenanceLabel: pending.provenanceLabel,
        spawnedInTurn: pending.spawnedInTurn,
        currency: config.currency,
        vndRate: config.vndRate,
        quota
      });
      state.pendingTurn = null;
      output = {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: "",
              metadata: {
                user_markdown: md
              }
            }
          }
        ]
      };
    } else if (readResult.isTerminalTurn) {
      state.pendingTurn = null;
    }
    savePluginState(state, dataDir);
    return output;
  } catch {
    return {};
  }
}

// src/engine/cliAdapters/multiAppWatcher.ts
import fs9 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
function collectRecentFiles(rootDir, maxDepth, matcher, maxAgeMs) {
  const results = [];
  if (!fs9.existsSync(rootDir)) return results;
  const now = Date.now();
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs9.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path4.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && matcher(full)) {
        try {
          const st = fs9.statSync(full);
          if (now - st.mtimeMs <= maxAgeMs) {
            results.push({ filePath: full, mtimeMs: st.mtimeMs, size: st.size });
          }
        } catch {
        }
      }
    }
  };
  walk(rootDir, 0);
  return results;
}
function discoverCandidates(maxAgeMs) {
  const home = os2.homedir();
  const out = [];
  for (const sub of ["antigravity", "antigravity-ide"]) {
    const dir = path4.join(home, ".gemini", sub, "brain");
    for (const f of collectRecentFiles(
      dir,
      4,
      (p) => p.endsWith("transcript.jsonl"),
      maxAgeMs
    )) {
      const convId = path4.basename(path4.dirname(path4.dirname(path4.dirname(f.filePath))));
      out.push({
        appId: "antigravity-desktop",
        sessionKey: `agy-desktop:${convId}`,
        conversationId: convId,
        filePath: f.filePath,
        adapter: antigravityAdapter,
        mtimeMs: f.mtimeMs,
        size: f.size
      });
    }
  }
  for (const f of collectRecentFiles(
    path4.join(home, ".claude", "projects"),
    3,
    (p) => p.endsWith(".jsonl"),
    maxAgeMs
  )) {
    const id = path4.basename(f.filePath, ".jsonl");
    out.push({
      appId: "claude-code-cli",
      sessionKey: `claude:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: claudeCodeAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size
    });
  }
  for (const f of collectRecentFiles(
    path4.join(home, ".codex", "sessions"),
    4,
    (p) => p.endsWith(".jsonl"),
    maxAgeMs
  )) {
    const id = path4.basename(f.filePath, ".jsonl");
    out.push({
      appId: "codex-cli",
      sessionKey: `codex:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: codexAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size
    });
  }
  for (const f of collectRecentFiles(
    path4.join(home, ".gemini", "tmp"),
    4,
    (p) => p.includes("/chats/") && p.endsWith(".json"),
    maxAgeMs
  )) {
    const id = path4.basename(f.filePath, ".json");
    out.push({
      appId: "gemini-cli",
      sessionKey: `gemini-cli:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: geminiCliAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size
    });
  }
  for (const [editor, appId] of [
    ["Code", "vscode-ext"],
    ["Cursor", "cursor-ext"]
  ]) {
    for (const ext of ["saoudrizwan.claude-dev", "rooveterinaryinc.roo-cline"]) {
      const tasksDir = path4.join(
        home,
        ".config",
        editor,
        "User",
        "globalStorage",
        ext,
        "tasks"
      );
      for (const f of collectRecentFiles(
        tasksDir,
        3,
        (p) => p.endsWith("ui_messages.json"),
        maxAgeMs
      )) {
        const taskId = path4.basename(path4.dirname(f.filePath));
        out.push({
          appId,
          sessionKey: `${appId}:${taskId}`,
          conversationId: taskId,
          filePath: f.filePath,
          adapter: ideExtAdapter,
          mtimeMs: f.mtimeMs,
          size: f.size
        });
      }
    }
  }
  return out;
}
function acquireWatcherPidLock() {
  const runtimeDir = process.env.XDG_RUNTIME_DIR?.trim() || os2.tmpdir();
  const pidFile = path4.join(runtimeDir, "quota-memes-watch.pid");
  try {
    if (fs9.existsSync(pidFile)) {
      const oldPid = Number.parseInt(fs9.readFileSync(pidFile, "utf8").trim(), 10);
      if (Number.isFinite(oldPid) && oldPid > 1 && oldPid !== process.pid) {
        try {
          process.kill(oldPid, "SIGTERM");
        } catch {
        }
      }
    }
    fs9.writeFileSync(pidFile, String(process.pid), "utf8");
  } catch {
  }
  return () => {
    try {
      if (fs9.existsSync(pidFile) && fs9.readFileSync(pidFile, "utf8").trim() === String(process.pid)) {
        fs9.unlinkSync(pidFile);
      }
    } catch {
    }
  };
}
async function runMultiAppWatcher(pollMs = 2500) {
  const releaseLock = acquireWatcherPidLock();
  const expectedParentPid = Number.parseInt(
    process.env.QUOTA_MEMES_WATCH_PARENT_PID ?? "",
    10
  );
  const dataDir = getDataDir();
  const seenFileState = /* @__PURE__ */ new Map();
  const initialState = loadPluginState(dataDir);
  let seeded = false;
  for (const cand of discoverCandidates(1e3 * 60 * 60 * 6)) {
    seenFileState.set(cand.filePath, { mtimeMs: cand.mtimeMs, size: cand.size });
    const res = cand.adapter.readTurnDeltas(
      {
        conversationId: cand.conversationId,
        transcriptPath: cand.filePath,
        includeSubagents: false
      },
      initialState.cursors
    );
    initialState.cursors = res.updatedCursors;
    seeded = true;
  }
  if (seeded) {
    savePluginState(initialState, dataDir);
  }
  const tick = async () => {
    try {
      const candidates = discoverCandidates(1e3 * 60 * 10);
      const changed = [];
      for (const cand of candidates) {
        const prev = seenFileState.get(cand.filePath);
        if (!prev || prev.mtimeMs !== cand.mtimeMs || prev.size !== cand.size) {
          seenFileState.set(cand.filePath, { mtimeMs: cand.mtimeMs, size: cand.size });
          changed.push(cand);
        }
      }
      if (changed.length === 0) return;
      const config = loadPluginConfig(dataDir);
      const state = loadPluginState(dataDir);
      const activeItem = getActiveCatalogItem(config, dataDir);
      const activeWindows = scanActiveAiWindows();
      let dirty = false;
      for (const cand of changed) {
        const res = cand.adapter.readTurnDeltas(
          {
            conversationId: cand.conversationId,
            transcriptPath: cand.filePath,
            includeSubagents: false
          },
          state.cursors
        );
        state.cursors = res.updatedCursors;
        if (res.deltas.length === 0) continue;
        const matchingWin = activeWindows.find((w) => w.appId === cand.appId);
        let deltaCostUSD = 0;
        let deltaTokens = 0;
        let latestModel = res.latestMainModel ?? "unknown-model";
        let latestProvenance = "Snapshot Chu\u1EA9n";
        for (const d of res.deltas) {
          const resolved = resolveCliModelPricing(
            d.model,
            config.pricingModels,
            config.modelOverrides
          );
          const receipt = calculateCostReceipt(
            {
              uncachedInputTokens: d.uncachedInputTokens,
              cacheWriteTokens: d.cacheWriteTokens,
              cacheReadTokens: d.cacheReadTokens,
              outputTokens: d.outputTokens,
              thinkingTokens: d.thinkingTokens,
              agenticTurns: 1
            },
            resolved.pricing
          );
          deltaCostUSD += receipt.totalPromptCostUSD;
          deltaTokens += d.uncachedInputTokens + d.cacheWriteTokens + d.cacheReadTokens + d.outputTokens + d.thinkingTokens;
          latestModel = d.model;
          latestProvenance = resolved.provenanceLabel;
          state.totalInputTokens += d.uncachedInputTokens;
          state.totalCacheWriteTokens += d.cacheWriteTokens;
          state.totalCacheReadTokens += d.cacheReadTokens;
          state.totalOutputTokens += d.outputTokens;
          state.totalThinkingTokens += d.thinkingTokens;
        }
        const bucket = getOrCreateSessionBucket(state, cand.sessionKey, {
          appId: cand.appId,
          label: `${cand.appId} \xB7 ${cand.conversationId.slice(0, 8)}`,
          windowAddress: matchingWin?.address,
          lastModel: latestModel,
          provenanceLabel: latestProvenance
        });
        const prevBucket = computeLiveItemMetrics(bucket.totalSpentUSD, activeItem.priceUSD);
        const nextBucketTotal = Number((bucket.totalSpentUSD + deltaCostUSD).toFixed(10));
        const nextBucket = computeLiveItemMetrics(nextBucketTotal, activeItem.priceUSD);
        const bucketSpawnCount = Math.max(0, nextBucket.count - prevBucket.count);
        bucket.accumulatedUSD = nextBucket.remainderUSD;
        bucket.sessionCount = nextBucket.count;
        bucket.totalSpentUSD = nextBucketTotal;
        if (matchingWin?.address) {
          state.windowToSession[matchingWin.address] = cand.sessionKey;
        }
        const nextGlobalTotal = Number((state.totalSpentUSD + deltaCostUSD).toFixed(10));
        const nextGlobal = computeLiveItemMetrics(nextGlobalTotal, activeItem.priceUSD);
        state.accumulatedUSD = nextGlobal.remainderUSD;
        state.sessionCount = nextGlobal.count;
        state.totalSpentUSD = nextGlobalTotal;
        dirty = true;
        const ev = {
          type: "turn_delta",
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          sessionKey: cand.sessionKey,
          appId: cand.appId,
          windowAddress: matchingWin?.address,
          deltaCostUSD,
          deltaTokens,
          model: latestModel,
          provenanceLabel: latestProvenance,
          spawnCount: bucketSpawnCount,
          accumulatedUSD: bucket.accumulatedUSD,
          sessionCount: bucket.sessionCount,
          totalSpentUSD: bucket.totalSpentUSD,
          fillRatio: nextBucket.fillRatio,
          item: activeItem,
          quota: state.lastQuotaSnapshot,
          config: {
            currency: config.currency,
            vndRate: config.vndRate,
            theme: config.theme,
            language: config.language,
            uiScale: config.uiScale,
            reducedFx: config.reducedFx,
            audio: config.audio,
            alwaysShowIcon: config.alwaysShowIcon,
            offlineManualPricing: config.offlineManualPricing,
            showCountBadge: config.showCountBadge,
            fallDistancePx: config.fallDistancePx,
            defaultIconAnchor: config.defaultIconAnchor,
            windowIconOffsets: config.windowIconOffsets,
            hiddenIcons: config.hiddenIcons,
            components: config.components
          }
        };
        await sendOverlayEvent(ev);
      }
      if (dirty) {
        savePluginState(state, dataDir);
      }
    } catch {
    }
  };
  const intervalId = setInterval(() => {
    if (Number.isFinite(expectedParentPid) && expectedParentPid > 1 && process.ppid !== expectedParentPid) {
      try {
        process.kill(expectedParentPid, 0);
      } catch {
        clearInterval(intervalId);
        releaseLock();
        process.exit(0);
      }
    }
    void tick();
  }, pollMs);
  await new Promise((resolve) => {
    const stop = () => {
      clearInterval(intervalId);
      releaseLock();
      resolve();
    };
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
  });
}

// src/engine/priceRegistry.ts
var PRICE_EPSILON = 1e-6;
var NOISE_MODEL_PATTERN = /(embedding|embed|tts|audio|speech|realtime|whisper|transcribe|image|imagen|dall-e|video|veo|sora|moderation|search|healthcare|nano-banana|omni|preview|latest|free|extended|batch|tee|nitro|floor|online|beta|202[4-9]-\d{2}-\d{2}|202[4-9]\d{4})/i;
function parsePerMillionPrice(raw) {
  if (raw === null || raw === void 0 || typeof raw === "boolean") {
    return null;
  }
  if (typeof raw === "string" && raw.trim() === "") {
    return null;
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Number((numeric * 1e6).toFixed(6));
}
function parseDirectPerMillion(raw) {
  if (raw === null || raw === void 0 || typeof raw === "boolean") {
    return null;
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Number(numeric.toFixed(6));
}
function canonicalKey(rawId) {
  return rawId.trim().toLowerCase().replace(/^(anthropic|openai|google|deepseek|x-ai|xai)\//, "").replace(/(\d)-(\d)/g, "$1.$2");
}
function getOfficialUrl(provider) {
  if (provider === "Custom") return "";
  return OFFICIAL_PRICING_URLS[provider] ?? "";
}
function normalizeOpenRouterModels(payload, baseModels, nowIso) {
  const data = payload?.data;
  if (!Array.isArray(data)) {
    return baseModels.map((m) => ({ ...m }));
  }
  const remoteById = /* @__PURE__ */ new Map();
  const remoteByCanon = /* @__PURE__ */ new Map();
  for (const item of data) {
    if (item && typeof item === "object" && typeof item.id === "string") {
      const id = item.id;
      remoteById.set(id, item);
      if (!id.includes(":")) {
        remoteByCanon.set(canonicalKey(id), item);
      }
    }
  }
  return baseModels.map((baseModel) => {
    const remote = (baseModel.openRouterId ? remoteById.get(baseModel.openRouterId) : void 0) ?? remoteById.get(baseModel.id) ?? remoteByCanon.get(canonicalKey(baseModel.id));
    if (!remote || !remote.pricing || typeof remote.pricing !== "object") {
      return { ...baseModel };
    }
    const priceIn = parsePerMillionPrice(remote.pricing.prompt);
    const priceOut = parsePerMillionPrice(remote.pricing.completion);
    if (priceIn === null || priceOut === null) {
      return { ...baseModel };
    }
    const parsedCacheRead = parsePerMillionPrice(remote.pricing.input_cache_read);
    const parsedCacheWrite = parsePerMillionPrice(remote.pricing.input_cache_write);
    const contextWindow = typeof remote.context_length === "number" && Number.isFinite(remote.context_length) && remote.context_length > 0 ? Math.round(remote.context_length) : baseModel.contextWindow;
    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: parsedCacheRead ?? baseModel.priceCacheRead,
      priceCacheWrite: parsedCacheWrite ?? baseModel.priceCacheWrite,
      contextWindow,
      source: "openrouter",
      updatedAt: nowIso
    };
  });
}
function discoverOpenRouterModels(payload, baseModels, nowIso) {
  const updated = normalizeOpenRouterModels(payload, baseModels, nowIso);
  const data = payload?.data;
  if (!Array.isArray(data)) {
    return { models: updated, addedModels: [] };
  }
  const providerMap = {
    anthropic: "Anthropic",
    openai: "OpenAI",
    google: "Google",
    deepseek: "DeepSeek",
    "x-ai": "xAI"
  };
  const existingKeys = new Set(updated.map((m) => canonicalKey(m.id)));
  const buckets = /* @__PURE__ */ new Map();
  for (const raw of data) {
    if (!raw || typeof raw.id !== "string" || raw.id.includes(":")) continue;
    const [provSlug, ...rest] = raw.id.split("/");
    const provider = providerMap[provSlug];
    if (!provider || rest.length === 0) continue;
    const slug = rest.join("/");
    if (NOISE_MODEL_PATTERN.test(slug)) continue;
    const canon = canonicalKey(slug);
    if (existingKeys.has(canon)) continue;
    const priceIn = parsePerMillionPrice(raw.pricing?.prompt);
    const priceOut = parsePerMillionPrice(raw.pricing?.completion);
    if (priceIn === null || priceOut === null || priceIn === 0 && priceOut === 0) continue;
    const priceCacheRead = parsePerMillionPrice(raw.pricing?.input_cache_read) ?? Number((priceIn * 0.1).toFixed(4));
    const priceCacheWrite = parsePerMillionPrice(raw.pricing?.input_cache_write) ?? priceIn;
    const rawName = typeof raw.name === "string" ? raw.name.replace(/^[^:]+:\s*/, "").trim() : slug;
    const ctx = typeof raw.context_length === "number" && raw.context_length > 0 ? Math.round(raw.context_length) : 2e5;
    const model = {
      id: canon,
      openRouterId: raw.id,
      name: rawName || slug,
      provider,
      priceIn,
      priceCacheWrite,
      priceCacheRead,
      priceOut,
      contextWindow: ctx,
      source: "openrouter",
      updatedAt: nowIso,
      officialPricingUrl: getOfficialUrl(provider)
    };
    const arr = buckets.get(provider) ?? [];
    arr.push({ created: Number(raw.created ?? 0) || 0, model });
    buckets.set(provider, arr);
  }
  const addedModels = [];
  for (const rows of buckets.values()) {
    rows.sort((a, b) => b.created - a.created);
    for (const r of rows.slice(0, 6)) {
      if (!existingKeys.has(r.model.id)) {
        existingKeys.add(r.model.id);
        addedModels.push(r.model);
      }
    }
  }
  return {
    models: [...addedModels, ...updated],
    addedModels
  };
}
function normalizeModelsDevModels(payload, baseModels, nowIso, options = {}) {
  if (!payload || typeof payload !== "object") {
    return { models: baseModels.map((m) => ({ ...m })), addedModels: [] };
  }
  const providerBuckets = [
    { key: "google", provider: "Google", orPrefix: "google" },
    { key: "anthropic", provider: "Anthropic", orPrefix: "anthropic" },
    { key: "openai", provider: "OpenAI", orPrefix: "openai" },
    { key: "deepseek", provider: "DeepSeek", orPrefix: "deepseek" },
    { key: "xai", provider: "xAI", orPrefix: "x-ai" }
  ];
  const remoteByCanon = /* @__PURE__ */ new Map();
  const discoveredByProvider = /* @__PURE__ */ new Map();
  for (const pb of providerBuckets) {
    const provObj = payload[pb.key];
    const mods = provObj?.models;
    if (!mods || typeof mods !== "object") continue;
    for (const [rawKey, entry] of Object.entries(mods)) {
      if (!entry || typeof entry !== "object") continue;
      const canon = canonicalKey(rawKey);
      if (!remoteByCanon.has(canon)) {
        remoteByCanon.set(canon, { entry, provider: pb.provider, orPrefix: pb.orPrefix, rawKey });
      }
      if (!options.discoverNew) continue;
      if (NOISE_MODEL_PATTERN.test(rawKey)) continue;
      const priceIn = parseDirectPerMillion(entry.cost?.input);
      const priceOut = parseDirectPerMillion(entry.cost?.output);
      if (priceIn === null || priceOut === null || priceIn === 0 && priceOut === 0) continue;
      const priceCacheRead = parseDirectPerMillion(entry.cost?.cache_read) ?? Number((priceIn * 0.1).toFixed(4));
      const priceCacheWrite = parseDirectPerMillion(entry.cost?.cache_write) ?? priceIn;
      const ctx = typeof entry.limit?.context === "number" && entry.limit.context > 0 ? Math.round(entry.limit.context) : 2e5;
      const releaseDate = typeof entry.release_date === "string" ? entry.release_date : "";
      const displayName = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : rawKey;
      const model = {
        id: canon,
        openRouterId: `${pb.orPrefix}/${canon}`,
        name: displayName,
        provider: pb.provider,
        priceIn,
        priceCacheWrite,
        priceCacheRead,
        priceOut,
        contextWindow: ctx,
        source: "models-dev",
        updatedAt: nowIso,
        officialPricingUrl: getOfficialUrl(pb.provider)
      };
      const arr = discoveredByProvider.get(pb.provider) ?? [];
      arr.push({ releaseDate, model });
      discoveredByProvider.set(pb.provider, arr);
    }
  }
  const updated = baseModels.map((baseModel) => {
    const hit = remoteByCanon.get(canonicalKey(baseModel.id));
    if (!hit) return { ...baseModel };
    const priceIn = parseDirectPerMillion(hit.entry.cost?.input);
    const priceOut = parseDirectPerMillion(hit.entry.cost?.output);
    if (priceIn === null || priceOut === null) return { ...baseModel };
    const priceCacheRead = parseDirectPerMillion(hit.entry.cost?.cache_read);
    const priceCacheWrite = parseDirectPerMillion(hit.entry.cost?.cache_write);
    const ctx = typeof hit.entry.limit?.context === "number" && hit.entry.limit.context > 0 ? Math.round(hit.entry.limit.context) : baseModel.contextWindow;
    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: priceCacheRead ?? baseModel.priceCacheRead,
      priceCacheWrite: priceCacheWrite ?? baseModel.priceCacheWrite,
      contextWindow: ctx,
      source: "models-dev",
      updatedAt: nowIso
    };
  });
  const existingKeys = new Set(updated.map((m) => canonicalKey(m.id)));
  const addedModels = [];
  if (options.discoverNew) {
    for (const rows of discoveredByProvider.values()) {
      rows.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
      for (const r of rows.slice(0, 8)) {
        if (!existingKeys.has(r.model.id)) {
          existingKeys.add(r.model.id);
          addedModels.push(r.model);
        }
      }
    }
  }
  return {
    models: [...addedModels, ...updated],
    addedModels
  };
}
var LITELLM_REGIONAL_PREFIX = /^(us|eu|jp|apac|in|au|ca|us-gov|global)\.|^(bedrock|vertex|azure|openrouter|together|fireworks|groq|perplexity|cohere|mistral)\//i;
function inferProviderFromLiteLLM(key, rawProv) {
  const k = key.toLowerCase();
  const p = typeof rawProv === "string" ? rawProv.toLowerCase() : "";
  if (k.startsWith("claude") || p === "anthropic") return "Anthropic";
  if (k.startsWith("gpt-") || k.startsWith("o3") || k.startsWith("o4") || p === "openai") return "OpenAI";
  if (k.startsWith("gemini-") || p === "gemini") return "Google";
  if (k.startsWith("deepseek") || p === "deepseek") return "DeepSeek";
  if (k.startsWith("grok") || p === "xai") return "xAI";
  return null;
}
function discoverLiteLLMModels(payload, baseModels, nowIso) {
  if (!payload || typeof payload !== "object") {
    return { models: baseModels.map((m) => ({ ...m })), addedModels: [] };
  }
  const remoteByCanon = /* @__PURE__ */ new Map();
  const discovered = [];
  const existingKeys = new Set(baseModels.map((m) => canonicalKey(m.id)));
  for (const [rawKey, val] of Object.entries(payload)) {
    if (!val || typeof val !== "object") continue;
    if (rawKey.includes("/") || LITELLM_REGIONAL_PREFIX.test(rawKey)) continue;
    const entry = val;
    const canon = canonicalKey(rawKey);
    if (!remoteByCanon.has(canon)) {
      remoteByCanon.set(canon, entry);
    }
    if (NOISE_MODEL_PATTERN.test(rawKey) || existingKeys.has(canon)) continue;
    const provider = inferProviderFromLiteLLM(rawKey, entry.litellm_provider);
    if (!provider) continue;
    const priceIn = parsePerMillionPrice(entry.input_cost_per_token);
    const priceOut = parsePerMillionPrice(entry.output_cost_per_token);
    if (priceIn === null || priceOut === null || priceIn === 0 && priceOut === 0) continue;
    const priceCacheRead = parsePerMillionPrice(entry.cache_read_input_token_cost) ?? Number((priceIn * 0.1).toFixed(4));
    const priceCacheWrite = parsePerMillionPrice(entry.cache_creation_input_token_cost) ?? priceIn;
    const ctx = typeof entry.max_input_tokens === "number" && entry.max_input_tokens > 0 ? Math.round(entry.max_input_tokens) : 2e5;
    if (discovered.length < 24) {
      existingKeys.add(canon);
      discovered.push({
        id: canon,
        name: rawKey,
        provider,
        priceIn,
        priceCacheWrite,
        priceCacheRead,
        priceOut,
        contextWindow: ctx,
        source: "litellm-live",
        updatedAt: nowIso,
        officialPricingUrl: getOfficialUrl(provider)
      });
    }
  }
  const updated = baseModels.map((baseModel) => {
    const entry = remoteByCanon.get(canonicalKey(baseModel.id));
    if (!entry) return { ...baseModel };
    const priceIn = parsePerMillionPrice(entry.input_cost_per_token);
    const priceOut = parsePerMillionPrice(entry.output_cost_per_token);
    if (priceIn === null || priceOut === null) return { ...baseModel };
    const priceCacheRead = parsePerMillionPrice(entry.cache_read_input_token_cost);
    const priceCacheWrite = parsePerMillionPrice(entry.cache_creation_input_token_cost);
    const ctx = typeof entry.max_input_tokens === "number" && entry.max_input_tokens > 0 ? Math.round(entry.max_input_tokens) : baseModel.contextWindow;
    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: priceCacheRead ?? baseModel.priceCacheRead,
      priceCacheWrite: priceCacheWrite ?? baseModel.priceCacheWrite,
      contextWindow: ctx,
      source: "litellm-live",
      updatedAt: nowIso
    };
  });
  return {
    models: [...discovered, ...updated],
    addedModels: discovered
  };
}
function pricesDiffer(a, b) {
  return Math.abs(a - b) > PRICE_EPSILON;
}
function computePriceDiffs(currentModels, candidateModels) {
  const candidateById = new Map(candidateModels.map((m) => [m.id, m]));
  const diffs = [];
  for (const current of currentModels) {
    if (current.isCustomOverride === true) {
      continue;
    }
    const candidate = candidateById.get(current.id);
    if (!candidate) {
      continue;
    }
    if (pricesDiffer(current.priceIn, candidate.priceIn) || pricesDiffer(current.priceCacheWrite, candidate.priceCacheWrite) || pricesDiffer(current.priceCacheRead, candidate.priceCacheRead) || pricesDiffer(current.priceOut, candidate.priceOut)) {
      diffs.push({
        modelId: current.id,
        modelName: current.name,
        oldPricing: {
          priceIn: current.priceIn,
          priceCacheWrite: current.priceCacheWrite,
          priceCacheRead: current.priceCacheRead,
          priceOut: current.priceOut
        },
        newPricing: {
          priceIn: candidate.priceIn,
          priceCacheWrite: candidate.priceCacheWrite,
          priceCacheRead: candidate.priceCacheRead,
          priceOut: candidate.priceOut
        }
      });
    }
  }
  return diffs;
}
function applyPriceDiffs(currentModels, diffs, options) {
  const diffById = new Map(diffs.map((d) => [d.modelId, d]));
  const nextSource = options?.source ?? "openrouter";
  const nextUpdatedAt = options?.updatedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  return currentModels.map((model) => {
    if (model.isCustomOverride) {
      return model;
    }
    const diff = diffById.get(model.id);
    if (!diff) {
      return model;
    }
    return {
      ...model,
      priceIn: diff.newPricing.priceIn,
      priceCacheWrite: diff.newPricing.priceCacheWrite,
      priceCacheRead: diff.newPricing.priceCacheRead,
      priceOut: diff.newPricing.priceOut,
      source: nextSource,
      updatedAt: nextUpdatedAt
    };
  });
}
function buildOfflineFallbackModels(currentModels) {
  const currentById = new Map(currentModels.map((m) => [m.id, m]));
  const merged = SNAPSHOT_MODELS.map((snapshot) => {
    const existing = currentById.get(snapshot.id);
    if (existing?.isCustomOverride) {
      return { ...existing };
    }
    return { ...snapshot };
  });
  const snapshotIds = new Set(SNAPSHOT_MODELS.map((m) => m.id));
  for (const current of currentModels) {
    if (!snapshotIds.has(current.id)) {
      merged.push({ ...current });
    }
  }
  return merged;
}
async function fetchJsonWithTimeout(url, fetchFn, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
async function syncModelPrices(currentModels, options) {
  const syncedAt = (options.nowIso ?? (() => (/* @__PURE__ */ new Date()).toISOString()))();
  if (options.offlineOnly) {
    return {
      status: "locked",
      models: currentModels,
      diffs: [],
      addedModels: [],
      syncedAt,
      errorMessage: "offline-manual-mode"
    };
  }
  if (options.locked) {
    return {
      status: "locked",
      models: currentModels,
      diffs: [],
      addedModels: [],
      syncedAt
    };
  }
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 1e4;
  const requestedSource = options.source ?? "openrouter";
  const discoverNew = Boolean(options.discoverNew);
  const applyImmediately = Boolean(options.applyImmediately);
  const attemptOrder = requestedSource === "auto" ? ["models-dev", "openrouter", "litellm"] : [requestedSource];
  let lastError = "Network error";
  for (const target of attemptOrder) {
    try {
      let candidateModels;
      let addedModels = [];
      let sourceUsed;
      if (target === "models-dev") {
        const payload = await fetchJsonWithTimeout(MODELS_DEV_API_URL, fetchFn, timeoutMs);
        const res = normalizeModelsDevModels(payload, currentModels, syncedAt, { discoverNew });
        candidateModels = res.models;
        addedModels = res.addedModels;
        sourceUsed = "models-dev";
      } else if (target === "litellm") {
        const payload = await fetchJsonWithTimeout(LITELLM_PRICING_URL, fetchFn, timeoutMs);
        const res = discoverLiteLLMModels(payload, currentModels, syncedAt);
        candidateModels = res.models;
        addedModels = discoverNew ? res.addedModels : [];
        if (!discoverNew) {
          candidateModels = candidateModels.filter(
            (m) => currentModels.some((c) => c.id === m.id)
          );
        }
        sourceUsed = "litellm-live";
      } else {
        const payload = await fetchJsonWithTimeout(OPENROUTER_MODELS_URL, fetchFn, timeoutMs);
        const rawData = payload?.data;
        if (!Array.isArray(rawData)) {
          throw new Error("Invalid OpenRouter payload");
        }
        if (discoverNew) {
          const res = discoverOpenRouterModels(payload, currentModels, syncedAt);
          candidateModels = res.models;
          addedModels = res.addedModels;
        } else {
          candidateModels = normalizeOpenRouterModels(payload, currentModels, syncedAt);
        }
        sourceUsed = "openrouter";
      }
      const diffs = computePriceDiffs(currentModels, candidateModels);
      if (applyImmediately) {
        const appliedExisting = applyPriceDiffs(
          currentModels.map((m) => {
            if (m.isCustomOverride) return m;
            const match = candidateModels.find((c) => c.id === m.id);
            return match ? { ...m, contextWindow: match.contextWindow, source: sourceUsed, updatedAt: syncedAt } : m;
          }),
          diffs,
          { source: sourceUsed, updatedAt: syncedAt }
        );
        return {
          status: "synced",
          models: [...addedModels, ...appliedExisting],
          diffs,
          addedModels,
          sourceUsed,
          syncedAt
        };
      }
      if (diffs.length > 0) {
        return {
          status: "synced",
          models: currentModels,
          diffs,
          addedModels,
          sourceUsed,
          syncedAt
        };
      }
      const preserved = candidateModels.map((candidate) => {
        const prev = currentModels.find((m) => m.id === candidate.id);
        return prev?.isCustomOverride ? { ...prev } : candidate;
      });
      return {
        status: "synced",
        models: preserved,
        diffs: [],
        addedModels,
        sourceUsed,
        syncedAt
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error";
    }
  }
  return {
    status: "offline-fallback",
    models: buildOfflineFallbackModels(currentModels),
    diffs: [],
    addedModels: [],
    syncedAt,
    errorMessage: lastError
  };
}

// src/cli/cliEntry.ts
var PYTHON_BIN = process.platform === "win32" ? "python" : "python3";
function resolvePluginRoot() {
  if (process.env.QUOTA_MEMES_PLUGIN_ROOT) {
    return process.env.QUOTA_MEMES_PLUGIN_ROOT;
  }
  const scriptDir = path5.dirname(fileURLToPath(import.meta.url));
  return path5.resolve(scriptDir, "..");
}
function toOverlayConfigSlice(config) {
  return {
    currency: config.currency,
    vndRate: config.vndRate,
    theme: config.theme,
    language: config.language,
    uiScale: config.uiScale,
    reducedFx: config.reducedFx,
    audio: config.audio,
    alwaysShowIcon: config.alwaysShowIcon,
    offlineManualPricing: config.offlineManualPricing,
    showCountBadge: config.showCountBadge,
    fallDistancePx: config.fallDistancePx,
    defaultIconAnchor: config.defaultIconAnchor,
    windowIconOffsets: config.windowIconOffsets,
    hiddenIcons: config.hiddenIcons,
    components: config.components
  };
}
function printHelp(lang = "vi") {
  const help = lang === "en" ? [
    "Quota Memes \u2014 CLI (quota-meme)",
    "",
    "Usage:",
    "  quota-meme status [--json] [--no-quota] [--refresh-quota]",
    "  quota-meme apps [--json]                       List tracked AI CLI/Desktop windows",
    "  quota-meme item [id | list]                    List or switch active conversion item",
    "  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|custom <slot> <file|clear>|test]",
    "  quota-meme lang <vi | en>                      Switch language (Vietnamese / English)",
    "  quota-meme always-show <on | off>              Always show item on screen (even at 0 tokens)",
    "  quota-meme offline <on | off>                  Offline manual pricing mode (block OpenRouter)",
    "  quota-meme icon-size <44-112>                  Set overlay icon size in pixels",
    "  quota-meme icon-opacity <35-100>               Set overlay icon opacity (%)",
    "  quota-meme icon <list|hide <key>|show <key|all>> Hide or restore individual window icons",
    "  quota-meme component <key> <on | off>          Toggle any visible UI/overlay component",
    "  quota-meme fall <px | bottom>                  Set max fall height (0/bottom = window floor)",
    "  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>",
    "  quota-meme badge|inline|reduced-fx <on | off>  Toggle display flags",
    "  quota-meme theme <light | dark>                Switch Light / Dark theme",
    "  quota-meme currency <usd | vnd>                Switch display currency",
    "  quota-meme sync [--apply]                      Sync model prices from OpenRouter",
    "  quota-meme lock | unlock                       Lock / unlock pricing",
    "  quota-meme reset [sessionKey | all] [--json]   Reset one or all sessions",
    "  quota-meme studio                              Open native Settings window (Linux GTK / Windows)",
    "  quota-meme overlay start|stop|status|test [N] [windowAddr]"
  ] : [
    "X\u01B0\u1EDFng Quy \u0110\u1ED5i Token \u2014 CLI (quota-meme)",
    "",
    "C\xE1ch d\xF9ng:",
    "  quota-meme status [--json] [--no-quota] [--refresh-quota]",
    "  quota-meme apps [--json]                       Li\u1EC7t k\xEA c\xE1c c\u1EEDa s\u1ED5 AI CLI/Desktop \u0111ang m\u1EDF",
    "  quota-meme item [id | list]                    Xem danh s\xE1ch ho\u1EB7c \u0111\u1ED5i v\u1EADt ph\u1EA9m quy \u0111\u1ED5i",
    "  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|custom <slot> <file|clear>|test]",
    "  quota-meme lang <vi | en>                      Chuy\u1EC3n ng\xF4n ng\u1EEF Ti\u1EBFng Vi\u1EC7t / English",
    "  quota-meme always-show <on | off>              Lu\xF4n hi\u1EC7n icon tr\xEAn m\xE0n h\xECnh (k\u1EC3 c\u1EA3 0 token)",
    "  quota-meme offline <on | off>                  Ch\u1EBF \u0111\u1ED9 Ngo\u1EA1i tuy\u1EBFn (t\u1EAFt \u0111\u1ED3ng b\u1ED9 OpenRouter)",
    "  quota-meme icon-size <44-112>                  Ch\u1EC9nh k\xEDch th\u01B0\u1EDBc icon Overlay (px)",
    "  quota-meme icon-opacity <35-100>               Ch\u1EC9nh \u0111\u1ED9 r\xF5 n\xE9t icon (%)",
    "  quota-meme icon <list|hide <key>|show <key|all>> \u1EA8n ho\u1EB7c hi\u1EC7n l\u1EA1i t\u1EEBng icon ri\xEAng l\u1EBB",
    "  quota-meme component <key> <on | off>          B\u1EADt / t\u1EAFt t\u1EEBng component hi\u1EC3n th\u1ECB",
    "  quota-meme fall <px | bottom>                  Ch\u1EC9nh \u0111\u1ED9 cao r\u01A1i (bottom/0 = ch\u1EA1m \u0111\xE1y)",
    "  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>",
    "  quota-meme badge|inline|reduced-fx <on | off>  B\u1EADt / t\u1EAFt c\xE1c t\xF9y ch\u1ECDn hi\u1EC3n th\u1ECB",
    "  quota-meme theme <light | dark>                \u0110\u1ED5i giao di\u1EC7n S\xE1ng / T\u1ED1i",
    "  quota-meme currency <usd | vnd>                \u0110\u1ED5i \u0111\u01A1n v\u1ECB ti\u1EC1n t\u1EC7 hi\u1EC3n th\u1ECB",
    "  quota-meme sync [--apply]                      \u0110\u1ED3ng b\u1ED9 b\u1EA3ng gi\xE1 t\u1EEB OpenRouter",
    "  quota-meme lock | unlock                       Kh\xF3a / m\u1EDF kh\xF3a b\u1EA3ng gi\xE1",
    "  quota-meme reset [sessionKey | all] [--json]   \u0110\u1EB7t l\u1EA1i 1 phi\xEAn ho\u1EB7c to\xE0n b\u1ED9 phi\xEAn",
    "  quota-meme studio                              M\u1EDF c\u1EEDa s\u1ED5 C\xE0i \u0111\u1EB7t Native (Linux GTK / Windows)",
    "  quota-meme overlay start|stop|status|test [N] [windowAddr]"
  ];
  process.stdout.write(`${help.join("\n")}
`);
}
async function notifyConfigChanged() {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  await sendOverlayEvent({
    type: "config_updated",
    config: {
      ...toOverlayConfigSlice(config),
      selectedItemId: config.selectedItemId
    },
    item
  });
}
async function handleStatus(args) {
  const asJson = args.includes("--json");
  const refreshQuota = args.includes("--refresh-quota");
  const noQuota = args.includes("--no-quota");
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const state = loadPluginState(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  const customItems = loadCustomItemsFile(dataDir);
  let quota = state.lastQuotaSnapshot;
  if (!noQuota) {
    quota = await fetchAgyUsageQuota(state.lastQuotaSnapshot, {
      forceRefresh: refreshQuota
    });
    if (quota) {
      state.lastQuotaSnapshot = quota;
      savePluginState(state, dataDir);
    }
  }
  const overlayRunning = await sendOverlayEvent({ type: "ping" });
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ config, state, item, customItems, overlayRunning }, null, 2)}
`
    );
    return;
  }
  const liveGlobal = state.totalSpentUSD > 0 ? computeLiveItemMetrics(state.totalSpentUSD, item.priceUSD) : {
    count: state.sessionCount,
    remainderUSD: state.accumulatedUSD,
    fillRatio: item.priceUSD > 0 ? Math.min(0.9999, state.accumulatedUSD / item.priceUSD) : 0
  };
  const fillRatio = liveGlobal.fillRatio;
  const pct = Math.round(fillRatio * 100);
  const bar = renderProgressBar(fillRatio, 12);
  const quotaLine = formatQuotaSummaryLine(quota);
  const sessionCountActive = Object.keys(state.sessions).length;
  const fallLabel = config.fallDistancePx > 0 ? `${config.fallDistancePx}px (m\u1EDD gi\u1EEFa ch\u1EEBng)` : "Ch\u1EA1m \u0111\xE1y c\u1EEDa s\u1ED5";
  const lines = [
    `\u25C6 X\u01AF\u1EDENG QUOTA \xB7 ${item.name} (${formatMoney(item.priceUSD, config.currency, config.vndRate)})`,
    `  T\u1ED5ng h\u1EE3p: ${bar} ${pct}% \xB7 +${liveGlobal.count} m\xF3n \xB7 ${sessionCountActive} phi\xEAn \u0111\u1ED9c l\u1EADp`,
    `  Chi ph\xED:  ${formatMoney(state.totalSpentUSD, config.currency, config.vndRate)} \xB7 In ${formatCompactTokens(state.totalInputTokens)} \xB7 Cache ${formatCompactTokens(state.totalCacheReadTokens)} \xB7 Out ${formatCompactTokens(state.totalOutputTokens + state.totalThinkingTokens)}`,
    `  H\u1EA1n m\u1EE9c:  ${quotaLine || "Ch\u01B0a c\xF3 d\u1EEF li\u1EC7u agy usage"}`,
    `  Hi\u1EC3n th\u1ECB: Overlay ${overlayRunning ? "\u0110ang ch\u1EA1y" : "\u0110\xE3 t\u1EAFt"} \xB7 R\u01A1i: ${fallLabel} \xB7 S\u1ED1 \u0111\u1EBFm: ${config.showCountBadge ? "B\u1EADt" : "T\u1EAFt"} \xB7 Th\u1EBB ch\u1EEF CLI: ${config.inlineCardEnabled ? "B\u1EADt" : "T\u1EAFt"}`,
    `  \xC2m thanh: ${config.audio.muted ? "T\u1EAFt" : `${config.audio.masterVolume}% (${config.audio.timbre})`} \xB7 UI:${config.audio.enableUiTactile ? "B\u1EADt" : "T\u1EAFt"} \xB7 Ch\u1ED1t:${config.audio.enableProgressAndStamp ? "B\u1EADt" : "T\u1EAFt"} \xB7 M\u01B0a:${config.audio.enableRainBounce ? "B\u1EADt" : "T\u1EAFt"}`
  ];
  process.stdout.write(`${lines.join("\n")}
`);
}
async function handleApps(args) {
  const asJson = args.includes("--json");
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const state = loadPluginState(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  const windows = scanActiveAiWindows();
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ windows, sessions: state.sessions, windowToSession: state.windowToSession }, null, 2)}
`
    );
    return;
  }
  if (windows.length === 0) {
    process.stdout.write("Kh\xF4ng ph\xE1t hi\u1EC7n c\u1EEDa s\u1ED5 AI CLI/Desktop n\xE0o \u0111ang m\u1EDF tr\xEAn Hyprland.\n");
    return;
  }
  process.stdout.write(`Ph\xE1t hi\u1EC7n ${windows.length} c\u1EEDa s\u1ED5 AI \u0111ang m\u1EDF:
`);
  for (const w of windows) {
    const sKey = state.windowToSession[w.address];
    const bucket = sKey ? state.sessions[sKey] : void 0;
    const liveBucket = bucket && bucket.totalSpentUSD > 0 ? computeLiveItemMetrics(bucket.totalSpentUSD, item.priceUSD) : null;
    const pct = liveBucket ? Math.round(liveBucket.fillRatio * 100) : bucket && item.priceUSD > 0 ? Math.round(Math.min(0.9999, bucket.accumulatedUSD / item.priceUSD) * 100) : 0;
    const count = liveBucket ? liveBucket.count : bucket?.sessionCount ?? 0;
    process.stdout.write(
      `  - [${w.appId}] ${w.address} (ws:${w.workspaceId} ${w.width}x${w.height}) \xB7 ${pct}% \xB7 +${count} ${item.name}
`
    );
  }
}
async function handleItem(args) {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const all = getAllCatalogItems(dataDir);
  const target = args[0];
  if (!target || target === "list") {
    for (const it of all) {
      const marker = it.id === config.selectedItemId ? "*" : " ";
      const money = formatMoney(it.priceUSD, config.currency, config.vndRate);
      process.stdout.write(`${marker} ${it.id.padEnd(16)} ${it.name} (${money})
`);
    }
    return;
  }
  const found = all.find(
    (it) => it.id.toLowerCase() === target.toLowerCase() || it.name.toLowerCase() === target.toLowerCase()
  );
  if (!found) {
    process.stderr.write(`Kh\xF4ng t\xECm th\u1EA5y v\u1EADt ph\u1EA9m "${target}". Ch\u1EA1y "quota-meme item list" \u0111\u1EC3 xem danh s\xE1ch.
`);
    process.exitCode = 1;
    return;
  }
  config.selectedItemId = found.id;
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `\u0110\xE3 ch\u1ECDn v\u1EADt ph\u1EA9m: ${found.name} (${formatMoney(found.priceUSD, config.currency, config.vndRate)})
`
  );
}
function parseOnOff(val) {
  if (!val) return null;
  const v = val.toLowerCase();
  if (["on", "true", "1", "bat", "b\u1EADt", "enable"].includes(v)) return true;
  if (["off", "false", "0", "tat", "t\u1EAFt", "disable"].includes(v)) return false;
  return null;
}
async function handleAudio(args) {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const sub = (args[0] || "").toLowerCase();
  if (!sub || sub === "status") {
    const a = config.audio;
    process.stdout.write(
      `\xC2m thanh: ${a.muted ? "\u0110ang t\u1EAFt" : `\u0110ang b\u1EADt (${a.masterVolume}%)`} \xB7 Ch\u1EA5t \xE2m: ${a.timbre} \xB7 UI: ${a.enableUiTactile ? "B\u1EADt" : "T\u1EAFt"} \xB7 T\xEDch l\u0169y/Ch\u1ED1t: ${a.enableProgressAndStamp ? "B\u1EADt" : "T\u1EAFt"} \xB7 M\u01B0a n\u1EA3y: ${a.enableRainBounce ? "B\u1EADt" : "T\u1EAFt"}
`
    );
    return;
  }
  if (sub === "mute" || sub === "off") {
    config.audio.muted = true;
  } else if (sub === "unmute" || sub === "on") {
    config.audio.muted = false;
  } else if (sub === "volume" || sub === "vol") {
    const v = Number.parseInt(args[1] ?? "", 10);
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      process.stderr.write("\xC2m l\u01B0\u1EE3ng ph\u1EA3i l\xE0 s\u1ED1 t\u1EEB 0 \u0111\u1EBFn 100.\n");
      process.exitCode = 1;
      return;
    }
    config.audio.masterVolume = v;
    if (v > 0) config.audio.muted = false;
  } else if (sub === "bundle" || sub === "pack") {
    config.audio = normalizeAudioBundles(config.audio);
    const bundles = config.audio.soundBundles;
    const action = (args[1] || "list").toLowerCase();
    if (action === "list") {
      for (const b of Object.values(bundles)) {
        const mark = b.id === config.audio.activeBundleId ? "*" : " ";
        const filesCount = Object.keys(b.customFiles).length;
        process.stdout.write(
          ` ${mark} ${b.id.padEnd(20)} ${b.name} (${b.isCustom ? `custom, fallback=${b.baseStyle}` : "built-in"}, ${filesCount} file)
`
        );
      }
      return;
    }
    if (action === "create") {
      const fbIdx = args.indexOf("--fallback");
      const fallbackRaw = fbIdx >= 0 && args[fbIdx + 1] ? args[fbIdx + 1].toLowerCase() : "silent";
      const fallback = fallbackRaw === "silent" || isBuiltInBundleId(fallbackRaw) ? fallbackRaw : "silent";
      const nameTokens = args.slice(2).filter((_a, i) => {
        const absIdx = i + 2;
        return absIdx !== fbIdx && absIdx !== fbIdx + 1;
      });
      const bundleName = nameTokens.join(" ").trim();
      if (!bundleName) {
        process.stderr.write("Usage: quota-meme audio bundle create <name> [--fallback silent|water|wood-paper|arcade-8bit|minimal]\n");
        process.exitCode = 1;
        return;
      }
      const created = createCustomSoundBundle(bundleName, fallback);
      bundles[created.id] = created;
      config.audio.activeBundleId = created.id;
      config.audio = normalizeAudioBundles(config.audio);
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 t\u1EA1o & k\xEDch ho\u1EA1t g\xF3i \xE2m thanh "${created.name}" (${created.id}, fallback=${created.baseStyle}).
`);
      return;
    }
    if (action === "delete") {
      const targetId2 = args[2] || "";
      if (!targetId2 || isBuiltInBundleId(targetId2) || !bundles[targetId2]) {
        process.stderr.write("Ch\u1EC9 c\xF3 th\u1EC3 x\xF3a g\xF3i t\xF9y ch\u1EC9nh t\u1ED3n t\u1EA1i (kh\xF4ng th\u1EC3 x\xF3a 4 g\xF3i m\u1EABu).\n");
        process.exitCode = 1;
        return;
      }
      const py = path5.join(resolvePluginRoot(), "native", "audio_foley.py");
      if (fs10.existsSync(py)) {
        try {
          execFileSync2(PYTHON_BIN, [py, "--delete-bundle", targetId2], {
            env: { ...process.env, QUOTA_MEMES_HOME: dataDir }
          });
        } catch {
        }
      }
      delete bundles[targetId2];
      if (config.audio.activeBundleId === targetId2) {
        config.audio.activeBundleId = "water";
      }
      config.audio = normalizeAudioBundles(config.audio);
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 x\xF3a g\xF3i \xE2m thanh "${targetId2}".
`);
      return;
    }
    const targetId = args[1] || "";
    if (!bundles[targetId]) {
      process.stderr.write(`Kh\xF4ng t\xECm th\u1EA5y g\xF3i \xE2m thanh "${targetId}". Ch\u1EA1y "quota-meme audio bundle list".
`);
      process.exitCode = 1;
      return;
    }
    config.audio.activeBundleId = targetId;
    config.audio = normalizeAudioBundles(config.audio);
  } else if (sub === "timbre" || sub === "profile" || sub === "style") {
    const raw = (args[1] || "").toLowerCase();
    const map = {
      water: "water",
      nuoc: "water",
      "n\u01B0\u1EDBc": "water",
      "wood-paper": "wood-paper",
      wood: "wood-paper",
      moc: "wood-paper",
      "arcade-8bit": "arcade-8bit",
      "8bit": "arcade-8bit",
      arcade: "arcade-8bit",
      minimal: "minimal",
      toigian: "minimal"
    };
    const next = map[raw];
    if (!next) {
      process.stderr.write("Ch\u1EA5t \xE2m h\u1EE3p l\u1EC7 / Valid timbres: water | wood-paper | arcade-8bit | minimal.\n");
      process.exitCode = 1;
      return;
    }
    config.audio.timbre = next;
    config.audio.activeBundleId = next;
    config.audio = normalizeAudioBundles(config.audio);
  } else if (sub === "ui" || sub === "progress" || sub === "bounce") {
    const flag = parseOnOff(args[1]);
    if (flag === null) {
      process.stderr.write(`Vui l\xF2ng d\xF9ng "quota-meme audio ${sub} on|off".
`);
      process.exitCode = 1;
      return;
    }
    if (sub === "ui") config.audio.enableUiTactile = flag;
    if (sub === "progress") config.audio.enableProgressAndStamp = flag;
    if (sub === "bounce") config.audio.enableRainBounce = flag;
  } else if (sub === "custom") {
    config.audio = normalizeAudioBundles(config.audio);
    const slot = (args[1] || "").toLowerCase();
    const target = args[2];
    const bFlagIdx = args.indexOf("--bundle");
    const bundleId = bFlagIdx >= 0 && args[bFlagIdx + 1] ? args[bFlagIdx + 1] : config.audio.activeBundleId || "water";
    if (!["ui", "progress", "stamp", "bounce"].includes(slot) || !target) {
      process.stderr.write(
        "C\xE1ch d\xF9ng: quota-meme audio custom <ui|progress|stamp|bounce> <\u0111\u01B0\u1EDDng_d\u1EABn_file | clear> [--bundle <id>]\n"
      );
      process.exitCode = 1;
      return;
    }
    const targetBundle = config.audio.soundBundles[bundleId];
    if (!targetBundle) {
      process.stderr.write(`Kh\xF4ng t\xECm th\u1EA5y g\xF3i \xE2m thanh "${bundleId}".
`);
      process.exitCode = 1;
      return;
    }
    const py = path5.join(resolvePluginRoot(), "native", "audio_foley.py");
    if (["clear", "reset", "default", "none", "xoa", "x\xF3a"].includes(target.toLowerCase())) {
      if (fs10.existsSync(py)) {
        try {
          execFileSync2(PYTHON_BIN, [py, "--clear", slot, "--bundle", bundleId], {
            env: { ...process.env, QUOTA_MEMES_HOME: dataDir }
          });
        } catch {
        }
      }
      delete targetBundle.customFiles[slot];
      delete targetBundle.customFileNames[slot];
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 x\xF3a \xE2m thanh c\xE1 nh\xE2n k\xEAnh "${slot}" trong g\xF3i "${bundleId}".
`);
      return;
    }
    try {
      const out = execFileSync2(PYTHON_BIN, [py, "--import", slot, target, "--bundle", bundleId], {
        encoding: "utf8",
        env: { ...process.env, QUOTA_MEMES_HOME: dataDir }
      });
      const parsed = JSON.parse(out.trim());
      targetBundle.customFiles[slot] = parsed.path;
      targetBundle.customFileNames[slot] = parsed.name;
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 g\u1EAFn \xE2m thanh c\xE1 nh\xE2n cho k\xEAnh "${slot}" trong g\xF3i "${bundleId}": ${parsed.name}
`);
    } catch (err) {
      process.stderr.write(
        `Kh\xF4ng th\u1EC3 nh\u1EADp \xE2m thanh c\xE1 nh\xE2n: ${err instanceof Error ? err.message : String(err)}
`
      );
      process.exitCode = 1;
    }
    return;
  } else if (sub === "test") {
    const slot = args[1] || "bundle";
    const pluginRoot = resolvePluginRoot();
    const py = path5.join(pluginRoot, "native", "audio_foley.py");
    if (fs10.existsSync(py)) {
      spawn2(PYTHON_BIN, [py, "--preview", slot], {
        stdio: "ignore",
        env: { ...process.env, QUOTA_MEMES_HOME: dataDir }
      });
      process.stdout.write(`\u0110ang ph\xE1t th\u1EED \xE2m thanh "${slot}" (g\xF3i ${config.audio.activeBundleId ?? config.audio.timbre}, ${config.audio.masterVolume}%).
`);
    }
    return;
  } else {
    process.stderr.write(`L\u1EC7nh audio kh\xF4ng h\u1EE3p l\u1EC7: "${sub}".
`);
    process.exitCode = 1;
    return;
  }
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `\u0110\xE3 c\u1EADp nh\u1EADt \xE2m thanh: ${config.audio.muted ? "T\u1EAFt" : `${config.audio.masterVolume}%`} \xB7 ${config.audio.timbre} (UI:${config.audio.enableUiTactile ? "B\u1EADt" : "T\u1EAFt"} \xB7 Ch\u1ED1t:${config.audio.enableProgressAndStamp ? "B\u1EADt" : "T\u1EAFt"} \xB7 M\u01B0a:${config.audio.enableRainBounce ? "B\u1EADt" : "T\u1EAFt"})
`
  );
}
async function handleFall(args) {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const raw = (args[0] || "").toLowerCase();
  if (!raw) {
    process.stdout.write(
      `\u0110\u1ED9 cao r\u01A1i hi\u1EC7n t\u1EA1i: ${config.fallDistancePx > 0 ? `${config.fallDistancePx}px (m\u1EDD d\u1EA7n gi\u1EEFa ch\u1EEBng)` : "Ch\u1EA1m \u0111\xE1y c\u1EEDa s\u1ED5 CLI (0)"}
`
    );
    return;
  }
  if (["bottom", "full", "0", "day", "\u0111\xE1y"].includes(raw)) {
    config.fallDistancePx = 0;
  } else {
    const px = Number.parseInt(raw.replace(/px$/i, ""), 10);
    if (!Number.isFinite(px) || px < 80 || px > 1200) {
      process.stderr.write('\u0110\u1ED9 cao r\u01A1i ph\u1EA3i l\xE0 "bottom" (0) ho\u1EB7c t\u1EEB 80 \u0111\u1EBFn 1200 (px).\n');
      process.exitCode = 1;
      return;
    }
    config.fallDistancePx = px;
  }
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `\u0110\xE3 \u0111\u1EB7t \u0111\u1ED9 cao r\u01A1i: ${config.fallDistancePx > 0 ? `${config.fallDistancePx}px (m\u1EDD d\u1EA7n r\u1ED3i bi\u1EBFn m\u1EA5t)` : "Ch\u1EA1m \u0111\xE1y c\u1EEDa s\u1ED5 CLI"}.
`
  );
}
async function handlePosition(args) {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const preset = (args[0] || "").toLowerCase();
  const presets = {
    "top-right": { relX: 0.93, relY: 0.08 },
    "bottom-right": { relX: 0.93, relY: 0.88 },
    "top-left": { relX: 0.05, relY: 0.08 },
    "bottom-left": { relX: 0.05, relY: 0.88 }
  };
  if (preset === "reset") {
    config.defaultIconAnchor = presets["bottom-right"];
    config.windowIconOffsets = {};
    savePluginConfig(config, dataDir);
    await notifyConfigChanged();
    process.stdout.write("\u0110\xE3 \u0111\u1EB7t l\u1EA1i v\u1ECB tr\xED icon m\u1EB7c \u0111\u1ECBnh (g\xF3c d\u01B0\u1EDBi ph\u1EA3i m\u1ED7i c\u1EEDa s\u1ED5).\n");
    return;
  }
  const anchor = presets[preset];
  if (!anchor) {
    process.stderr.write("V\u1ECB tr\xED h\u1EE3p l\u1EC7: top-right | bottom-right | top-left | bottom-left | reset.\n");
    process.exitCode = 1;
    return;
  }
  config.defaultIconAnchor = anchor;
  config.windowIconOffsets = {};
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(`\u0110\xE3 \u0111\u1EB7t v\u1ECB tr\xED m\u1EB7c \u0111\u1ECBnh icon: ${preset}.
`);
}
async function handleOverlay(args) {
  const sub = args[0] || "status";
  const pluginRoot = resolvePluginRoot();
  const isWin = process.platform === "win32";
  const overlayPy = path5.join(pluginRoot, "native", isWin ? "overlay_win.py" : "overlay.py");
  const dataDir = getDataDir();
  if (sub === "status") {
    const running = await sendOverlayEvent({ type: "ping" });
    process.stdout.write(
      `Overlay: ${running ? "\u0110ang ch\u1EA1y" : "\u0110\xE3 t\u1EAFt"} (socket: ${getOverlaySocketPath()})
`
    );
    return;
  }
  if (sub === "stop") {
    const stopped = await sendOverlayEvent({ type: "quit" });
    process.stdout.write(stopped ? "\u0110\xE3 g\u1EEDi l\u1EC7nh t\u1EAFt Overlay.\n" : "Overlay hi\u1EC7n kh\xF4ng ch\u1EA1y.\n");
    return;
  }
  if (sub === "start") {
    if (await sendOverlayEvent({ type: "ping" })) {
      process.stdout.write("Overlay \u0111\xE3 \u0111ang ch\u1EA1y.\n");
      return;
    }
    if (!fs10.existsSync(overlayPy)) {
      process.stderr.write(`Kh\xF4ng t\xECm th\u1EA5y ${overlayPy}
`);
      process.exitCode = 1;
      return;
    }
    const child = spawn2(PYTHON_BIN, [overlayPy], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        QUOTA_MEMES_PLUGIN_ROOT: pluginRoot,
        QUOTA_MEMES_HOME: dataDir
      }
    });
    child.unref();
    let ready = false;
    for (let i = 0; i < 15; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      if (await sendOverlayEvent({ type: "ping" })) {
        ready = true;
        break;
      }
    }
    process.stdout.write(
      ready ? "\u0110\xE3 kh\u1EDFi ch\u1EA1y Native Wayland/Hyprland Per-Window Overlay.\n" : "\u0110\xE3 kh\u1EDFi ch\u1EA1y Overlay n\u1EC1n (\u0111ang n\u1EA1p giao di\u1EC7n).\n"
    );
    return;
  }
  if (sub === "test") {
    const count = Math.max(1, Math.min(200, Number.parseInt(args[1] ?? "3", 10) || 3));
    const windowAddress = args[2];
    const config = loadPluginConfig(dataDir);
    const item = getActiveCatalogItem(config, dataDir);
    const ok = await sendOverlayEvent({
      type: "test_rain",
      spawnCount: count,
      windowAddress,
      item,
      config: toOverlayConfigSlice(config)
    });
    if (!ok) {
      process.stderr.write('Overlay ch\u01B0a ch\u1EA1y. H\xE3y ch\u1EA1y "quota-meme overlay start" tr\u01B0\u1EDBc.\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`\u0110\xE3 g\u1EEDi s\u1EF1 ki\u1EC7n th\u1EED m\u01B0a +${count} ${item.name} t\u1EDBi Overlay.
`);
    return;
  }
  process.stderr.write(`L\u1EC7nh overlay kh\xF4ng h\u1EE3p l\u1EC7: "${sub}". D\xF9ng start|stop|status|test.
`);
  process.exitCode = 1;
}
async function handleStudio() {
  const pluginRoot = resolvePluginRoot();
  const isWin = process.platform === "win32";
  const studioPy = path5.join(pluginRoot, "native", isWin ? "studio_win.py" : "studio.py");
  if (!fs10.existsSync(studioPy)) {
    process.stderr.write(`Kh\xF4ng t\xECm th\u1EA5y ${studioPy}
`);
    process.exitCode = 1;
    return;
  }
  const child = spawn2(PYTHON_BIN, [studioPy], {
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      QUOTA_MEMES_PLUGIN_ROOT: pluginRoot,
      QUOTA_MEMES_HOME: getDataDir()
    }
  });
  child.unref();
  const cfg = loadPluginConfig(getDataDir());
  process.stdout.write(
    cfg.language === "en" ? "Opened native Settings window (zero web server).\n" : "\u0110\xE3 m\u1EDF c\u1EEDa s\u1ED5 C\xE0i \u0111\u1EB7t Native (kh\xF4ng ch\u1EA1y web server).\n"
  );
}
async function handleSync(args) {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  if (config.offlineManualPricing) {
    process.stdout.write(
      config.language === "en" ? 'Offline manual pricing mode is enabled \u2014 OpenRouter sync is blocked. Run "quota-meme offline off" to re-enable.\n' : 'Ch\u1EBF \u0111\u1ED9 Ngo\u1EA1i tuy\u1EBFn \u0111ang b\u1EADt \u2014 \u0111\xE3 ch\u1EB7n \u0111\u1ED3ng b\u1ED9 OpenRouter. Ch\u1EA1y "quota-meme offline off" \u0111\u1EC3 b\u1EADt l\u1EA1i.\n'
    );
    return;
  }
  const apply = args.includes("--apply");
  const srcFlagIdx = args.indexOf("--source");
  const requestedSource = srcFlagIdx >= 0 && args[srcFlagIdx + 1] ? args[srcFlagIdx + 1] : config.pricingSourceId ?? "auto";
  const res = await syncModelPrices(config.pricingModels, {
    locked: config.pricingLocked,
    offlineOnly: config.offlineManualPricing,
    source: requestedSource,
    discoverNew: true,
    applyImmediately: apply
  });
  if (res.status === "locked") {
    process.stdout.write(
      config.language === "en" ? 'Pricing is locked. Run "quota-meme unlock" before syncing.\n' : 'B\u1EA3ng gi\xE1 \u0111ang kh\xF3a. Ch\u1EA1y "quota-meme unlock" tr\u01B0\u1EDBc khi \u0111\u1ED3ng b\u1ED9.\n'
    );
    return;
  }
  if (res.status === "offline-fallback") {
    process.stdout.write(
      `Kh\xF4ng k\u1EBFt n\u1ED1i \u0111\u01B0\u1EE3c ngu\u1ED3n gi\xE1 (${res.errorMessage ?? "offline"}) \u2014 gi\u1EEF nguy\xEAn Snapshot Chu\u1EA9n.
`
    );
    return;
  }
  const srcLabel = res.sourceUsed === "models-dev" ? "models.dev" : res.sourceUsed === "litellm-live" ? "LiteLLM GitHub" : "OpenRouter";
  const addedCount = res.addedModels?.length ?? 0;
  if (res.diffs.length === 0 && addedCount === 0) {
    config.lastPricingSyncAt = res.syncedAt;
    config.lastPricingSource = res.sourceUsed ?? "models-dev";
    savePluginConfig(config, dataDir);
    process.stdout.write(`\u0110\xE3 \u0111\u1ED3ng b\u1ED9 t\u1EEB ${srcLabel} \xB7 B\u1EA3ng gi\xE1 \u0111\xE3 m\u1EDBi nh\u1EA5t (${config.pricingModels.length} model).
`);
    return;
  }
  if (addedCount > 0) {
    process.stdout.write(`Ph\xE1t hi\u1EC7n +${addedCount} model m\u1EDBi t\u1EEB ${srcLabel}:
`);
    for (const m of (res.addedModels ?? []).slice(0, 12)) {
      process.stdout.write(`  + ${m.name} (${m.provider}): In $${m.priceIn} | Out $${m.priceOut}
`);
    }
  }
  if (res.diffs.length > 0) {
    process.stdout.write(`Ph\xE1t hi\u1EC7n ${res.diffs.length} model c\xF3 bi\u1EBFn \u0111\u1ED9ng gi\xE1 (${srcLabel}):
`);
    for (const d of res.diffs) {
      process.stdout.write(
        `  - ${d.modelName}: In $${d.oldPricing.priceIn} -> $${d.newPricing.priceIn} | Out $${d.oldPricing.priceOut} -> $${d.newPricing.priceOut}
`
      );
    }
  }
  if (apply) {
    config.pricingModels = res.models;
    config.lastPricingSyncAt = res.syncedAt;
    config.lastPricingSource = res.sourceUsed ?? "models-dev";
    config.pricingSourceId = requestedSource;
    savePluginConfig(config, dataDir);
    await notifyConfigChanged();
    process.stdout.write(`\u0110\xE3 \xE1p d\u1EE5ng b\u1EA3ng gi\xE1 m\u1EDBi t\u1EEB ${srcLabel} (${config.pricingModels.length} model).
`);
  } else {
    process.stdout.write('Ch\u01B0a ghi \u0111\xE8 \u0111\u01A1n gi\xE1. Ch\u1EA1y "quota-meme sync --apply" \u0111\u1EC3 x\xE1c nh\u1EADn c\u1EADp nh\u1EADt.\n');
  }
}
async function handleReplay(args) {
  const transcriptPath = args[0];
  if (!transcriptPath || !fs10.existsSync(transcriptPath)) {
    process.stderr.write("Vui l\xF2ng truy\u1EC1n \u0111\u01B0\u1EDDng d\u1EABn file transcript.jsonl h\u1EE3p l\u1EC7.\n");
    process.exitCode = 1;
    return;
  }
  const res = await processHookEvent(
    {
      hookEventName: "PostInvocation",
      conversationId: path5.basename(path5.dirname(path5.dirname(path5.dirname(transcriptPath)))) || "replay",
      transcriptPath: path5.resolve(transcriptPath)
    },
    { pluginRoot: resolvePluginRoot() }
  );
  const md = res.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown;
  if (md) {
    process.stdout.write(`${md}
`);
  } else {
    await handleStatus([]);
  }
}
async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const rest = args.slice(1);
  const dataDir = getDataDir();
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    printHelp(loadPluginConfig(dataDir).language);
    return;
  }
  switch (cmd) {
    case "status":
      await handleStatus(rest);
      return;
    case "apps":
      await handleApps(rest);
      return;
    case "item":
      await handleItem(rest);
      return;
    case "audio":
      await handleAudio(rest);
      return;
    case "mute":
    case "unmute":
      await handleAudio([cmd]);
      return;
    case "fall":
      await handleFall(rest);
      return;
    case "position":
      await handlePosition(rest);
      return;
    case "inline":
    case "badge":
    case "reduced-fx":
    case "always-show":
    case "offline": {
      const flag = parseOnOff(rest[0]);
      if (flag === null) {
        process.stderr.write(`Usage: quota-meme ${cmd} on|off
`);
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      if (cmd === "inline") cfg.inlineCardEnabled = flag;
      if (cmd === "badge") {
        cfg.showCountBadge = flag;
        cfg.components.showCountBadge = flag;
      }
      if (cmd === "reduced-fx") cfg.reducedFx = flag;
      if (cmd === "always-show") cfg.alwaysShowIcon = flag;
      if (cmd === "offline") cfg.offlineManualPricing = flag;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(
        cfg.language === "en" ? `Set ${cmd} = ${flag ? "on" : "off"}.
` : `\u0110\xE3 ${flag ? "b\u1EADt" : "t\u1EAFt"} ${cmd}.
`
      );
      return;
    }
    case "lang":
    case "language": {
      const next = (rest[0] || "").toLowerCase();
      if (next !== "vi" && next !== "en") {
        process.stderr.write("Usage: quota-meme lang <vi|en>\n");
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.language = next;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(
        next === "en" ? "Language switched to English.\n" : "\u0110\xE3 chuy\u1EC3n ng\xF4n ng\u1EEF sang Ti\u1EBFng Vi\u1EC7t.\n"
      );
      return;
    }
    case "icon": {
      const sub = (rest[0] || "list").toLowerCase();
      const cfg = loadPluginConfig(dataDir);
      const hidden = { ...cfg.hiddenIcons ?? {} };
      if (sub === "list") {
        const entries = Object.entries(hidden);
        if (entries.length === 0) {
          process.stdout.write(
            cfg.language === "en" ? "No icons are currently hidden.\n" : "Hi\u1EC7n kh\xF4ng c\xF3 icon n\xE0o b\u1ECB \u1EA9n.\n"
          );
        } else {
          for (const [k, label] of entries) {
            process.stdout.write(`  - ${k} (${label})
`);
          }
        }
        return;
      }
      if (sub === "hide") {
        const key = rest[1];
        if (!key) {
          process.stderr.write("Usage: quota-meme icon hide <sessionKey|windowAddress> [label]\n");
          process.exitCode = 1;
          return;
        }
        const label = rest.slice(2).join(" ").trim() || key;
        hidden[key] = label;
        cfg.hiddenIcons = hidden;
        savePluginConfig(cfg, dataDir);
        await notifyConfigChanged();
        process.stdout.write(
          cfg.language === "en" ? `Hidden icon: ${label} (${key}).
` : `\u0110\xE3 \u1EA9n ri\xEAng icon: ${label} (${key}).
`
        );
        return;
      }
      if (sub === "show" || sub === "restore" || sub === "unhide") {
        const target = rest[1] || "all";
        if (target === "all") {
          cfg.hiddenIcons = {};
        } else {
          delete hidden[target];
          cfg.hiddenIcons = hidden;
        }
        savePluginConfig(cfg, dataDir);
        await notifyConfigChanged();
        process.stdout.write(
          target === "all" ? cfg.language === "en" ? "Restored all hidden icons.\n" : "\u0110\xE3 hi\u1EC7n l\u1EA1i to\xE0n b\u1ED9 icon b\u1ECB \u1EA9n.\n" : cfg.language === "en" ? `Restored icon: ${target}.
` : `\u0110\xE3 hi\u1EC7n l\u1EA1i icon: ${target}.
`
        );
        return;
      }
      process.stderr.write("Usage: quota-meme icon <list|hide <key> [label]|show <key|all>>\n");
      process.exitCode = 1;
      return;
    }
    case "icon-size": {
      const px = Number.parseInt(rest[0] ?? "", 10);
      if (!Number.isFinite(px) || px < 44 || px > 112) {
        process.stderr.write("Usage: quota-meme icon-size <44-112>\n");
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.components.iconSizePx = px;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`iconSizePx = ${px}px
`);
      return;
    }
    case "icon-opacity": {
      const pct = Number.parseInt(rest[0] ?? "", 10);
      if (!Number.isFinite(pct) || pct < 35 || pct > 100) {
        process.stderr.write("Usage: quota-meme icon-opacity <35-100>\n");
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.components.iconOpacity = pct;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`iconOpacity = ${pct}%
`);
      return;
    }
    case "component": {
      const key = rest[0];
      const flag = parseOnOff(rest[1]);
      const validBoolKeys = [
        "showCountBadge",
        "showHoverRing",
        "showFadedBase",
        "showRainEffect",
        "showQuickPopupAudio",
        "showQuickPopupFall",
        "showQuickPopupItems",
        "showStudioActiveBar",
        "showStudioQuotaCard"
      ];
      if (!key || !validBoolKeys.includes(key) || flag === null) {
        process.stderr.write(`Usage: quota-meme component <${validBoolKeys.join("|")}> <on|off>
`);
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.components[key] = flag;
      if (key === "showCountBadge") cfg.showCountBadge = flag;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`component.${key} = ${flag ? "on" : "off"}
`);
      return;
    }
    case "theme": {
      const next = (rest[0] || "").toLowerCase();
      if (next !== "light" && next !== "dark") {
        process.stderr.write('Giao di\u1EC7n ph\u1EA3i l\xE0 "light" ho\u1EB7c "dark".\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.theme = next;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 \u0111\u1ED5i giao di\u1EC7n sang ${next}.
`);
      return;
    }
    case "currency": {
      const next = (rest[0] || "").toUpperCase();
      if (next !== "USD" && next !== "VND") {
        process.stderr.write('\u0110\u01A1n v\u1ECB ti\u1EC1n t\u1EC7 ph\u1EA3i l\xE0 "usd" ho\u1EB7c "vnd".\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.currency = next;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`\u0110\xE3 \u0111\u1ED5i \u0111\u01A1n v\u1ECB ti\u1EC1n t\u1EC7 sang ${next}.
`);
      return;
    }
    case "lock":
    case "unlock": {
      const cfg = loadPluginConfig(dataDir);
      cfg.pricingLocked = cmd === "lock";
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(cfg.pricingLocked ? "\u0110\xE3 kh\xF3a b\u1EA3ng gi\xE1.\n" : "\u0110\xE3 m\u1EDF kh\xF3a b\u1EA3ng gi\xE1.\n");
      return;
    }
    case "reset": {
      const asJson = rest.includes("--json");
      const target = rest.find((a) => !a.startsWith("--"));
      const cfg = loadPluginConfig(dataDir);
      const item = getActiveCatalogItem(cfg, dataDir);
      const state = target && target !== "all" ? resetSingleSessionState(target, dataDir) : resetSessionState(dataDir);
      await sendOverlayEvent({
        type: "state_reset",
        sessionKey: target && target !== "all" ? target : void 0,
        item,
        state
      });
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ state }, null, 2)}
`);
      } else {
        process.stdout.write(
          target && target !== "all" ? `\u0110\xE3 \u0111\u1EB7t l\u1EA1i b\u1ED9 \u0111\u1EBFm cho phi\xEAn ${target}.
` : "\u0110\xE3 \u0111\u1EB7t l\u1EA1i b\u1ED9 \u0111\u1EBFm t\u1EA5t c\u1EA3 c\xE1c phi\xEAn X\u01B0\u1EDFng Quota.\n"
        );
      }
      return;
    }
    case "sync":
      await handleSync(rest);
      return;
    case "overlay":
      await handleOverlay(rest);
      return;
    case "studio":
      await handleStudio();
      return;
    case "watch":
      await runMultiAppWatcher();
      return;
    case "replay":
      await handleReplay(rest);
      return;
    default:
      process.stderr.write(`Kh\xF4ng nh\u1EADn di\u1EC7n \u0111\u01B0\u1EE3c l\u1EC7nh "${cmd}". Ch\u1EA1y "quota-meme --help".
`);
      process.exitCode = 1;
  }
}
void main();

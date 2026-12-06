#!/usr/bin/env node

// src/cli/hookEntry.ts
import path4 from "node:path";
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

// src/engine/cliAdapters/usageQuota.ts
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

// src/cli/hookEntry.ts
async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function main() {
  try {
    const raw = (await readStdin()).trim();
    if (!raw) {
      process.stdout.write("{}\n");
      return;
    }
    const payload = JSON.parse(raw);
    const scriptDir = path4.dirname(fileURLToPath(import.meta.url));
    const pluginRoot = process.env.PLUGIN_ROOT || path4.resolve(scriptDir, "..");
    const result = await processHookEvent(payload, { pluginRoot });
    process.stdout.write(`${JSON.stringify(result)}
`);
  } catch {
    process.stdout.write("{}\n");
  }
}
void main();

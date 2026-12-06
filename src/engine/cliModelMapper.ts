import { SNAPSHOT_MODELS } from '../data/pricingSnapshot';
import type { ModelPricing } from '../types/models';

export type ModelMatchType =
  | 'custom-override'
  | 'exact'
  | 'family-mapped'
  | 'fallback';

export type ModelRateOverride = Pick<
  ModelPricing,
  'priceIn' | 'priceCacheWrite' | 'priceCacheRead' | 'priceOut'
> & {
  name?: string;
  updatedAt?: string;
};

export interface ModelPricingResolution {
  pricing: ModelPricing;
  rawModelId: string;
  matchType: ModelMatchType;
  matchedModelId: string;
  provenanceLabel: string;
}

export function normalizeCliModelId(rawModelId: string): string {
  return rawModelId.trim().toLowerCase().replace(/^models\//, '');
}

function findModelById(models: ModelPricing[], id: string): ModelPricing | undefined {
  return models.find((m) => m.id === id) ?? SNAPSHOT_MODELS.find((m) => m.id === id);
}

interface FamilyRule {
  pattern: RegExp;
  targetModelId: string;
}

const FAMILY_RULES: FamilyRule[] = [
  // Google / Antigravity Gemini 4 & 3.8 flagships (exact 2026 models first!)
  { pattern: /^gemini-4-neon/i, targetModelId: 'gemini-4-neon' },
  { pattern: /^gemini-pro-orchestrator/i, targetModelId: 'gemini-4-neon' },
  { pattern: /^gemini-4-carbon/i, targetModelId: 'gemini-4-carbon' },
  { pattern: /^gemini-4-hydrogen/i, targetModelId: 'gemini-4-hydrogen' },
  { pattern: /^gemini-4-argon/i, targetModelId: 'gemini-4-argon' },
  { pattern: /^gemini-3\.8-flash/i, targetModelId: 'gemini-3.8-flash' },
  { pattern: /gemini.*flash/i, targetModelId: 'gemini-2.5-flash' },
  { pattern: /gemini.*pro/i, targetModelId: 'gemini-2.5-pro' },

  // Anthropic / Claude 5.x flagships (before legacy Claude 4 fallback)
  { pattern: /(^|[/-])claude.*fable/i, targetModelId: 'claude-fable-5.2' },
  { pattern: /(^|[/-])claude.*mythos/i, targetModelId: 'claude-mythos-5.2' },
  { pattern: /(^|[/-])claude.*opus.*5[-.]5/i, targetModelId: 'claude-opus-5.5' },
  { pattern: /(^|[/-])claude.*sonnet.*5[-.]5/i, targetModelId: 'claude-sonnet-5.5' },
  { pattern: /(^|[/-])claude.*haiku.*5[-.]5/i, targetModelId: 'claude-haiku-5.5' },
  { pattern: /(^|[/-])claude.*opus.*5([-.]|$)/i, targetModelId: 'claude-opus-5' },
  { pattern: /(^|[/-])claude.*opus/i, targetModelId: 'claude-opus-4' },
  { pattern: /(^|[/-])claude.*sonnet/i, targetModelId: 'claude-sonnet-4' },
  { pattern: /(^|[/-])claude.*haiku/i, targetModelId: 'claude-3-5-haiku' },
  { pattern: /(^|[/-])opus/i, targetModelId: 'claude-opus-5.5' },
  { pattern: /(^|[/-])sonnet/i, targetModelId: 'claude-sonnet-5.5' },
  { pattern: /(^|[/-])haiku/i, targetModelId: 'claude-haiku-5.5' },

  // OpenAI GPT-6 & GPT-5 flagships
  { pattern: /(^|[/-])gpt-6\.2-astra/i, targetModelId: 'gpt-6.2-astra' },
  { pattern: /(^|[/-])gpt-6\.2-sol/i, targetModelId: 'gpt-6.2-sol' },
  { pattern: /(^|[/-])gpt-6\.1-terra/i, targetModelId: 'gpt-6.1-terra' },
  { pattern: /(^|[/-])gpt-6-luna/i, targetModelId: 'gpt-6-luna-pro' },
  { pattern: /(^|[/-])gpt-5\.6-cyber/i, targetModelId: 'gpt-5.6-cyber' },
  { pattern: /(^|[/-])gpt-5/i, targetModelId: 'gpt-5.4' },
  { pattern: /(^|[/-])gpt-4o/i, targetModelId: 'gpt-4o' },
  { pattern: /(^|[/-])gpt-4\.1/i, targetModelId: 'gpt-4.1' },
  { pattern: /(^|[/-])o4-mini/i, targetModelId: 'o4-mini' },
  { pattern: /(^|[/-])o3([-.]|$)/i, targetModelId: 'o3' },

  // DeepSeek V4 & legacy
  { pattern: /deepseek.*v4.*flash/i, targetModelId: 'deepseek-v4-flash' },
  { pattern: /deepseek.*v4/i, targetModelId: 'deepseek-v4-pro' },
  { pattern: /deepseek.*(r1|reasoner)/i, targetModelId: 'deepseek-reasoner' },
  { pattern: /deepseek/i, targetModelId: 'deepseek-chat' },

  // xAI Grok 4
  { pattern: /grok-4/i, targetModelId: 'grok-4.7' },
];

export function formatModelPricingBadge(resolution: ModelPricingResolution): string {
  switch (resolution.matchType) {
    case 'custom-override':
      return 'Tùy chỉnh';
    case 'exact':
      if (resolution.pricing.source === 'models-dev') return 'models.dev';
      if (resolution.pricing.source === 'openrouter') return 'OpenRouter';
      if (resolution.pricing.source === 'litellm-live') return 'LiteLLM Live';
      return 'Snapshot Chuẩn';
    case 'family-mapped':
      return `Ước tính ánh xạ · ${resolution.pricing.name}`;
    case 'fallback':
      return 'Mặc định tạm tính';
  }
}

export function resolveCliModelPricing(
  rawModelId: string,
  models: ModelPricing[] = SNAPSHOT_MODELS,
  overrides: Record<string, ModelRateOverride> = {},
): ModelPricingResolution {
  const safeRaw = rawModelId?.trim() || 'unknown-model';
  const normalized = normalizeCliModelId(safeRaw);
  const catalog = models.length > 0 ? models : SNAPSHOT_MODELS;

  // 1. User manual per-model override (exact raw or normalized key)
  const overrideEntry = overrides[safeRaw] ?? overrides[normalized];
  if (overrideEntry) {
    const base = findModelById(catalog, 'gemini-2.5-pro') ?? SNAPSHOT_MODELS[0];
    const pricing: ModelPricing = {
      ...base,
      id: normalized,
      name: overrideEntry.name ?? safeRaw,
      provider: 'Custom',
      priceIn: overrideEntry.priceIn,
      priceCacheWrite: overrideEntry.priceCacheWrite,
      priceCacheRead: overrideEntry.priceCacheRead,
      priceOut: overrideEntry.priceOut,
      source: 'custom',
      isCustomOverride: true,
      updatedAt: overrideEntry.updatedAt ?? new Date().toISOString(),
    };
    const res: ModelPricingResolution = {
      pricing,
      rawModelId: safeRaw,
      matchType: 'custom-override',
      matchedModelId: pricing.id,
      provenanceLabel: 'Tùy chỉnh',
    };
    return res;
  }

  // 2. Exact match on id, openRouterId, or openRouterId suffix
  const exact = catalog.find((m) => {
    const mId = normalizeCliModelId(m.id);
    const orId = m.openRouterId ? normalizeCliModelId(m.openRouterId) : '';
    const orSuffix = orId.includes('/') ? orId.split('/').slice(1).join('/') : orId;
    return normalized === mId || (orId && normalized === orId) || (orSuffix && normalized === orSuffix);
  });

  if (exact) {
    const res: ModelPricingResolution = {
      pricing: exact,
      rawModelId: safeRaw,
      matchType: exact.isCustomOverride ? 'custom-override' : 'exact',
      matchedModelId: exact.id,
      provenanceLabel: '',
    };
    res.provenanceLabel = formatModelPricingBadge(res);
    return res;
  }

  // 3. Smart family mapping
  for (const rule of FAMILY_RULES) {
    if (rule.pattern.test(normalized)) {
      const target = findModelById(catalog, rule.targetModelId);
      if (target) {
        const res: ModelPricingResolution = {
          pricing: target,
          rawModelId: safeRaw,
          matchType: 'family-mapped',
          matchedModelId: target.id,
          provenanceLabel: '',
        };
        res.provenanceLabel = formatModelPricingBadge(res);
        return res;
      }
    }
  }

  // 4. Safe fallback
  const fallbackModel =
    findModelById(catalog, 'gemini-2.5-pro') ?? catalog[0] ?? SNAPSHOT_MODELS[0];
  const fallbackRes: ModelPricingResolution = {
    pricing: fallbackModel,
    rawModelId: safeRaw,
    matchType: 'fallback',
    matchedModelId: fallbackModel.id,
    provenanceLabel: 'Mặc định tạm tính',
  };
  return fallbackRes;
}

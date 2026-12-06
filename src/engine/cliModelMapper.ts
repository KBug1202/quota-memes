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

function canonicalVersionId(id: string): string {
  return id.replace(/(\d)-(\d)/g, '$1.$2');
}

function stripDynamicVariantSuffix(id: string): string {
  const stripped = id.replace(
    /(?:-(?:tiered-(?:low|medium|high|xhigh)|xhigh|high|medium|low|thinking|preview|latest|202\d{5}|202\d-\d{2}-\d{2}))+$/i,
    '',
  );
  return canonicalVersionId(stripped);
}

function findModelById(models: ModelPricing[], id: string): ModelPricing | undefined {
  return models.find((m) => m.id === id) ?? SNAPSHOT_MODELS.find((m) => m.id === id);
}

interface FamilyRule {
  pattern: RegExp;
  targetModelId: string;
}

const FAMILY_RULES: FamilyRule[] = [
  // Google / Antigravity Gemini 4, 3.x & 2.5
  { pattern: /^gemini-4-neon/i, targetModelId: 'gemini-4-neon' },
  { pattern: /^gemini-pro-orchestrator/i, targetModelId: 'gemini-4-neon' },
  { pattern: /^gemini-4-carbon/i, targetModelId: 'gemini-4-carbon' },
  { pattern: /^gemini-4-hydrogen/i, targetModelId: 'gemini-4-hydrogen' },
  { pattern: /^gemini-4-argon/i, targetModelId: 'gemini-4-argon' },
  { pattern: /^gemini-3\.8-flash/i, targetModelId: 'gemini-3.8-flash' },
  { pattern: /^gemini-3\.7-flash/i, targetModelId: 'gemini-3.7-flash' },
  { pattern: /^gemini-3\.6-flash/i, targetModelId: 'gemini-3.6-flash' },
  { pattern: /^gemini-3\.5-flash-lite/i, targetModelId: 'gemini-3.5-flash-lite' },
  { pattern: /^gemini-3\.5-flash/i, targetModelId: 'gemini-3.5-flash' },
  { pattern: /^gemini-3\.1-pro/i, targetModelId: 'gemini-3.1-pro-preview' },
  { pattern: /^gemini-3-flash/i, targetModelId: 'gemini-3-flash-preview' },
  { pattern: /^gemini-2\.5-flash-lite/i, targetModelId: 'gemini-2.5-flash-lite' },
  { pattern: /gemini.*flash/i, targetModelId: 'gemini-2.5-flash' },
  { pattern: /gemini.*pro/i, targetModelId: 'gemini-2.5-pro' },

  // Anthropic / Claude 5.x & 4.x (specific versions before generic fallbacks)
  { pattern: /(^|[/-])claude.*fable.*5[-.]1/i, targetModelId: 'claude-fable-5.1' },
  { pattern: /(^|[/-])claude.*fable.*5($|[-.]0|-low|-medium|-high|-xhigh)/i, targetModelId: 'claude-fable-5' },
  { pattern: /(^|[/-])claude.*fable/i, targetModelId: 'claude-fable-5.2' },
  { pattern: /(^|[/-])claude.*mythos/i, targetModelId: 'claude-mythos-5.2' },
  { pattern: /(^|[/-])claude.*opus.*5[-.]5/i, targetModelId: 'claude-opus-5.5' },
  { pattern: /(^|[/-])claude.*sonnet.*5[-.]5/i, targetModelId: 'claude-sonnet-5.5' },
  { pattern: /(^|[/-])claude.*haiku.*5[-.]5/i, targetModelId: 'claude-haiku-5.5' },
  { pattern: /(^|[/-])claude.*opus.*5([-.]|$)/i, targetModelId: 'claude-opus-5' },
  { pattern: /(^|[/-])claude.*sonnet.*5([-.]|$)/i, targetModelId: 'claude-sonnet-5' },
  { pattern: /(^|[/-])claude.*opus.*4[-.]8/i, targetModelId: 'claude-opus-4.8' },
  { pattern: /(^|[/-])claude.*opus.*4[-.]7/i, targetModelId: 'claude-opus-4.7' },
  { pattern: /(^|[/-])claude.*opus.*4[-.]6/i, targetModelId: 'claude-opus-4.6' },
  { pattern: /(^|[/-])claude.*opus.*4[-.]5/i, targetModelId: 'claude-opus-4.5' },
  { pattern: /(^|[/-])claude.*sonnet.*4[-.]6/i, targetModelId: 'claude-sonnet-4.6' },
  { pattern: /(^|[/-])claude.*haiku.*4[-.]5/i, targetModelId: 'claude-haiku-4.5' },
  { pattern: /(^|[/-])claude.*opus/i, targetModelId: 'claude-opus-4' },
  { pattern: /(^|[/-])claude.*sonnet/i, targetModelId: 'claude-sonnet-4' },
  { pattern: /(^|[/-])claude.*haiku/i, targetModelId: 'claude-3-5-haiku' },
  { pattern: /(^|[/-])opus/i, targetModelId: 'claude-opus-5.5' },
  { pattern: /(^|[/-])sonnet/i, targetModelId: 'claude-sonnet-5.5' },
  { pattern: /(^|[/-])haiku/i, targetModelId: 'claude-haiku-5.5' },

  // OpenAI GPT-6, GPT-5 & legacy
  { pattern: /(^|[/-])gpt-6\.2-astra/i, targetModelId: 'gpt-6.2-astra' },
  { pattern: /(^|[/-])gpt-6\.2-sol/i, targetModelId: 'gpt-6.2-sol' },
  { pattern: /(^|[/-])gpt-6\.1-terra/i, targetModelId: 'gpt-6.1-terra' },
  { pattern: /(^|[/-])gpt-6\.1-sol/i, targetModelId: 'gpt-6.1-sol' },
  { pattern: /(^|[/-])gpt-6-astra/i, targetModelId: 'gpt-6-astra' },
  { pattern: /(^|[/-])gpt-6-sol/i, targetModelId: 'gpt-6-sol' },
  { pattern: /(^|[/-])gpt-6-luna/i, targetModelId: 'gpt-6-luna-pro' },
  { pattern: /(^|[/-])gpt-5\.6-cyber/i, targetModelId: 'gpt-5.6-cyber' },
  { pattern: /(^|[/-])gpt-5\.6-terra/i, targetModelId: 'gpt-5.6-terra' },
  { pattern: /(^|[/-])gpt-5\.6-luna/i, targetModelId: 'gpt-5.6-luna' },
  { pattern: /(^|[/-])gpt-5\.6/i, targetModelId: 'gpt-5.6' },
  { pattern: /(^|[/-])gpt-5\.5/i, targetModelId: 'gpt-5.5' },
  { pattern: /(^|[/-])gpt-5\.4-mini/i, targetModelId: 'gpt-5.4-mini' },
  { pattern: /(^|[/-])gpt-5\.4/i, targetModelId: 'gpt-5.4' },
  { pattern: /(^|[/-])gpt-5\.3/i, targetModelId: 'gpt-5.3-codex' },
  { pattern: /(^|[/-])gpt-5\.2/i, targetModelId: 'gpt-5.2' },
  { pattern: /(^|[/-])gpt-5\.1/i, targetModelId: 'gpt-5.1' },
  { pattern: /(^|[/-])gpt-5-mini/i, targetModelId: 'gpt-5-mini' },
  { pattern: /(^|[/-])gpt-5/i, targetModelId: 'gpt-5' },
  { pattern: /(^|[/-])gpt-4o/i, targetModelId: 'gpt-4o' },
  { pattern: /(^|[/-])gpt-4\.1/i, targetModelId: 'gpt-4.1' },
  { pattern: /(^|[/-])o4-mini/i, targetModelId: 'o4-mini' },
  { pattern: /(^|[/-])o3([-.]|$)/i, targetModelId: 'o3' },

  // DeepSeek V4 & V3/R1
  { pattern: /deepseek.*v4.*flash/i, targetModelId: 'deepseek-v4-flash' },
  { pattern: /deepseek.*v4/i, targetModelId: 'deepseek-v4-pro' },
  { pattern: /deepseek.*v3[-.]2/i, targetModelId: 'deepseek-v3.2' },
  { pattern: /deepseek.*(r1|reasoner)/i, targetModelId: 'deepseek-reasoner' },
  { pattern: /deepseek/i, targetModelId: 'deepseek-chat' },

  // xAI Grok 4
  { pattern: /grok-4\.6/i, targetModelId: 'grok-4.6' },
  { pattern: /grok-4\.5/i, targetModelId: 'grok-4.5' },
  { pattern: /grok-4\.[23]/i, targetModelId: 'grok-4.3' },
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

  // 2. Exact match on id, openRouterId, openRouterId suffix, or canonical dot/dash version
  const normalizedCanon = canonicalVersionId(normalized);
  const exact = catalog.find((m) => {
    const mId = normalizeCliModelId(m.id);
    const mCanon = canonicalVersionId(mId);
    const orId = m.openRouterId ? normalizeCliModelId(m.openRouterId) : '';
    const orSuffix = orId.includes('/') ? orId.split('/').slice(1).join('/') : orId;
    const orSuffixCanon = canonicalVersionId(orSuffix);
    return (
      normalized === mId ||
      normalizedCanon === mCanon ||
      (orId && normalized === orId) ||
      (orSuffix && (normalized === orSuffix || normalizedCanon === orSuffixCanon))
    );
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

  // 3a. Smart family mapping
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

  // 3b. Dynamic suffix-stripping match against catalog (for newly auto-discovered models)
  const strippedCanon = stripDynamicVariantSuffix(normalized);
  if (strippedCanon && strippedCanon !== normalizedCanon) {
    const target = catalog.find((m) => canonicalVersionId(normalizeCliModelId(m.id)) === strippedCanon);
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

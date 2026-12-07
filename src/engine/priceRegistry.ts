import {
  LITELLM_PRICING_URL,
  MODELS_DEV_API_URL,
  OFFICIAL_PRICING_URLS,
  OPENROUTER_MODELS_URL,
  SNAPSHOT_MODELS,
} from '../data/pricingSnapshot';
import type {
  ContextPricingTier,
  ModelPricing,
  PriceDiff,
  PriceSource,
  PricingRegistryId,
  PricingSyncResult,
  ProviderName,
} from '../types/models';

const PRICE_EPSILON = 1e-6;

const NOISE_MODEL_PATTERN =
  /(embedding|embed|tts|audio|speech|realtime|whisper|transcribe|image|imagen|dall-e|video|veo|sora|moderation|search|healthcare|nano-banana|omni|preview|latest|free|extended|batch|tee|nitro|floor|online|beta|202[4-9]-\d{2}-\d{2}|202[4-9]\d{4})/i;

export function parsePerMillionPrice(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return null;
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    return null;
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Number((numeric * 1_000_000).toFixed(6));
}

function parseDirectPerMillion(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return null;
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Number(numeric.toFixed(6));
}

function defaultCacheReadPrice(provider: ProviderName, priceIn: number): number {
  const ratio = provider === 'OpenAI' || provider === 'xAI' ? 0.25 : 0.1;
  return Number((priceIn * ratio).toFixed(4));
}

function defaultCacheWritePrice(provider: ProviderName, priceIn: number): number {
  return provider === 'Anthropic' ? Number((priceIn * 1.25).toFixed(4)) : priceIn;
}

function parseModelsDevContextTier(
  cost: RawModelsDevEntry['cost'] | undefined,
  provider: ProviderName,
  baseIn: number,
  baseCw: number,
  baseCr: number,
): ContextPricingTier | undefined {
  if (!cost || typeof cost !== 'object') return undefined;
  const tiers = (cost as { tiers?: unknown }).tiers;
  if (Array.isArray(tiers)) {
    for (const item of tiers) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const tierMeta = rec.tier as Record<string, unknown> | undefined;
      if (tierMeta?.type !== 'context') continue;
      const size = Number(tierMeta.size);
      const tIn = parseDirectPerMillion(rec.input);
      const tOut = parseDirectPerMillion(rec.output);
      if (Number.isFinite(size) && size > 0 && tIn !== null && tOut !== null) {
        const scale = baseIn > 0 ? tIn / baseIn : 1;
        const tCr =
          parseDirectPerMillion(rec.cache_read) ??
          (baseCr > 0 ? Number((baseCr * scale).toFixed(4)) : defaultCacheReadPrice(provider, tIn));
        const tCw =
          parseDirectPerMillion(rec.cache_write) ??
          (baseCw > 0 ? Number((baseCw * scale).toFixed(4)) : defaultCacheWritePrice(provider, tIn));
        return {
          thresholdTokens: Math.round(size),
          priceIn: tIn,
          priceCacheWrite: tCw,
          priceCacheRead: tCr,
          priceOut: tOut,
        };
      }
    }
  }
  const over = (cost as { context_over_200k?: Record<string, unknown> }).context_over_200k;
  if (over && typeof over === 'object') {
    const tIn = parseDirectPerMillion(over.input);
    const tOut = parseDirectPerMillion(over.output);
    if (tIn !== null && tOut !== null) {
      const scale = baseIn > 0 ? tIn / baseIn : 1;
      const tCr =
        parseDirectPerMillion(over.cache_read) ??
        (baseCr > 0 ? Number((baseCr * scale).toFixed(4)) : defaultCacheReadPrice(provider, tIn));
      const tCw =
        parseDirectPerMillion(over.cache_write) ??
        (baseCw > 0 ? Number((baseCw * scale).toFixed(4)) : defaultCacheWritePrice(provider, tIn));
      return {
        thresholdTokens: 200_000,
        priceIn: tIn,
        priceCacheWrite: tCw,
        priceCacheRead: tCr,
        priceOut: tOut,
      };
    }
  }
  return undefined;
}

function parseLiteLLMContextTier(
  entry: RawLiteLLMEntry,
  provider: ProviderName,
  baseIn: number,
  baseCw: number,
  baseCr: number,
): ContextPricingTier | undefined {
  const tIn = parsePerMillionPrice(entry.input_cost_per_token_above_200k_tokens);
  const tOut = parsePerMillionPrice(entry.output_cost_per_token_above_200k_tokens);
  if (tIn === null || tOut === null) return undefined;
  const scale = baseIn > 0 ? tIn / baseIn : 1;
  const tCr =
    parsePerMillionPrice(entry.cache_read_input_token_cost_above_200k_tokens) ??
    (baseCr > 0 ? Number((baseCr * scale).toFixed(4)) : defaultCacheReadPrice(provider, tIn));
  const tCw =
    parsePerMillionPrice(entry.cache_creation_input_token_cost_above_200k_tokens) ??
    (baseCw > 0 ? Number((baseCw * scale).toFixed(4)) : defaultCacheWritePrice(provider, tIn));
  return {
    thresholdTokens: 200_000,
    priceIn: tIn,
    priceCacheWrite: tCw,
    priceCacheRead: tCr,
    priceOut: tOut,
  };
}

function canonicalKey(rawId: string): string {
  return rawId
    .trim()
    .toLowerCase()
    .replace(/^(anthropic|openai|google|deepseek|x-ai|xai)\//, '')
    .replace(/(\d)-(\d)/g, '$1.$2');
}

function getOfficialUrl(provider: ProviderName): string {
  if (provider === 'Custom') return '';
  return OFFICIAL_PRICING_URLS[provider] ?? '';
}

interface RawOpenRouterModel {
  id?: unknown;
  name?: unknown;
  created?: unknown;
  context_length?: unknown;
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
    input_cache_read?: unknown;
    input_cache_write?: unknown;
  };
}

export function normalizeOpenRouterModels(
  payload: unknown,
  baseModels: ModelPricing[],
  nowIso: string,
): ModelPricing[] {
  const data = (payload as { data?: unknown } | null | undefined)?.data;
  if (!Array.isArray(data)) {
    return baseModels.map((m) => ({ ...m }));
  }

  const remoteById = new Map<string, RawOpenRouterModel>();
  const remoteByCanon = new Map<string, RawOpenRouterModel>();
  for (const item of data) {
    if (item && typeof item === 'object' && typeof (item as RawOpenRouterModel).id === 'string') {
      const id = (item as RawOpenRouterModel).id as string;
      remoteById.set(id, item as RawOpenRouterModel);
      if (!id.includes(':')) {
        remoteByCanon.set(canonicalKey(id), item as RawOpenRouterModel);
      }
    }
  }

  return baseModels.map((baseModel) => {
    const remote =
      (baseModel.openRouterId ? remoteById.get(baseModel.openRouterId) : undefined) ??
      remoteById.get(baseModel.id) ??
      remoteByCanon.get(canonicalKey(baseModel.id));

    if (!remote || !remote.pricing || typeof remote.pricing !== 'object') {
      return { ...baseModel };
    }

    const priceIn = parsePerMillionPrice(remote.pricing.prompt);
    const priceOut = parsePerMillionPrice(remote.pricing.completion);
    if (priceIn === null || priceOut === null) {
      return { ...baseModel };
    }

    const parsedCacheRead = parsePerMillionPrice(remote.pricing.input_cache_read);
    const parsedCacheWrite = parsePerMillionPrice(remote.pricing.input_cache_write);

    const contextWindow =
      typeof remote.context_length === 'number' &&
      Number.isFinite(remote.context_length) &&
      remote.context_length > 0
        ? Math.round(remote.context_length)
        : baseModel.contextWindow;

    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: parsedCacheRead ?? baseModel.priceCacheRead,
      priceCacheWrite: parsedCacheWrite ?? baseModel.priceCacheWrite,
      contextWindow,
      source: 'openrouter',
      updatedAt: nowIso,
    };
  });
}

export function discoverOpenRouterModels(
  payload: unknown,
  baseModels: ModelPricing[],
  nowIso: string,
): { models: ModelPricing[]; addedModels: ModelPricing[] } {
  const updated = normalizeOpenRouterModels(payload, baseModels, nowIso);
  const data = (payload as { data?: unknown } | null | undefined)?.data;
  if (!Array.isArray(data)) {
    return { models: updated, addedModels: [] };
  }

  const providerMap: Record<string, ProviderName> = {
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google',
    deepseek: 'DeepSeek',
    'x-ai': 'xAI',
  };

  const existingKeys = new Set(updated.map((m) => canonicalKey(m.id)));
  const buckets = new Map<ProviderName, Array<{ created: number; model: ModelPricing }>>();

  for (const raw of data as RawOpenRouterModel[]) {
    if (!raw || typeof raw.id !== 'string' || raw.id.includes(':')) continue;
    const [provSlug, ...rest] = raw.id.split('/');
    const provider = providerMap[provSlug];
    if (!provider || rest.length === 0) continue;
    const slug = rest.join('/');
    if (NOISE_MODEL_PATTERN.test(slug)) continue;

    const canon = canonicalKey(slug);
    if (existingKeys.has(canon)) continue;

    const priceIn = parsePerMillionPrice(raw.pricing?.prompt);
    const priceOut = parsePerMillionPrice(raw.pricing?.completion);
    if (priceIn === null || priceOut === null || (priceIn === 0 && priceOut === 0)) continue;

    const priceCacheRead =
      parsePerMillionPrice(raw.pricing?.input_cache_read) ??
      defaultCacheReadPrice(provider, priceIn);
    const priceCacheWrite =
      parsePerMillionPrice(raw.pricing?.input_cache_write) ??
      defaultCacheWritePrice(provider, priceIn);
    const rawName = typeof raw.name === 'string' ? raw.name.replace(/^[^:]+:\s*/, '').trim() : slug;
    const ctx =
      typeof raw.context_length === 'number' && raw.context_length > 0
        ? Math.round(raw.context_length)
        : 200_000;

    const model: ModelPricing = {
      id: canon,
      openRouterId: raw.id,
      name: rawName || slug,
      provider,
      priceIn,
      priceCacheWrite,
      priceCacheRead,
      priceOut,
      contextWindow: ctx,
      source: 'openrouter',
      updatedAt: nowIso,
      officialPricingUrl: getOfficialUrl(provider),
    };
    const arr = buckets.get(provider) ?? [];
    arr.push({ created: Number(raw.created ?? 0) || 0, model });
    buckets.set(provider, arr);
  }

  const addedModels: ModelPricing[] = [];
  for (const rows of buckets.values()) {
    rows.sort((a, b) => b.created - a.created);
    for (const r of rows.slice(0, 16)) {
      if (!existingKeys.has(r.model.id)) {
        existingKeys.add(r.model.id);
        addedModels.push(r.model);
      }
    }
  }

  return {
    models: [...addedModels, ...updated],
    addedModels,
  };
}

interface RawModelsDevEntry {
  id?: unknown;
  name?: unknown;
  release_date?: unknown;
  cost?: {
    input?: unknown;
    output?: unknown;
    cache_read?: unknown;
    cache_write?: unknown;
  };
  limit?: {
    context?: unknown;
  };
}

export function normalizeModelsDevModels(
  payload: unknown,
  baseModels: ModelPricing[],
  nowIso: string,
  options: { discoverNew?: boolean } = {},
): { models: ModelPricing[]; addedModels: ModelPricing[] } {
  if (!payload || typeof payload !== 'object') {
    return { models: baseModels.map((m) => ({ ...m })), addedModels: [] };
  }

  const providerBuckets: Array<{ key: string; provider: ProviderName; orPrefix: string }> = [
    { key: 'google', provider: 'Google', orPrefix: 'google' },
    { key: 'anthropic', provider: 'Anthropic', orPrefix: 'anthropic' },
    { key: 'openai', provider: 'OpenAI', orPrefix: 'openai' },
    { key: 'deepseek', provider: 'DeepSeek', orPrefix: 'deepseek' },
    { key: 'xai', provider: 'xAI', orPrefix: 'x-ai' },
  ];

  const remoteByCanon = new Map<string, { entry: RawModelsDevEntry; provider: ProviderName; orPrefix: string; rawKey: string }>();
  const discoveredByProvider = new Map<ProviderName, Array<{ releaseDate: string; model: ModelPricing }>>();

  for (const pb of providerBuckets) {
    const provObj = (payload as Record<string, unknown>)[pb.key] as { models?: Record<string, RawModelsDevEntry> } | undefined;
    const mods = provObj?.models;
    if (!mods || typeof mods !== 'object') continue;

    for (const [rawKey, entry] of Object.entries(mods)) {
      if (!entry || typeof entry !== 'object') continue;
      const canon = canonicalKey(rawKey);
      if (!remoteByCanon.has(canon)) {
        remoteByCanon.set(canon, { entry, provider: pb.provider, orPrefix: pb.orPrefix, rawKey });
      }

      if (!options.discoverNew) continue;
      if (NOISE_MODEL_PATTERN.test(rawKey)) continue;
      const priceIn = parseDirectPerMillion(entry.cost?.input);
      const priceOut = parseDirectPerMillion(entry.cost?.output);
      if (priceIn === null || priceOut === null || (priceIn === 0 && priceOut === 0)) continue;

      const priceCacheRead =
        parseDirectPerMillion(entry.cost?.cache_read) ??
        defaultCacheReadPrice(pb.provider, priceIn);
      const priceCacheWrite =
        parseDirectPerMillion(entry.cost?.cache_write) ??
        defaultCacheWritePrice(pb.provider, priceIn);
      const contextTier = parseModelsDevContextTier(
        entry.cost,
        pb.provider,
        priceIn,
        priceCacheWrite,
        priceCacheRead,
      );
      const ctx =
        typeof entry.limit?.context === 'number' && entry.limit.context > 0
          ? Math.round(entry.limit.context)
          : 200_000;
      const releaseDate = typeof entry.release_date === 'string' ? entry.release_date : '';
      const displayName = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : rawKey;

      const model: ModelPricing = {
        id: canon,
        openRouterId: `${pb.orPrefix}/${canon}`,
        name: displayName,
        provider: pb.provider,
        priceIn,
        priceCacheWrite,
        priceCacheRead,
        priceOut,
        contextWindow: ctx,
        source: 'models-dev',
        updatedAt: nowIso,
        officialPricingUrl: getOfficialUrl(pb.provider),
        ...(contextTier ? { contextTier } : {}),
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
    const resolvedCacheRead = priceCacheRead ?? baseModel.priceCacheRead;
    const resolvedCacheWrite =
      priceCacheWrite !== null
        ? priceCacheWrite
        : baseModel.provider !== 'Anthropic' && baseModel.priceCacheWrite > priceIn
          ? priceIn
          : baseModel.priceCacheWrite;
    const contextTier =
      parseModelsDevContextTier(
        hit.entry.cost,
        baseModel.provider,
        priceIn,
        resolvedCacheWrite,
        resolvedCacheRead,
      ) ?? baseModel.contextTier;
    const ctx =
      typeof hit.entry.limit?.context === 'number' && hit.entry.limit.context > 0
        ? Math.round(hit.entry.limit.context)
        : baseModel.contextWindow;

    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: resolvedCacheRead,
      priceCacheWrite: resolvedCacheWrite,
      contextWindow: ctx,
      ...(contextTier ? { contextTier } : {}),
      source: 'models-dev' as PriceSource,
      updatedAt: nowIso,
    };
  });

  const existingKeys = new Set(updated.map((m) => canonicalKey(m.id)));
  const addedModels: ModelPricing[] = [];

  if (options.discoverNew) {
    for (const rows of discoveredByProvider.values()) {
      rows.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
      for (const r of rows.slice(0, 20)) {
        if (!existingKeys.has(r.model.id)) {
          existingKeys.add(r.model.id);
          addedModels.push(r.model);
        }
      }
    }
  }

  return {
    models: [...addedModels, ...updated],
    addedModels,
  };
}

interface RawLiteLLMEntry {
  input_cost_per_token?: unknown;
  output_cost_per_token?: unknown;
  cache_read_input_token_cost?: unknown;
  cache_creation_input_token_cost?: unknown;
  input_cost_per_token_above_200k_tokens?: unknown;
  output_cost_per_token_above_200k_tokens?: unknown;
  cache_read_input_token_cost_above_200k_tokens?: unknown;
  cache_creation_input_token_cost_above_200k_tokens?: unknown;
  max_input_tokens?: unknown;
  litellm_provider?: unknown;
}

const LITELLM_REGIONAL_PREFIX =
  /^(us|eu|jp|apac|in|au|ca|us-gov|global)\.|^(bedrock|vertex|azure|openrouter|together|fireworks|groq|perplexity|cohere|mistral)\//i;

function inferProviderFromLiteLLM(key: string, rawProv?: unknown): ProviderName | null {
  const k = key.toLowerCase();
  const p = typeof rawProv === 'string' ? rawProv.toLowerCase() : '';
  if (k.startsWith('claude') || p === 'anthropic') return 'Anthropic';
  if (k.startsWith('gpt-') || k.startsWith('o3') || k.startsWith('o4') || p === 'openai') return 'OpenAI';
  if (k.startsWith('gemini-') || p === 'gemini') return 'Google';
  if (k.startsWith('deepseek') || p === 'deepseek') return 'DeepSeek';
  if (k.startsWith('grok') || p === 'xai') return 'xAI';
  return null;
}

export function discoverLiteLLMModels(
  payload: unknown,
  baseModels: ModelPricing[],
  nowIso: string,
): { models: ModelPricing[]; addedModels: ModelPricing[] } {
  if (!payload || typeof payload !== 'object') {
    return { models: baseModels.map((m) => ({ ...m })), addedModels: [] };
  }

  const remoteByCanon = new Map<string, RawLiteLLMEntry>();
  const discovered: ModelPricing[] = [];
  const existingKeys = new Set(baseModels.map((m) => canonicalKey(m.id)));

  for (const [rawKey, val] of Object.entries(payload as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    if (rawKey.includes('/') || LITELLM_REGIONAL_PREFIX.test(rawKey)) continue;
    const entry = val as RawLiteLLMEntry;
    const canon = canonicalKey(rawKey);
    if (!remoteByCanon.has(canon)) {
      remoteByCanon.set(canon, entry);
    }

    if (NOISE_MODEL_PATTERN.test(rawKey) || existingKeys.has(canon)) continue;
    const provider = inferProviderFromLiteLLM(rawKey, entry.litellm_provider);
    if (!provider) continue;
    const priceIn = parsePerMillionPrice(entry.input_cost_per_token);
    const priceOut = parsePerMillionPrice(entry.output_cost_per_token);
    if (priceIn === null || priceOut === null || (priceIn === 0 && priceOut === 0)) continue;

    const priceCacheRead =
      parsePerMillionPrice(entry.cache_read_input_token_cost) ??
      defaultCacheReadPrice(provider, priceIn);
    const priceCacheWrite =
      parsePerMillionPrice(entry.cache_creation_input_token_cost) ??
      defaultCacheWritePrice(provider, priceIn);
    const contextTier = parseLiteLLMContextTier(
      entry,
      provider,
      priceIn,
      priceCacheWrite,
      priceCacheRead,
    );
    const ctx =
      typeof entry.max_input_tokens === 'number' && entry.max_input_tokens > 0
        ? Math.round(entry.max_input_tokens)
        : 200_000;

    if (discovered.length < 48) {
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
        source: 'litellm-live',
        updatedAt: nowIso,
        officialPricingUrl: getOfficialUrl(provider),
        ...(contextTier ? { contextTier } : {}),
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
    const resolvedCacheRead = priceCacheRead ?? baseModel.priceCacheRead;
    const resolvedCacheWrite = priceCacheWrite ?? baseModel.priceCacheWrite;
    const contextTier =
      parseLiteLLMContextTier(
        entry,
        baseModel.provider,
        priceIn,
        resolvedCacheWrite,
        resolvedCacheRead,
      ) ?? baseModel.contextTier;
    const ctx =
      typeof entry.max_input_tokens === 'number' && entry.max_input_tokens > 0
        ? Math.round(entry.max_input_tokens)
        : baseModel.contextWindow;

    return {
      ...baseModel,
      priceIn,
      priceOut,
      priceCacheRead: resolvedCacheRead,
      priceCacheWrite: resolvedCacheWrite,
      contextWindow: ctx,
      ...(contextTier ? { contextTier } : {}),
      source: 'litellm-live' as PriceSource,
      updatedAt: nowIso,
    };
  });

  return {
    models: [...discovered, ...updated],
    addedModels: discovered,
  };
}

function pricesDiffer(a: number, b: number): boolean {
  return Math.abs(a - b) > PRICE_EPSILON;
}

export function computePriceDiffs(
  currentModels: ModelPricing[],
  candidateModels: ModelPricing[],
): PriceDiff[] {
  const candidateById = new Map(candidateModels.map((m) => [m.id, m]));
  const diffs: PriceDiff[] = [];

  for (const current of currentModels) {
    if (current.isCustomOverride === true) {
      continue;
    }
    const candidate = candidateById.get(current.id);
    if (!candidate) {
      continue;
    }

    if (
      pricesDiffer(current.priceIn, candidate.priceIn) ||
      pricesDiffer(current.priceCacheWrite, candidate.priceCacheWrite) ||
      pricesDiffer(current.priceCacheRead, candidate.priceCacheRead) ||
      pricesDiffer(current.priceOut, candidate.priceOut)
    ) {
      diffs.push({
        modelId: current.id,
        modelName: current.name,
        oldPricing: {
          priceIn: current.priceIn,
          priceCacheWrite: current.priceCacheWrite,
          priceCacheRead: current.priceCacheRead,
          priceOut: current.priceOut,
        },
        newPricing: {
          priceIn: candidate.priceIn,
          priceCacheWrite: candidate.priceCacheWrite,
          priceCacheRead: candidate.priceCacheRead,
          priceOut: candidate.priceOut,
        },
      });
    }
  }

  return diffs;
}

export function applyPriceDiffs(
  currentModels: ModelPricing[],
  diffs: PriceDiff[],
  options?: { source?: PriceSource; updatedAt?: string },
): ModelPricing[] {
  const diffById = new Map(diffs.map((d) => [d.modelId, d]));
  const nextSource: PriceSource = options?.source ?? 'openrouter';
  const nextUpdatedAt = options?.updatedAt ?? new Date().toISOString();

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
      updatedAt: nextUpdatedAt,
    };
  });
}

function buildOfflineFallbackModels(currentModels: ModelPricing[]): ModelPricing[] {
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

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function syncModelPrices(
  currentModels: ModelPricing[],
  options: {
    locked: boolean;
    offlineOnly?: boolean;
    source?: PricingRegistryId;
    discoverNew?: boolean;
    applyImmediately?: boolean;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    nowIso?: () => string;
  },
): Promise<PricingSyncResult> {
  const syncedAt = (options.nowIso ?? (() => new Date().toISOString()))();

  if (options.offlineOnly) {
    return {
      status: 'locked',
      models: currentModels,
      diffs: [],
      addedModels: [],
      syncedAt,
      errorMessage: 'offline-manual-mode',
    };
  }

  if (options.locked) {
    return {
      status: 'locked',
      models: currentModels,
      diffs: [],
      addedModels: [],
      syncedAt,
    };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  // Preserve legacy default ('openrouter', discoverNew=false) when source is omitted
  const requestedSource: PricingRegistryId = options.source ?? 'openrouter';
  const discoverNew = Boolean(options.discoverNew);
  const applyImmediately = Boolean(options.applyImmediately);

  const attemptOrder: Array<'models-dev' | 'openrouter' | 'litellm'> =
    requestedSource === 'auto'
      ? ['models-dev', 'openrouter', 'litellm']
      : [requestedSource];

  let lastError = 'Network error';

  for (const target of attemptOrder) {
    try {
      let candidateModels: ModelPricing[];
      let addedModels: ModelPricing[] = [];
      let sourceUsed: PriceSource;

      if (target === 'models-dev') {
        const payload = await fetchJsonWithTimeout(MODELS_DEV_API_URL, fetchFn, timeoutMs);
        const res = normalizeModelsDevModels(payload, currentModels, syncedAt, { discoverNew });
        candidateModels = res.models;
        addedModels = res.addedModels;
        sourceUsed = 'models-dev';
      } else if (target === 'litellm') {
        const payload = await fetchJsonWithTimeout(LITELLM_PRICING_URL, fetchFn, timeoutMs);
        const res = discoverLiteLLMModels(payload, currentModels, syncedAt);
        candidateModels = res.models;
        addedModels = discoverNew ? res.addedModels : [];
        if (!discoverNew) {
          candidateModels = candidateModels.filter((m) =>
            currentModels.some((c) => c.id === m.id),
          );
        }
        sourceUsed = 'litellm-live';
      } else {
        const payload = await fetchJsonWithTimeout(OPENROUTER_MODELS_URL, fetchFn, timeoutMs);
        const rawData = (payload as { data?: unknown } | null | undefined)?.data;
        if (!Array.isArray(rawData)) {
          throw new Error('Invalid OpenRouter payload');
        }
        if (discoverNew) {
          const res = discoverOpenRouterModels(payload, currentModels, syncedAt);
          candidateModels = res.models;
          addedModels = res.addedModels;
        } else {
          candidateModels = normalizeOpenRouterModels(payload, currentModels, syncedAt);
        }
        sourceUsed = 'openrouter';
      }

      const diffs = computePriceDiffs(currentModels, candidateModels);

      if (applyImmediately) {
        const appliedExisting = applyPriceDiffs(
          currentModels.map((m) => {
            if (m.isCustomOverride) return m;
            const match = candidateModels.find((c) => c.id === m.id);
            return match
              ? {
                  ...m,
                  contextWindow: match.contextWindow,
                  ...(match.contextTier ? { contextTier: match.contextTier } : {}),
                  source: sourceUsed,
                  updatedAt: syncedAt,
                }
              : m;
          }),
          diffs,
          { source: sourceUsed, updatedAt: syncedAt },
        );
        return {
          status: 'synced',
          models: [...addedModels, ...appliedExisting],
          diffs,
          addedModels,
          sourceUsed,
          syncedAt,
        };
      }

      if (diffs.length > 0) {
        return {
          status: 'synced',
          models: currentModels,
          diffs,
          addedModels,
          sourceUsed,
          syncedAt,
        };
      }

      const preserved = candidateModels.map((candidate) => {
        const prev = currentModels.find((m) => m.id === candidate.id);
        return prev?.isCustomOverride ? { ...prev } : candidate;
      });

      return {
        status: 'synced',
        models: preserved,
        diffs: [],
        addedModels,
        sourceUsed,
        syncedAt,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
    }
  }

  return {
    status: 'offline-fallback',
    models: buildOfflineFallbackModels(currentModels),
    diffs: [],
    addedModels: [],
    syncedAt,
    errorMessage: lastError,
  };
}

export function applyManualPriceOverride(
  model: ModelPricing,
  patch: Partial<
    Pick<ModelPricing, 'priceIn' | 'priceCacheWrite' | 'priceCacheRead' | 'priceOut'>
  >,
): ModelPricing {
  const pickValid = (nextVal: number | undefined, fallback: number): number => {
    if (nextVal === undefined) return fallback;
    return Number.isFinite(nextVal) && nextVal >= 0 ? nextVal : fallback;
  };

  const { contextTier: _dropTier, ...rest } = model;
  return {
    ...rest,
    priceIn: pickValid(patch.priceIn, model.priceIn),
    priceCacheWrite: pickValid(patch.priceCacheWrite, model.priceCacheWrite),
    priceCacheRead: pickValid(patch.priceCacheRead, model.priceCacheRead),
    priceOut: pickValid(patch.priceOut, model.priceOut),
    source: 'custom',
    isCustomOverride: true,
    updatedAt: new Date().toISOString(),
  };
}

export function resetModelPriceOverride(
  modelId: string,
  referenceModels: ModelPricing[],
  currentModels: ModelPricing[],
): ModelPricing[] {
  const refById = new Map(referenceModels.map((m) => [m.id, m]));

  return currentModels.map((model) => {
    if (model.id !== modelId) {
      return model;
    }
    const ref = refById.get(modelId);
    if (!ref) {
      return {
        ...model,
        isCustomOverride: false,
      };
    }
    const { contextTier: _dropTier, ...rest } = model;
    return {
      ...rest,
      priceIn: ref.priceIn,
      priceCacheWrite: ref.priceCacheWrite,
      priceCacheRead: ref.priceCacheRead,
      priceOut: ref.priceOut,
      ...(ref.contextTier ? { contextTier: { ...ref.contextTier } } : {}),
      source: ref.source,
      updatedAt: ref.updatedAt,
      isCustomOverride: false,
    };
  });
}

import { describe, expect, it, vi } from 'vitest';
import {
  cloneSnapshotModels,
  OFFICIAL_PRICING_URLS,
  SNAPSHOT_MODELS,
} from '../../data/pricingSnapshot';
import {
  applyManualPriceOverride,
  applyPriceDiffs,
  computePriceDiffs,
  discoverLiteLLMModels,
  normalizeModelsDevModels,
  normalizeOpenRouterModels,
  parsePerMillionPrice,
  resetModelPriceOverride,
  syncModelPrices,
} from '../priceRegistry';
import { calculateCostReceipt } from '../pricingMath';

describe('priceRegistry (4-Layer Price Trust)', () => {
  it('provides LiteLLM-aligned snapshot models and all 4 official pricing URLs', () => {
    expect(SNAPSHOT_MODELS.length).toBeGreaterThanOrEqual(11);
    expect(OFFICIAL_PRICING_URLS.Anthropic).toContain('anthropic.com');
    expect(OFFICIAL_PRICING_URLS.OpenAI).toContain('openai.com');
    expect(OFFICIAL_PRICING_URLS.Google).toContain('ai.google.dev');
    expect(OFFICIAL_PRICING_URLS.DeepSeek).toContain('deepseek.com');
  });

  it('parses OpenRouter per-token decimal strings cleanly and rejects negative/invalid values', () => {
    expect(parsePerMillionPrice('0.000003')).toBe(3);
    expect(parsePerMillionPrice('0.000015')).toBe(15);
    expect(parsePerMillionPrice('0')).toBe(0);
    expect(parsePerMillionPrice('-1')).toBeNull();
    expect(parsePerMillionPrice('')).toBeNull();
    expect(parsePerMillionPrice(undefined)).toBeNull();
    expect(parsePerMillionPrice('NaN')).toBeNull();
  });

  it('preserves existing cache pricing when OpenRouter omits input_cache_read/write', () => {
    const base = cloneSnapshotModels();
    const claudeBefore = base.find((m) => m.id === 'claude-sonnet-4')!;

    const normalized = normalizeOpenRouterModels(
      {
        data: [
          {
            id: 'anthropic/claude-sonnet-4',
            context_length: 200_000,
            pricing: {
              prompt: '0.0000035',
              completion: '0.000016',
            },
          },
        ],
      },
      base,
      '2026-06-01T00:00:00.000Z',
    );

    const claudeAfter = normalized.find((m) => m.id === 'claude-sonnet-4')!;
    expect(claudeAfter.priceIn).toBe(3.5);
    expect(claudeAfter.priceOut).toBe(16);
    expect(claudeAfter.priceCacheRead).toBe(claudeBefore.priceCacheRead);
    expect(claudeAfter.priceCacheWrite).toBe(claudeBefore.priceCacheWrite);
    expect(claudeAfter.source).toBe('openrouter');
  });

  it('detects price diffs without silently overwriting and honors lock + custom overrides', async () => {
    const base = cloneSnapshotModels();
    const overridden = base.map((m) =>
      m.id === 'gpt-4o'
        ? applyManualPriceOverride(m, { priceIn: 9.99 })
        : m,
    );

    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'anthropic/claude-sonnet-4',
            pricing: { prompt: '0.000004', completion: '0.000018' },
          },
          {
            id: 'openai/gpt-4o',
            pricing: { prompt: '0.000001', completion: '0.000005' },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    // 1. Locked mode returns immediately without fetching or overwriting
    const lockedRes = await syncModelPrices(overridden, {
      locked: true,
      fetchImpl: mockFetch,
    });
    expect(lockedRes.status).toBe('locked');
    expect(lockedRes.diffs).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();

    // 2. Unlocked sync reports diffs (Giá cũ -> Giá mới) WITHOUT mutating models yet,
    // and skips models marked isCustomOverride === true
    const syncRes = await syncModelPrices(overridden, {
      locked: false,
      fetchImpl: mockFetch,
      nowIso: () => '2026-06-01T12:00:00.000Z',
    });
    expect(syncRes.status).toBe('synced');
    expect(syncRes.diffs).toHaveLength(1);
    expect(syncRes.diffs[0].modelId).toBe('claude-sonnet-4');
    expect(syncRes.diffs[0].oldPricing.priceIn).toBe(3);
    expect(syncRes.diffs[0].newPricing.priceIn).toBe(4);
    expect(
      syncRes.models.find((m) => m.id === 'claude-sonnet-4')?.priceIn,
    ).toBe(3);

    // 3. Explicit applyPriceDiffs updates non-overridden models while keeping custom override intact
    const applied = applyPriceDiffs(syncRes.models, syncRes.diffs);
    expect(applied.find((m) => m.id === 'claude-sonnet-4')?.priceIn).toBe(4);
    expect(applied.find((m) => m.id === 'gpt-4o')?.priceIn).toBe(9.99);
    expect(applied.find((m) => m.id === 'gpt-4o')?.isCustomOverride).toBe(true);

    // 4. Resetting custom override restores reference pricing & clears flag
    const reset = resetModelPriceOverride('gpt-4o', SNAPSHOT_MODELS, applied);
    const gptRestored = reset.find((m) => m.id === 'gpt-4o')!;
    expect(gptRestored.isCustomOverride).toBe(false);
    expect(gptRestored.priceIn).toBe(2.5);
    expect(gptRestored.source).toBe('litellm-snapshot');
  });

  it('falls back cleanly to SNAPSHOT_MODELS on network failure while preserving custom overrides', async () => {
    const base = cloneSnapshotModels().map((m) =>
      m.id === 'claude-opus-4'
        ? applyManualPriceOverride(m, { priceOut: 88.88 })
        : m,
    );

    const failingFetch = vi.fn(async () => {
      throw new Error('Network unreachable');
    }) as unknown as typeof fetch;

    const fallback = await syncModelPrices(base, {
      locked: false,
      fetchImpl: failingFetch,
    });

    expect(fallback.status).toBe('offline-fallback');
    expect(fallback.diffs).toEqual([]);
    expect(fallback.errorMessage).toContain('Network unreachable');
    expect(fallback.models.find((m) => m.id === 'claude-opus-4')?.priceOut).toBe(
      88.88,
    );
    expect(
      fallback.models.find((m) => m.id === 'claude-sonnet-4')?.source,
    ).toBe('litellm-snapshot');
  });

  it('computePriceDiffs excludes custom-overridden models directly', () => {
    const current = cloneSnapshotModels().map((m) =>
      m.id === 'gemini-2.5-pro'
        ? applyManualPriceOverride(m, { priceIn: 99 })
        : m,
    );
    const candidate = cloneSnapshotModels().map((m) =>
      m.id === 'gemini-2.5-pro' ? { ...m, priceIn: 2.0 } : m,
    );
    expect(computePriceDiffs(current, candidate)).toEqual([]);
  });

  it('normalizes models.dev payloads and discovers newly released flagship models', () => {
    const base = cloneSnapshotModels();
    const res = normalizeModelsDevModels(
      {
        anthropic: {
          models: {
            'claude-future-6': {
              name: 'Claude Future 6',
              release_date: '2026-12-01',
              cost: { input: 6, output: 30, cache_read: 0.3, cache_write: 7.5 },
              limit: { context: 2_000_000 },
            },
            'claude-future-6-preview': {
              name: 'Noise Preview',
              release_date: '2026-12-05',
              cost: { input: 6, output: 30 },
            },
          },
        },
      },
      base,
      '2026-12-06T00:00:00.000Z',
      { discoverNew: true },
    );

    expect(res.addedModels.some((m) => m.id === 'claude-future-6')).toBe(true);
    expect(res.addedModels.some((m) => m.id.includes('preview'))).toBe(false);
    const discovered = res.models.find((m) => m.id === 'claude-future-6')!;
    expect(discovered.priceIn).toBe(6);
    expect(discovered.priceOut).toBe(30);
    expect(discovered.source).toBe('models-dev');
  });

  it('parses models.dev context_over_200k tiers and sanitizes stale non-Anthropic cache write rates', () => {
    const base = cloneSnapshotModels().map((m) =>
      m.id === 'gpt-5.4' ? { ...m, priceCacheWrite: 3.125 } : m,
    );
    const res = normalizeModelsDevModels(
      {
        openai: {
          models: {
            'gpt-5.4': {
              name: 'GPT-5.4',
              release_date: '2026-08-01',
              cost: {
                input: 2.5,
                output: 15,
                cache_read: 0.25,
                context_over_200k: {
                  input: 5,
                  output: 22.5,
                  cache_read: 0.5,
                },
              },
              limit: { context: 1_050_000 },
            },
          },
        },
      },
      base,
      '2026-12-07T00:00:00.000Z',
    );
    const updated = res.models.find((m) => m.id === 'gpt-5.4')!;
    expect(updated.priceCacheWrite).toBe(2.5);
    expect(updated.contextTier).toBeDefined();
    expect(updated.contextTier?.thresholdTokens).toBe(200_000);
    expect(updated.contextTier?.priceIn).toBe(5);
    expect(updated.contextTier?.priceOut).toBe(22.5);
    expect(updated.contextTier?.priceCacheRead).toBe(0.5);
  });

  it('parses BerriAI/LiteLLM above_200k_tokens context tiers', () => {
    const base = cloneSnapshotModels();
    const ll = discoverLiteLLMModels(
      {
        'gpt-6.6-tiered': {
          litellm_provider: 'openai',
          input_cost_per_token: 0.000002,
          output_cost_per_token: 0.000012,
          cache_read_input_token_cost: 0.0000002,
          input_cost_per_token_above_200k_tokens: 0.000004,
          output_cost_per_token_above_200k_tokens: 0.000018,
          cache_read_input_token_cost_above_200k_tokens: 0.0000004,
          max_input_tokens: 1_000_000,
        },
      },
      base,
      '2026-12-07T00:00:00.000Z',
    );
    const discovered = ll.models.find((m) => m.id === 'gpt-6.6-tiered')!;
    expect(discovered.contextTier?.thresholdTokens).toBe(200_000);
    expect(discovered.contextTier?.priceIn).toBe(4);
    expect(discovered.contextTier?.priceOut).toBe(18);
    expect(discovered.contextTier?.priceCacheRead).toBe(0.4);
  });

  it('parses BerriAI/LiteLLM JSON while filtering regional prefixes and supports auto fallback', async () => {
    const base = cloneSnapshotModels();
    const ll = discoverLiteLLMModels(
      {
        'us.anthropic.claude-opus-9': {
          input_cost_per_token: 0.00001,
          output_cost_per_token: 0.00005,
        },
        'gpt-6.5-nova': {
          litellm_provider: 'openai',
          input_cost_per_token: 0.000003,
          output_cost_per_token: 0.000015,
          cache_read_input_token_cost: 0.0000003,
          max_input_tokens: 1_000_000,
        },
      },
      base,
      '2026-12-06T00:00:00.000Z',
    );
    expect(ll.addedModels.some((m) => m.id === 'gpt-6.5-nova')).toBe(true);
    expect(ll.addedModels.some((m) => m.id.includes('us.'))).toBe(false);

    // Auto fallback: models.dev fails -> OpenRouter succeeds
    let callCount = 0;
    const mockAutoFetch = vi.fn(async (url: string) => {
      callCount += 1;
      if (url.includes('models.dev')) {
        throw new Error('models.dev temporarily down');
      }
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              id: 'openai/gpt-6.9-ultra',
              name: 'OpenAI: GPT-6.9 Ultra',
              created: 1796000000,
              context_length: 1_050_000,
              pricing: { prompt: '0.000009', completion: '0.000045' },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const autoRes = await syncModelPrices(base, {
      locked: false,
      source: 'auto',
      discoverNew: true,
      applyImmediately: true,
      fetchImpl: mockAutoFetch,
    });
    expect(callCount).toBe(2);
    expect(autoRes.status).toBe('synced');
    expect(autoRes.sourceUsed).toBe('openrouter');
    expect(autoRes.addedModels?.some((m) => m.id === 'gpt-6.9-ultra')).toBe(true);
    expect(autoRes.models.some((m) => m.id === 'gpt-6.9-ultra')).toBe(true);
  });

  it('clears contextTier on manual override and restores it on reset', () => {
    const base = cloneSnapshotModels();
    const gem = base.find((m) => m.id === 'gemini-2.5-pro')!;
    expect(gem.contextTier).toBeDefined();

    const overridden = applyManualPriceOverride(gem, {
      priceIn: 1.0,
      priceCacheWrite: 1.0,
      priceCacheRead: 0.1,
      priceOut: 2.0,
    });
    expect(overridden.contextTier).toBeUndefined();

    const receipt = calculateCostReceipt(
      {
        uncachedInputTokens: 300_000,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 100_000,
        thinkingTokens: 0,
        agenticTurns: 1,
      },
      overridden,
    );
    expect(receipt.turnCostUSD).toBeCloseTo(0.5, 6);

    const updated = base.map((m) => (m.id === 'gemini-2.5-pro' ? overridden : m));
    const reset = resetModelPriceOverride('gemini-2.5-pro', SNAPSHOT_MODELS, updated);
    const restored = reset.find((m) => m.id === 'gemini-2.5-pro')!;
    expect(restored.isCustomOverride).toBe(false);
    expect(restored.contextTier?.thresholdTokens).toBe(200_000);
  });
});

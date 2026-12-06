import { describe, expect, it } from 'vitest';
import { SNAPSHOT_MODELS } from '../../data/pricingSnapshot';
import { resolveCliModelPricing } from '../cliModelMapper';

describe('cliModelMapper', () => {
  it('maps real agy Gemini 4 & Orchestrator model IDs to 2026 flagship families', () => {
    const neon = resolveCliModelPricing('gemini-4-neon-xhigh', SNAPSHOT_MODELS);
    expect(neon.matchType).toBe('family-mapped');
    expect(neon.matchedModelId).toBe('gemini-4-neon');
    expect(neon.provenanceLabel).toContain('Ước tính ánh xạ');

    const orch = resolveCliModelPricing('gemini-pro-orchestrator-neon', SNAPSHOT_MODELS);
    expect(orch.matchType).toBe('family-mapped');
    expect(orch.matchedModelId).toBe('gemini-4-neon');

    const carbon = resolveCliModelPricing('gemini-4-carbon-medium', SNAPSHOT_MODELS);
    expect(carbon.matchType).toBe('family-mapped');
    expect(carbon.matchedModelId).toBe('gemini-4-carbon');

    const hydrogen = resolveCliModelPricing('gemini-4-hydrogen-low', SNAPSHOT_MODELS);
    expect(hydrogen.matchType).toBe('family-mapped');
    expect(hydrogen.matchedModelId).toBe('gemini-4-hydrogen');
  });

  it('maps real agy Claude 5.5 model IDs to Claude 5.5 Opus and Sonnet flagships', () => {
    const opus = resolveCliModelPricing('claude-opus-5-5-high', SNAPSHOT_MODELS);
    expect(opus.matchType).toBe('family-mapped');
    expect(opus.matchedModelId).toBe('claude-opus-5.5');

    const sonnet = resolveCliModelPricing('claude-sonnet-5-5-medium', SNAPSHOT_MODELS);
    expect(sonnet.matchType).toBe('family-mapped');
    expect(sonnet.matchedModelId).toBe('claude-sonnet-5.5');
  });

  it('matches exact snapshot, OpenRouter, and canonical dot/dash version IDs directly', () => {
    const exact = resolveCliModelPricing('anthropic/claude-sonnet-4', SNAPSHOT_MODELS);
    expect(exact.matchType).toBe('exact');
    expect(exact.matchedModelId).toBe('claude-sonnet-4');
    expect(exact.provenanceLabel).toBe('Snapshot Chuẩn');

    const opus46 = resolveCliModelPricing('claude-opus-4-6', SNAPSHOT_MODELS);
    expect(opus46.matchType).toBe('exact');
    expect(opus46.matchedModelId).toBe('claude-opus-4.6');
    expect(opus46.pricing.priceIn).toBe(5);
    expect(opus46.pricing.priceOut).toBe(25);
  });

  it('strips dynamic date/thinking suffixes to match custom catalog models', () => {
    const customCatalog = [
      ...SNAPSHOT_MODELS,
      {
        id: 'acme-titan-3.5',
        name: 'Acme Titan 3.5',
        provider: 'OpenAI' as const,
        openRouterId: 'openai/acme-titan-3.5',
        priceIn: 4.0,
        priceCacheWrite: 4.0,
        priceCacheRead: 0.4,
        priceOut: 16.0,
        contextWindow: 500_000,
        source: 'models-dev' as const,
        updatedAt: '2026-12-07T00:00:00.000Z',
        officialPricingUrl: 'https://openai.com/api/pricing/',
      },
    ];
    const stripped = resolveCliModelPricing('acme-titan-3-5-20261201-high', customCatalog);
    expect(stripped.matchType).toBe('family-mapped');
    expect(stripped.matchedModelId).toBe('acme-titan-3.5');
    expect(stripped.pricing.priceIn).toBe(4.0);
  });

  it('gives highest priority to manual custom overrides', () => {
    const res = resolveCliModelPricing('gemini-4-neon-xhigh', SNAPSHOT_MODELS, {
      'gemini-4-neon-xhigh': {
        priceIn: 4.5,
        priceCacheWrite: 4.5,
        priceCacheRead: 0.45,
        priceOut: 18.0,
      },
    });
    expect(res.matchType).toBe('custom-override');
    expect(res.pricing.priceIn).toBe(4.5);
    expect(res.pricing.priceOut).toBe(18.0);
    expect(res.provenanceLabel).toBe('Tùy chỉnh');
  });

  it('falls back safely on unknown model IDs', () => {
    const res = resolveCliModelPricing('mystery-model-99', SNAPSHOT_MODELS);
    expect(res.matchType).toBe('fallback');
    expect(res.provenanceLabel).toBe('Mặc định tạm tính');
    expect(res.pricing.priceIn).toBeGreaterThan(0);
  });
});

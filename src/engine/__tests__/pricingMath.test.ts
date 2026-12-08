import { describe, expect, it } from 'vitest';
import { SNAPSHOT_MODELS } from '../../data/pricingSnapshot';
import { DEFAULT_VND_RATE, type TokenUsageInput } from '../../types/models';
import {
  calculateCostReceipt,
  calculateTotalPromptCostUSD,
  calculateTurnCostUSD,
  formatMoney,
  usdToVnd,
} from '../pricingMath';

describe('pricingMath', () => {
  const claudeSonnet = SNAPSHOT_MODELS.find((m) => m.id === 'claude-sonnet-4')!;

  it('computes exact turnCostUSD and totalPromptCostUSD across all 4 token buckets', () => {
    const usage: TokenUsageInput = {
      uncachedInputTokens: 20_000,
      cacheWriteTokens: 10_000,
      cacheReadTokens: 100_000,
      outputTokens: 2_000,
      thinkingTokens: 3_000,
      agenticTurns: 4,
    };

    const expectedTurn = 0.2025;
    const expectedTotal = expectedTurn * 4;

    const receipt = calculateCostReceipt(usage, claudeSonnet);
    expect(receipt.uncachedInputUSD).toBeCloseTo(0.06, 8);
    expect(receipt.cacheWriteUSD).toBeCloseTo(0.0375, 8);
    expect(receipt.cacheReadUSD).toBeCloseTo(0.03, 8);
    expect(receipt.outputAndThinkingUSD).toBeCloseTo(0.075, 8);
    expect(receipt.turnCostUSD).toBeCloseTo(expectedTurn, 8);
    expect(receipt.totalPromptCostUSD).toBeCloseTo(expectedTotal, 8);
    expect(calculateTurnCostUSD(usage, claudeSonnet)).toBeCloseTo(expectedTurn, 8);
    expect(calculateTotalPromptCostUSD(usage, claudeSonnet)).toBeCloseTo(
      expectedTotal,
      8,
    );
  });

  it('converts USD to VND and formats both currencies accurately', () => {
    expect(usdToVnd(2, DEFAULT_VND_RATE)).toBe(52_100);
    expect(formatMoney(1.5, 'USD', DEFAULT_VND_RATE)).toBe('$1.50');
    expect(formatMoney(0.0042, 'USD', DEFAULT_VND_RATE)).toBe('$0.0042');
    expect(formatMoney(0.01, 'USD', DEFAULT_VND_RATE)).toBe('$0.01');
    expect(formatMoney(0.05, 'USD', DEFAULT_VND_RATE)).toBe('$0.05');
    expect(formatMoney(0.1, 'USD', DEFAULT_VND_RATE)).toBe('$0.10');
    expect(formatMoney(0.0105, 'USD', DEFAULT_VND_RATE)).toBe('$0.0105');
    expect(formatMoney(0.0112, 'USD', DEFAULT_VND_RATE)).toBe('$0.0112');
    expect(formatMoney(0.0125, 'USD', DEFAULT_VND_RATE)).toBe('$0.0125');
    expect(formatMoney(0.0165, 'USD', DEFAULT_VND_RATE)).toBe('$0.0165');
    expect(formatMoney(0.0196, 'USD', DEFAULT_VND_RATE)).toBe('$0.0196');
    expect(formatMoney(1, 'VND', 25_450)).toBe('25.450₫');
    expect(formatMoney(0.0196, 'VND', 25_450)).toBe('499₫');
    expect(formatMoney(0.0165, 'VND', 25_450)).toBe('420₫');
    expect(formatMoney(0, 'USD', DEFAULT_VND_RATE)).toBe('$0.00');
    expect(formatMoney(0, 'VND', DEFAULT_VND_RATE)).toBe('0₫');
  });

  it('applies context-tiered rates when total input context exceeds thresholdTokens', () => {
    const gptAstra = SNAPSHOT_MODELS.find((m) => m.id === 'gpt-6.2-astra')!;
    expect(gptAstra.contextTier?.thresholdTokens).toBe(272_000);

    // At or below 272k total input -> base tier ($8 in, $0.40 cache read, $40 out)
    const below = calculateCostReceipt(
      {
        uncachedInputTokens: 72_000,
        cacheWriteTokens: 0,
        cacheReadTokens: 200_000,
        outputTokens: 10_000,
        thinkingTokens: 0,
        agenticTurns: 1,
      },
      gptAstra,
    );
    expect(below.uncachedInputUSD).toBeCloseTo(0.576, 8);
    expect(below.cacheReadUSD).toBeCloseTo(0.08, 8);
    expect(below.outputAndThinkingUSD).toBeCloseTo(0.4, 8);

    // Above 272k total input -> high tier ($16 in, $0.80 cache read, $60 out)
    const above = calculateCostReceipt(
      {
        uncachedInputTokens: 100_000,
        cacheWriteTokens: 0,
        cacheReadTokens: 200_000,
        outputTokens: 10_000,
        thinkingTokens: 0,
        agenticTurns: 1,
      },
      gptAstra,
    );
    expect(above.uncachedInputUSD).toBeCloseTo(1.6, 8);
    expect(above.cacheReadUSD).toBeCloseTo(0.16, 8);
    expect(above.outputAndThinkingUSD).toBeCloseTo(0.6, 8);

    // Claude Haiku 5.5 (>100k threshold: $0.50 in, $0.625 cache write, $0.05 cache read, $2.50 out)
    const haiku = SNAPSHOT_MODELS.find((m) => m.id === 'claude-haiku-5.5')!;
    expect(haiku.contextTier?.thresholdTokens).toBe(100_000);
    const haikuHigh = calculateCostReceipt(
      {
        uncachedInputTokens: 100_000,
        cacheWriteTokens: 10_000,
        cacheReadTokens: 50_000,
        outputTokens: 10_000,
        thinkingTokens: 0,
        agenticTurns: 1,
      },
      haiku,
    );
    expect(haikuHigh.uncachedInputUSD).toBeCloseTo(0.05, 8);
    expect(haikuHigh.cacheWriteUSD).toBeCloseTo(0.00625, 8);
    expect(haikuHigh.cacheReadUSD).toBeCloseTo(0.0025, 8);
    expect(haikuHigh.outputAndThinkingUSD).toBeCloseTo(0.025, 8);
  });
});

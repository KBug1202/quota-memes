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
    expect(usdToVnd(2, DEFAULT_VND_RATE)).toBe(50_900);
    expect(formatMoney(1.5, 'USD', DEFAULT_VND_RATE)).toBe('$1.50');
    expect(formatMoney(0.0042, 'USD', DEFAULT_VND_RATE)).toBe('$0.0042');
    expect(formatMoney(1, 'VND', 25_450)).toBe('25.450₫');
    expect(formatMoney(0, 'USD', DEFAULT_VND_RATE)).toBe('$0.00');
    expect(formatMoney(0, 'VND', DEFAULT_VND_RATE)).toBe('0₫');
  });
});

import {
  DEFAULT_VND_RATE,
  type CostReceipt,
  type CurrencyCode,
  type ModelPricing,
  type TokenUsageInput,
} from '../types/models';

const TOKENS_PER_MILLION = 1_000_000;

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function calculateCostReceipt(
  usage: TokenUsageInput,
  pricing: ModelPricing,
): CostReceipt {
  const uncachedTokens = nonNegativeFinite(usage.uncachedInputTokens);
  const cacheWriteTokens = nonNegativeFinite(usage.cacheWriteTokens);
  const cacheReadTokens = nonNegativeFinite(usage.cacheReadTokens);
  const outputAndThinkingTokens =
    nonNegativeFinite(usage.outputTokens) + nonNegativeFinite(usage.thinkingTokens);
  const agenticTurns = nonNegativeFinite(usage.agenticTurns);

  const promptContextTokens = uncachedTokens + cacheWriteTokens + cacheReadTokens;
  const useTier =
    pricing.contextTier &&
    pricing.contextTier.thresholdTokens > 0 &&
    promptContextTokens > pricing.contextTier.thresholdTokens;

  const priceIn = nonNegativeFinite(useTier ? pricing.contextTier!.priceIn : pricing.priceIn);
  const priceCacheWrite = nonNegativeFinite(
    useTier ? pricing.contextTier!.priceCacheWrite : pricing.priceCacheWrite,
  );
  const priceCacheRead = nonNegativeFinite(
    useTier ? pricing.contextTier!.priceCacheRead : pricing.priceCacheRead,
  );
  const priceOut = nonNegativeFinite(useTier ? pricing.contextTier!.priceOut : pricing.priceOut);

  const uncachedInputUSD = (uncachedTokens * priceIn) / TOKENS_PER_MILLION;
  const cacheWriteUSD = (cacheWriteTokens * priceCacheWrite) / TOKENS_PER_MILLION;
  const cacheReadUSD = (cacheReadTokens * priceCacheRead) / TOKENS_PER_MILLION;
  const outputAndThinkingUSD = (outputAndThinkingTokens * priceOut) / TOKENS_PER_MILLION;

  const turnCostUSD =
    uncachedInputUSD + cacheWriteUSD + cacheReadUSD + outputAndThinkingUSD;
  const totalPromptCostUSD = turnCostUSD * agenticTurns;

  return {
    uncachedInputUSD,
    cacheWriteUSD,
    cacheReadUSD,
    outputAndThinkingUSD,
    turnCostUSD,
    agenticTurns,
    totalPromptCostUSD,
  };
}

export function calculateTurnCostUSD(
  usage: TokenUsageInput,
  pricing: ModelPricing,
): number {
  return calculateCostReceipt(usage, pricing).turnCostUSD;
}

export function calculateTotalPromptCostUSD(
  usage: TokenUsageInput,
  pricing: ModelPricing,
): number {
  return calculateCostReceipt(usage, pricing).totalPromptCostUSD;
}

export function usdToVnd(usd: number, vndRate: number = DEFAULT_VND_RATE): number {
  const safeUsd = nonNegativeFinite(usd);
  const safeRate =
    Number.isFinite(vndRate) && vndRate > 0 ? vndRate : DEFAULT_VND_RATE;
  return safeUsd * safeRate;
}

export function formatUsd(usd: number): string {
  const safeUsd = nonNegativeFinite(usd);
  if (safeUsd === 0) return '$0.00';
  if (safeUsd >= 0.1) {
    return `$${safeUsd.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (safeUsd >= 0.01) {
    const roundedCents = Math.round(safeUsd * 100) / 100;
    if (Math.abs(safeUsd - roundedCents) < 5e-5) {
      return `$${roundedCents.toFixed(2)}`;
    }
    return `$${safeUsd.toFixed(4)}`;
  }
  if (safeUsd >= 0.0001) {
    return `$${safeUsd.toFixed(4)}`;
  }
  return `$${safeUsd.toFixed(6)}`;
}

export function formatVnd(vnd: number): string {
  const safeVnd = nonNegativeFinite(vnd);
  if (safeVnd === 0) return '0₫';
  if (safeVnd < 1) return '<1₫';
  return `${Math.round(safeVnd).toLocaleString('vi-VN')}₫`;
}

export function formatMoney(
  usd: number,
  currency: CurrencyCode,
  vndRate: number = DEFAULT_VND_RATE,
): string {
  if (currency === 'VND') {
    return formatVnd(usdToVnd(usd, vndRate));
  }
  return formatUsd(usd);
}

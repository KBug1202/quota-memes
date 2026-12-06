import { MIN_ITEM_PRICE_USD, type AccumulationResult } from '../types/models';

const MIN_ENGINE_ITEM_PRICE_USD = 0.001;

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function accumulateCost(
  accumulatedUSD: number,
  totalPromptCostUSD: number,
  itemPriceUSD: number,
): AccumulationResult {
  const safeAcc = nonNegativeFinite(accumulatedUSD);
  const safePrompt = nonNegativeFinite(totalPromptCostUSD);
  const safePrice =
    Number.isFinite(itemPriceUSD) && itemPriceUSD >= MIN_ENGINE_ITEM_PRICE_USD
      ? itemPriceUSD
      : MIN_ITEM_PRICE_USD;

  const total = Number((safeAcc + safePrompt).toFixed(10));
  const eps = safePrice * 1e-9;

  let spawnCount = Math.floor((total + eps) / safePrice);
  let nextRemainder = Number(
    Math.max(0, total - spawnCount * safePrice).toFixed(6),
  );

  if (nextRemainder >= safePrice) {
    spawnCount += 1;
    nextRemainder = 0;
  }

  const fillRatio = Math.min(0.999999, Math.max(0, nextRemainder / safePrice));

  return {
    total,
    spawnCount,
    nextRemainder,
    fillRatio,
  };
}

export interface LiveItemMetrics {
  count: number;
  remainderUSD: number;
  fillRatio: number;
}

/**
 * Lossless live conversion from cumulative totalSpentUSD to any target item price.
 * Switching items never loses spend: switching back to a previous item restores its exact +N count & fill %.
 */
export function computeLiveItemMetrics(
  totalSpentUSD: number,
  itemPriceUSD: number,
): LiveItemMetrics {
  const safeSpent = nonNegativeFinite(totalSpentUSD);
  const safePrice =
    Number.isFinite(itemPriceUSD) && itemPriceUSD >= MIN_ENGINE_ITEM_PRICE_USD
      ? itemPriceUSD
      : MIN_ITEM_PRICE_USD;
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

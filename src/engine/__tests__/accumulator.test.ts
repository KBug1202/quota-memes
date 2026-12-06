import { describe, expect, it } from 'vitest';
import { accumulateCost, computeLiveItemMetrics } from '../accumulator';

describe('accumulator (AC 3)', () => {
  it('accumulates repeated small runs cleanly across float-precision boundaries', () => {
    // 10 runs of $0.01 against a $0.10 item must spawn exactly 1 item with 0 remainder
    let acc = 0;
    let totalSpawned = 0;
    for (let i = 0; i < 10; i += 1) {
      const res = accumulateCost(acc, 0.01, 0.1);
      totalSpawned += res.spawnCount;
      acc = res.nextRemainder;
    }
    expect(totalSpawned).toBe(1);
    expect(acc).toBe(0);

    // Classic IEEE-754 drift: 0.1 + 0.2 = 0.30000000000000004 against $0.30 item
    const exactBoundary = accumulateCost(0.1, 0.2, 0.3);
    expect(exactBoundary.spawnCount).toBe(1);
    expect(exactBoundary.nextRemainder).toBe(0);
    expect(exactBoundary.fillRatio).toBe(0);

    // 0.15 + 0.15 = 0.30 against $0.10 item => 3 items, 0 remainder
    const multiBoundary = accumulateCost(0.15, 0.15, 0.1);
    expect(multiBoundary.spawnCount).toBe(3);
    expect(multiBoundary.nextRemainder).toBe(0);
  });

  it('handles huge agentic dumps without losing remainder precision', () => {
    // $247.50 against $1.50 coffee => 165 coffees, 0 remainder
    const huge = accumulateCost(0, 247.5, 1.5);
    expect(huge.spawnCount).toBe(165);
    expect(huge.nextRemainder).toBe(0);

    // $12.345 + $3.00 against $4.99 => 3 items ($14.97), remainder $0.375
    const partial = accumulateCost(3.0, 12.345, 4.99);
    expect(partial.spawnCount).toBe(3);
    expect(partial.nextRemainder).toBeCloseTo(0.375, 6);
    expect(partial.fillRatio).toBeCloseTo(0.375 / 4.99, 6);
  });

  it('handles .toFixed(6) rollover when remainder rounds up to itemPriceUSD', () => {
    const res = accumulateCost(0, 0.9999999, 1.0);
    expect(res.spawnCount).toBe(1);
    expect(res.nextRemainder).toBe(0);
    expect(res.fillRatio).toBe(0);
  });

  it('guards non-finite/negative inputs and tiny item prices', () => {
    const neg = accumulateCost(-5, -2, 1.5);
    expect(neg).toEqual({
      total: 0,
      spawnCount: 0,
      nextRemainder: 0,
      fillRatio: 0,
    });

    const invalidPrice = accumulateCost(0, 0.05, 0);
    expect(invalidPrice.spawnCount).toBe(5); // clamped to MIN_ITEM_PRICE_USD (0.01)
  });

  it('converts totalSpentUSD losslessly across arbitrary item switches without losing +N counts', () => {
    const spent = 17.3;
    const onRR = computeLiveItemMetrics(spent, 1.0);
    expect(onRR.count).toBe(17);
    expect(onRR.remainderUSD).toBeCloseTo(0.3, 6);

    const onHaoHao = computeLiveItemMetrics(spent, 0.2);
    expect(onHaoHao.count).toBe(86);
    expect(onHaoHao.fillRatio).toBeCloseTo(0.5, 4);

    const onRtx5090 = computeLiveItemMetrics(spent, 1999);
    expect(onRtx5090.count).toBe(0);
    expect(onRtx5090.fillRatio).toBeCloseTo(17.3 / 1999, 5);

    // Switching back to original $1 item preserves exact +17 count and 30% fill
    const backToRR = computeLiveItemMetrics(spent, 1.0);
    expect(backToRR.count).toBe(17);
    expect(backToRR.fillRatio).toBeCloseTo(0.3, 5);
  });
});

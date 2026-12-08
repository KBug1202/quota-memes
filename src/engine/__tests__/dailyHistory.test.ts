import { describe, expect, it } from 'vitest';
import {
  aggregateDailyPeriod,
  aggregateYearByMonth,
  normalizeDailyHistory,
} from '../dailyHistory';

describe('dailyHistory', () => {
  it('maps Rust TrackedAppId slugs to friendly CLI labels and preserves 4-tier split costs', () => {
    const normalized = normalizeDailyHistory({
      version: 1,
      days: {
        '2026-12-07': {
          date: '2026-12-07',
          totalSpentUSD: 2.5,
          inputCostUSD: 0.7,
          cacheWriteCostUSD: 0.3,
          cacheReadCostUSD: 0.5,
          outputCostUSD: 1.0,
          totalTokens: 1_000_000,
          inputTokens: 200_000,
          cacheWriteTokens: 100_000,
          cacheReadTokens: 600_000,
          outputTokens: 100_000,
          thinkingTokens: 0,
          turnCount: 4,
          byApp: {
            'antigravity-desktop': {
              totalSpentUSD: 0.5,
              totalTokens: 100_000,
              turnCount: 1,
            },
            'claude-code-cli': {
              totalSpentUSD: 0.5,
              totalTokens: 200_000,
              turnCount: 1,
            },
            'codex-cli': {
              totalSpentUSD: 0.5,
              totalTokens: 200_000,
              turnCount: 1,
            },
            'vscode-ext': {
              totalSpentUSD: 0.5,
              totalTokens: 250_000,
              turnCount: 1,
            },
            'cursor-ext': {
              totalSpentUSD: 0.5,
              totalTokens: 250_000,
              turnCount: 1,
            },
          },
          byModel: {},
          updatedAt: '2026-12-07T08:00:00Z',
        },
      },
    });

    const day = normalized.days['2026-12-07'];
    expect(day).toBeDefined();
    expect(day.inputCostUSD).toBeCloseTo(0.7, 6);
    expect(day.cacheWriteCostUSD).toBeCloseTo(0.3, 6);
    expect(day.cacheReadCostUSD).toBeCloseTo(0.5, 6);
    expect(day.outputCostUSD).toBeCloseTo(1.0, 6);
    expect(day.byCli['antigravity-desktop']?.label).toBe('Antigravity Desktop');
    expect(day.byCli['claude-code-cli']?.label).toBe('Claude Code');
    expect(day.byCli['codex-cli']?.label).toBe('OpenAI Codex');
    expect(day.byCli['vscode-ext']?.label).toBe('VS Code (Cline/Roo)');
    expect(day.byCli['cursor-ext']?.label).toBe('Cursor (Cline/Roo)');
  });

  it('aggregates tokens, split costs, CLI & model breakdowns by month and by year', () => {
    const normalized = normalizeDailyHistory({
      version: 1,
      days: {
        '2026-11-15': {
          date: '2026-11-15',
          totalSpentUSD: 1.5,
          inputCostUSD: 0.5,
          cacheWriteCostUSD: 0.2,
          cacheReadCostUSD: 0.3,
          outputCostUSD: 0.5,
          totalTokens: 300_000,
          inputTokens: 100_000,
          cacheWriteTokens: 50_000,
          cacheReadTokens: 100_000,
          outputTokens: 50_000,
          thinkingTokens: 0,
          turnCount: 3,
          byApp: {
            'antigravity-cli': { totalSpentUSD: 1.5, totalTokens: 300_000, turnCount: 3 },
          },
          byModel: {
            'gemini-4-neon': { totalSpentUSD: 1.5, totalTokens: 300_000, turnCount: 3 },
          },
        },
        '2026-12-01': {
          date: '2026-12-01',
          totalSpentUSD: 2.0,
          inputCostUSD: 0.8,
          cacheWriteCostUSD: 0.1,
          cacheReadCostUSD: 0.4,
          outputCostUSD: 0.7,
          totalTokens: 500_000,
          inputTokens: 150_000,
          cacheWriteTokens: 20_000,
          cacheReadTokens: 280_000,
          outputTokens: 50_000,
          thinkingTokens: 0,
          turnCount: 5,
          byApp: {
            'antigravity-cli': { totalSpentUSD: 2.0, totalTokens: 500_000, turnCount: 5 },
          },
          byModel: {
            'gemini-4-neon': { totalSpentUSD: 2.0, totalTokens: 500_000, turnCount: 5 },
          },
        },
        '2026-12-08': {
          date: '2026-12-08',
          totalSpentUSD: 3.0,
          inputCostUSD: 1.2,
          cacheWriteCostUSD: 0.3,
          cacheReadCostUSD: 0.5,
          outputCostUSD: 1.0,
          totalTokens: 700_000,
          inputTokens: 200_000,
          cacheWriteTokens: 40_000,
          cacheReadTokens: 360_000,
          outputTokens: 100_000,
          thinkingTokens: 0,
          turnCount: 7,
          byApp: {
            'antigravity-cli': { totalSpentUSD: 1.0, totalTokens: 200_000, turnCount: 2 },
            'claude-code-cli': { totalSpentUSD: 2.0, totalTokens: 500_000, turnCount: 5 },
          },
          byModel: {
            'claude-opus-4-6': { totalSpentUSD: 3.0, totalTokens: 700_000, turnCount: 7 },
          },
        },
      },
    });

    const decAgg = aggregateDailyPeriod(normalized.days, '2026-12');
    expect(decAgg.totalCostUSD).toBeCloseTo(5.0, 6);
    expect(decAgg.inputCostUSD).toBeCloseTo(2.0, 6);
    expect(decAgg.cacheWriteCostUSD).toBeCloseTo(0.4, 6);
    expect(decAgg.cacheReadCostUSD).toBeCloseTo(0.9, 6);
    expect(decAgg.outputCostUSD).toBeCloseTo(1.7, 6);
    expect(decAgg.totalTokens).toBe(1_200_000);
    expect(decAgg.turns).toBe(12);
    expect(decAgg.byCli['antigravity-cli']?.costUSD).toBeCloseTo(3.0, 6);
    expect(decAgg.byCli['claude-code-cli']?.costUSD).toBeCloseTo(2.0, 6);

    const yearAgg = aggregateDailyPeriod(normalized.days, '2026');
    expect(yearAgg.totalCostUSD).toBeCloseTo(6.5, 6);
    expect(yearAgg.totalTokens).toBe(1_500_000);
    expect(yearAgg.turns).toBe(15);

    const months = aggregateYearByMonth(normalized.days, 2026);
    expect(months).toHaveLength(12);
    expect(months[10].monthKey).toBe('2026-11');
    expect(months[10].activeDays).toBe(1);
    expect(months[10].record.totalCostUSD).toBeCloseTo(1.5, 6);
    expect(months[11].monthKey).toBe('2026-12');
    expect(months[11].activeDays).toBe(2);
    expect(months[11].record.totalCostUSD).toBeCloseTo(5.0, 6);
  });
});

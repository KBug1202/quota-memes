import { describe, expect, it } from 'vitest';
import { normalizeDailyHistory } from '../dailyHistory';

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
});

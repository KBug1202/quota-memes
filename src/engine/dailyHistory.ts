import type {
  DailyBreakdownEntry,
  DailyHistoryFile,
  DailyUsageRecord,
} from './cliAdapters/types';

const CLI_DISPLAY_LABELS: Record<string, string> = {
  'antigravity-cli': 'Antigravity CLI',
  'antigravity-desktop': 'Antigravity Desktop',
  'claude-code-cli': 'Claude Code',
  'claude-code': 'Claude Code',
  'codex-cli': 'OpenAI Codex',
  codex: 'OpenAI Codex',
  'gemini-cli': 'Gemini CLI',
  'vscode-ext': 'VS Code (Cline/Roo)',
  'cursor-ext': 'Cursor (Cline/Roo)',
  cline: 'Cline',
  'roo-code': 'Roo Code',
};

function toNonNegFinite(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function friendlyCliLabel(key: string): string {
  const lower = key.trim().toLowerCase();
  return CLI_DISPLAY_LABELS[lower] ?? key;
}

function normalizeBreakdownMap(
  rawMap: unknown,
  isCli: boolean,
): Record<string, DailyBreakdownEntry> {
  if (!isRecord(rawMap)) return {};
  const result: Record<string, DailyBreakdownEntry> = {};

  for (const [key, rawEntry] of Object.entries(rawMap)) {
    if (!isRecord(rawEntry)) continue;
    const rawLabel =
      typeof rawEntry.label === 'string' && rawEntry.label.trim().length > 0
        ? rawEntry.label.trim()
        : isCli
          ? friendlyCliLabel(key)
          : key;

    result[key] = {
      label: rawLabel,
      costUSD: toNonNegFinite(rawEntry.costUSD ?? rawEntry.totalSpentUSD),
      inputCostUSD: toNonNegFinite(rawEntry.inputCostUSD),
      cacheWriteCostUSD: toNonNegFinite(rawEntry.cacheWriteCostUSD),
      cacheReadCostUSD: toNonNegFinite(rawEntry.cacheReadCostUSD),
      outputCostUSD: toNonNegFinite(rawEntry.outputCostUSD),
      totalTokens: toNonNegFinite(rawEntry.totalTokens),
      inputTokens: toNonNegFinite(rawEntry.inputTokens),
      cacheWriteTokens: toNonNegFinite(rawEntry.cacheWriteTokens),
      cacheReadTokens: toNonNegFinite(rawEntry.cacheReadTokens),
      outputTokens: toNonNegFinite(rawEntry.outputTokens),
      thinkingTokens: toNonNegFinite(rawEntry.thinkingTokens),
      turns: toNonNegFinite(rawEntry.turns ?? rawEntry.turnCount),
    };
  }

  return result;
}

export function getTodayLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDailyHistory(raw: unknown): DailyHistoryFile {
  if (!isRecord(raw)) {
    return { version: 1, days: {} };
  }

  const version =
    typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 1;
  const updatedAt =
    typeof raw.updatedAt === 'string'
      ? raw.updatedAt
      : typeof raw.lastActiveDate === 'string'
        ? raw.lastActiveDate
        : undefined;

  const days: Record<string, DailyUsageRecord> = {};
  if (isRecord(raw.days)) {
    for (const [dateKey, rawRec] of Object.entries(raw.days)) {
      if (!isRecord(rawRec)) continue;
      const date =
        typeof rawRec.date === 'string' && rawRec.date.trim().length > 0
          ? rawRec.date.trim()
          : dateKey;

      days[dateKey] = {
        date,
        totalCostUSD: toNonNegFinite(rawRec.totalCostUSD ?? rawRec.totalSpentUSD),
        inputCostUSD: toNonNegFinite(rawRec.inputCostUSD),
        cacheWriteCostUSD: toNonNegFinite(rawRec.cacheWriteCostUSD),
        cacheReadCostUSD: toNonNegFinite(rawRec.cacheReadCostUSD),
        outputCostUSD: toNonNegFinite(rawRec.outputCostUSD),
        totalTokens: toNonNegFinite(rawRec.totalTokens),
        inputTokens: toNonNegFinite(rawRec.inputTokens),
        cacheWriteTokens: toNonNegFinite(rawRec.cacheWriteTokens),
        cacheReadTokens: toNonNegFinite(rawRec.cacheReadTokens),
        outputTokens: toNonNegFinite(rawRec.outputTokens),
        thinkingTokens: toNonNegFinite(rawRec.thinkingTokens),
        turns: toNonNegFinite(rawRec.turns ?? rawRec.turnCount),
        byCli: normalizeBreakdownMap(rawRec.byCli ?? rawRec.byApp, true),
        byModel: normalizeBreakdownMap(rawRec.byModel, false),
        updatedAt: typeof rawRec.updatedAt === 'string' ? rawRec.updatedAt : undefined,
      };
    }
  }

  return {
    version,
    days,
    updatedAt,
  };
}

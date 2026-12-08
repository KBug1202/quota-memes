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

function round10(val: number): number {
  const r = Math.round(val * 1e10) / 1e10;
  return r === 0 ? 0 : r;
}

export function getTodayLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getCurrentYearKey(now: Date = new Date()): string {
  return String(now.getFullYear());
}

function mergeBreakdownMap(
  target: Record<string, DailyBreakdownEntry>,
  source: Record<string, DailyBreakdownEntry>,
): void {
  for (const [key, entry] of Object.entries(source)) {
    const existing = target[key];
    if (!existing) {
      target[key] = { ...entry };
    } else {
      target[key] = {
        label: existing.label || entry.label,
        costUSD: round10(existing.costUSD + entry.costUSD),
        inputCostUSD: round10((existing.inputCostUSD ?? 0) + (entry.inputCostUSD ?? 0)),
        cacheWriteCostUSD: round10(
          (existing.cacheWriteCostUSD ?? 0) + (entry.cacheWriteCostUSD ?? 0),
        ),
        cacheReadCostUSD: round10(
          (existing.cacheReadCostUSD ?? 0) + (entry.cacheReadCostUSD ?? 0),
        ),
        outputCostUSD: round10((existing.outputCostUSD ?? 0) + (entry.outputCostUSD ?? 0)),
        totalTokens: existing.totalTokens + entry.totalTokens,
        inputTokens: existing.inputTokens + entry.inputTokens,
        cacheWriteTokens: (existing.cacheWriteTokens ?? 0) + (entry.cacheWriteTokens ?? 0),
        cacheReadTokens: existing.cacheReadTokens + entry.cacheReadTokens,
        outputTokens: existing.outputTokens + entry.outputTokens,
        thinkingTokens: (existing.thinkingTokens ?? 0) + (entry.thinkingTokens ?? 0),
        turns: existing.turns + entry.turns,
      };
    }
  }
}

export function aggregateDailyPeriod(
  days: Record<string, DailyUsageRecord>,
  prefix: string,
): DailyUsageRecord {
  const agg: DailyUsageRecord = {
    date: prefix,
    totalCostUSD: 0,
    inputCostUSD: 0,
    cacheWriteCostUSD: 0,
    cacheReadCostUSD: 0,
    outputCostUSD: 0,
    totalTokens: 0,
    inputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    turns: 0,
    byCli: {},
    byModel: {},
  };

  for (const [dateKey, rec] of Object.entries(days)) {
    const effectiveDate = rec.date || dateKey;
    if (prefix && !effectiveDate.startsWith(prefix)) continue;
    agg.totalCostUSD = round10(agg.totalCostUSD + rec.totalCostUSD);
    agg.inputCostUSD = round10((agg.inputCostUSD ?? 0) + (rec.inputCostUSD ?? 0));
    agg.cacheWriteCostUSD = round10(
      (agg.cacheWriteCostUSD ?? 0) + (rec.cacheWriteCostUSD ?? 0),
    );
    agg.cacheReadCostUSD = round10((agg.cacheReadCostUSD ?? 0) + (rec.cacheReadCostUSD ?? 0));
    agg.outputCostUSD = round10((agg.outputCostUSD ?? 0) + (rec.outputCostUSD ?? 0));
    agg.totalTokens += rec.totalTokens;
    agg.inputTokens += rec.inputTokens;
    agg.cacheWriteTokens += rec.cacheWriteTokens;
    agg.cacheReadTokens += rec.cacheReadTokens;
    agg.outputTokens += rec.outputTokens;
    agg.thinkingTokens += rec.thinkingTokens;
    agg.turns += rec.turns;
    mergeBreakdownMap(agg.byCli, rec.byCli);
    mergeBreakdownMap(agg.byModel, rec.byModel);
  }

  return agg;
}

export interface MonthlyAggregateEntry {
  monthKey: string; // YYYY-MM
  monthIndex: number; // 0..11
  record: DailyUsageRecord;
  activeDays: number;
}

export function aggregateYearByMonth(
  days: Record<string, DailyUsageRecord>,
  year: number,
): MonthlyAggregateEntry[] {
  const rows: MonthlyAggregateEntry[] = [];
  for (let m = 0; m < 12; m += 1) {
    const monthKey = `${year}-${String(m + 1).padStart(2, '0')}`;
    const record = aggregateDailyPeriod(days, monthKey);
    let activeDays = 0;
    for (const [dateKey, rec] of Object.entries(days)) {
      const effectiveDate = rec.date || dateKey;
      if (effectiveDate.startsWith(monthKey) && (rec.totalTokens > 0 || rec.totalCostUSD > 0)) {
        activeDays += 1;
      }
    }
    rows.push({
      monthKey,
      monthIndex: m,
      record,
      activeDays,
    });
  }
  return rows;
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

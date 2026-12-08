import { memo, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  Coins,
  Cpu,
  Flame,
  Layers,
  RefreshCw,
  Sparkles,
  Terminal,
  Trophy,
} from 'lucide-react';
import type {
  DailyBreakdownEntry,
  DailyHistoryFile,
  DailyUsageRecord,
  PluginConfig,
  QuotaScope,
  RainScope,
  SummaryPeriod,
} from '../../engine/cliAdapters/types';
import { computeLiveItemMetrics } from '../../engine/accumulator';
import { resolveCliModelPricing } from '../../engine/cliModelMapper';
import { aggregateDailyPeriod, aggregateYearByMonth } from '../../engine/dailyHistory';
import { calculateCostReceipt, formatMoney } from '../../engine/pricingMath';
import { getLocalizedItemName, type StudioStrings } from '../../i18n/translations';
import type { CatalogItem, LanguageCode } from '../../types/models';
import { getItemImagePath } from '../items/ItemSvgArt';
import { Badge, Button, Panel, ToggleSwitch } from '../ui';

type HeatmapPeriod = SummaryPeriod;
type HeatmapMetric = 'tokens' | 'cost';

export interface DailyHeatmapPanelProps {
  history: DailyHistoryFile;
  config: PluginConfig;
  activeItem: CatalogItem;
  lang: LanguageCode;
  t: StudioStrings;
  onUpdateConfig: (patch: Partial<PluginConfig>) => void;
  onRefreshDaily?: () => Promise<void> | void;
  isRefreshingDaily?: boolean;
  onRecalculateDaily?: () => Promise<void> | void;
  isRecalculatingDaily?: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map((v) => Number.parseInt(v, 10));
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function addDays(d: Date, delta: number): Date {
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
  return next;
}

function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function computeIntensityLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || maxValue <= 0) return 0;
  const ratio = value / maxValue;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.45) return 3;
  if (ratio >= 0.18) return 2;
  return 1;
}

function getHeatColorVar(level: 0 | 1 | 2 | 3 | 4, metric: HeatmapMetric): string {
  if (level === 0) return 'var(--heat-0)';
  if (metric === 'cost') {
    return `var(--heat-cost-${level})`;
  }
  return `var(--heat-${level})`;
}

function computeStreaks(days: Record<string, DailyUsageRecord>, todayKey: string): {
  currentStreak: number;
  longestStreak: number;
} {
  const activeDates = Object.values(days)
    .filter((rec) => rec.totalTokens > 0 || rec.totalCostUSD > 0)
    .map((rec) => rec.date)
    .sort();

  if (activeDates.length === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  let longest = 1;
  let run = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    const prev = parseDateKey(activeDates[i - 1]);
    const curr = parseDateKey(activeDates[i]);
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86_400_000);
    if (diffDays === 1) {
      run += 1;
      if (run > longest) longest = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }

  // Current streak: count backwards from today (or yesterday if today has no usage yet)
  const activeSet = new Set(activeDates);
  const todayDate = parseDateKey(todayKey);
  let cursor = activeSet.has(todayKey) ? todayDate : addDays(todayDate, -1);
  let current = 0;
  while (activeSet.has(toLocalDateKey(cursor))) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  return { currentStreak: current, longestStreak: longest };
}

export const DailyHeatmapPanel = memo(function DailyHeatmapPanel({
  history,
  config,
  activeItem,
  lang,
  t,
  onUpdateConfig,
  onRefreshDaily,
  isRefreshingDaily = false,
  onRecalculateDaily,
  isRecalculatingDaily = false,
}: DailyHeatmapPanelProps) {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [period, setPeriod] = useState<HeatmapPeriod>(config.summaryPeriod ?? 'month');
  const [metric, setMetric] = useState<HeatmapMetric>('cost');
  const [anchorDate, setAnchorDate] = useState<string>(todayKey);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  useEffect(() => {
    if (config.summaryPeriod && config.summaryPeriod !== period) {
      setPeriod(config.summaryPeriod);
    }
  }, [config.summaryPeriod]);

  const handleSelectPeriod = (next: HeatmapPeriod) => {
    setPeriod(next);
    setHoveredDate(null);
    if (next === 'day') {
      const target = inspectedDay ?? selectedDate ?? todayKey;
      setSelectedDate(target);
      setAnchorDate(target);
    } else {
      setInspectedDay(null);
    }
    if (config.summaryPeriod !== next) {
      onUpdateConfig({ summaryPeriod: next });
    }
  };

  const daysMap = history?.days ?? {};
  const anchorObj = useMemo(() => parseDateKey(anchorDate), [anchorDate]);
  const anchorYear = anchorObj.getFullYear();
  const anchorMonth = anchorObj.getMonth();
  const yearPrefix = `${anchorYear}`;
  const monthPrefix = `${anchorYear}-${pad2(anchorMonth + 1)}`;

  const periodAggRecord = useMemo<DailyUsageRecord | undefined>(() => {
    if (period === 'day') return daysMap[selectedDate];
    if (period === 'month') return aggregateDailyPeriod(daysMap, monthPrefix);
    return aggregateDailyPeriod(daysMap, yearPrefix);
  }, [daysMap, monthPrefix, period, selectedDate, yearPrefix]);

  const activeDrillDay = period === 'day' ? selectedDate : (hoveredDate ?? inspectedDay);
  const focusedDate =
    activeDrillDay ?? (period === 'month' ? monthPrefix : yearPrefix);
  const focusedRecord: DailyUsageRecord | undefined = activeDrillDay
    ? daysMap[activeDrillDay]
    : periodAggRecord;

  const yearMonthlyRows = useMemo(
    () => aggregateYearByMonth(daysMap, anchorYear),
    [anchorYear, daysMap],
  );
  const maxMonthVal = useMemo(() => {
    let max = 0;
    for (const row of yearMonthlyRows) {
      const v = metric === 'tokens' ? row.record.totalTokens : row.record.totalCostUSD;
      if (v > max) max = v;
    }
    return max;
  }, [metric, yearMonthlyRows]);

  const activeItemLabel = getLocalizedItemName(activeItem, lang);
  const activeImgSrc =
    activeItem.stampDataUrl ||
    activeItem.imagePath ||
    getItemImagePath(activeItem.svgId);

  // Build 53-week GitHub-style calendar grid for the anchor year

  const yearGrid = useMemo(() => {
    const jan1 = new Date(anchorYear, 0, 1);
    const dec31 = new Date(anchorYear, 11, 31);
    const startSunday = addDays(jan1, -jan1.getDay());
    const weeks: Array<Array<{ dateKey: string; inYear: boolean; date: Date }>> = [];
    const monthLabels: Array<{ weekIndex: number; label: string }> = [];

    let cursor = startSunday;
    let lastLabeledMonth = -1;
    for (let w = 0; w < 53; w += 1) {
      const col: Array<{ dateKey: string; inYear: boolean; date: Date }> = [];
      for (let dow = 0; dow < 7; dow += 1) {
        const d = cursor;
        const inYear = d.getFullYear() === anchorYear;
        if (inYear && d.getMonth() !== lastLabeledMonth && d.getDate() <= 7) {
          monthLabels.push({
            weekIndex: w,
            label: t.dailyMonthsShort[d.getMonth()] ?? pad2(d.getMonth() + 1),
          });
          lastLabeledMonth = d.getMonth();
        }
        col.push({ dateKey: toLocalDateKey(d), inYear, date: d });
        cursor = addDays(cursor, 1);
      }
      weeks.push(col);
      if (cursor > dec31 && weeks.length >= 52) {
        // Complete up to 53 columns max
      }
    }
    return { weeks, monthLabels };
  }, [anchorYear, t.dailyMonthsShort]);

  // Build Month calendar grid
  const monthGrid = useMemo(() => {
    const firstOfMonth = new Date(anchorYear, anchorMonth, 1);
    const lastOfMonth = new Date(anchorYear, anchorMonth + 1, 0);
    const leadingBlanks = firstOfMonth.getDay();
    const cells: Array<{ dateKey: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push({ dateKey: null, dayNum: null });
    }
    for (let d = 1; d <= lastOfMonth.getDate(); d += 1) {
      cells.push({
        dateKey: toLocalDateKey(new Date(anchorYear, anchorMonth, d)),
        dayNum: d,
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateKey: null, dayNum: null });
    }
    return cells;
  }, [anchorYear, anchorMonth]);

  // Period-filtered records for KPIs & max intensity scaling
  const periodStats = useMemo(() => {
    const allRecs = Object.values(daysMap);
    const yearPrefix = `${anchorYear}-`;
    const monthPrefix = `${anchorYear}-${pad2(anchorMonth + 1)}-`;

    const scoped = allRecs.filter((rec) => {
      if (period === 'year') return rec.date.startsWith(yearPrefix);
      if (period === 'month') return rec.date.startsWith(monthPrefix);
      return rec.date === selectedDate;
    });

    let totalTokens = 0;
    let totalCostUSD = 0;
    let activeDays = 0;
    let maxVal = 0;

    for (const rec of scoped) {
      totalTokens += rec.totalTokens;
      totalCostUSD += rec.totalCostUSD;
      if (rec.totalTokens > 0 || rec.totalCostUSD > 0) {
        activeDays += 1;
      }
      const val = metric === 'tokens' ? rec.totalTokens : rec.totalCostUSD;
      if (val > maxVal) maxVal = val;
    }

    const { currentStreak, longestStreak } = computeStreaks(daysMap, todayKey);
    return {
      totalTokens,
      totalCostUSD,
      activeDays,
      maxVal,
      currentStreak,
      longestStreak,
    };
  }, [anchorMonth, anchorYear, daysMap, metric, period, selectedDate, todayKey]);

  const handleNavigate = (dir: -1 | 1) => {
    setHoveredDate(null);
    if (period === 'year') {
      const next = new Date(anchorYear + dir, anchorMonth, 1);
      setAnchorDate(toLocalDateKey(next));
      setInspectedDay(null);
    } else if (period === 'month') {
      const next = new Date(anchorYear, anchorMonth + dir, 1);
      setAnchorDate(toLocalDateKey(next));
      setInspectedDay(null);
    } else {
      const next = addDays(parseDateKey(selectedDate), dir);
      const nextKey = toLocalDateKey(next);
      setSelectedDate(nextKey);
      setAnchorDate(nextKey);
    }
  };

  const handleJumpCurrent = () => {
    setHoveredDate(null);
    setInspectedDay(null);
    setAnchorDate(todayKey);
    setSelectedDate(todayKey);
  };

  const periodHeading = useMemo(() => {
    if (period === 'year') return String(anchorYear);
    if (period === 'month') {
      return `${t.dailyMonthsShort[anchorMonth] ?? pad2(anchorMonth + 1)} ${anchorYear}`;
    }
    return selectedDate;
  }, [anchorMonth, anchorYear, period, selectedDate, t.dailyMonthsShort]);

  const periodConversion = useMemo(() => {
    const metrics = computeLiveItemMetrics(periodStats.totalCostUSD, activeItem.priceUSD);
    const exact = activeItem.priceUSD > 0 ? periodStats.totalCostUSD / activeItem.priceUSD : 0;
    return { ...metrics, exact };
  }, [activeItem.priceUSD, periodStats.totalCostUSD]);

  const focusedConversion = useMemo(() => {
    const cost = focusedRecord?.totalCostUSD ?? 0;
    const metrics = computeLiveItemMetrics(cost, activeItem.priceUSD);
    const exact = activeItem.priceUSD > 0 ? cost / activeItem.priceUSD : 0;
    return { ...metrics, exact, cost };
  }, [activeItem.priceUSD, focusedRecord?.totalCostUSD]);

  const sortedCliEntries = useMemo<Array<[string, DailyBreakdownEntry]>>(() => {
    if (!focusedRecord?.byCli) return [];
    return Object.entries(focusedRecord.byCli).sort(
      (a, b) => b[1].costUSD - a[1].costUSD || b[1].totalTokens - a[1].totalTokens,
    );
  }, [focusedRecord]);

  const sortedModelEntries = useMemo<Array<[string, DailyBreakdownEntry]>>(() => {
    if (!focusedRecord?.byModel) return [];
    return Object.entries(focusedRecord.byModel).sort(
      (a, b) => b[1].costUSD - a[1].costUSD || b[1].totalTokens - a[1].totalTokens,
    );
  }, [focusedRecord]);

  const focusedTokenCosts = useMemo(() => {
    if (!focusedRecord) {
      return { inputUSD: 0, cacheReadUSD: 0, cacheWriteUSD: 0, outputUSD: 0 };
    }
    const storedIn = focusedRecord.inputCostUSD ?? 0;
    const storedCw = focusedRecord.cacheWriteCostUSD ?? 0;
    const storedCr = focusedRecord.cacheReadCostUSD ?? 0;
    const storedOut = focusedRecord.outputCostUSD ?? 0;
    if (storedIn > 0 || storedCw > 0 || storedCr > 0 || storedOut > 0) {
      return {
        inputUSD: storedIn,
        cacheWriteUSD: storedCw,
        cacheReadUSD: storedCr,
        outputUSD: storedOut,
      };
    }
    // Fallback for legacy daily records without per-token-type cost fields
    const primaryModelId = sortedModelEntries[0]?.[0] ?? 'gemini-4-neon';
    const resolved = resolveCliModelPricing(
      primaryModelId,
      config.pricingModels,
      config.modelOverrides,
    );
    const turns = Math.max(1, focusedRecord.turns || 1);
    const receipt = calculateCostReceipt(
      {
        uncachedInputTokens: focusedRecord.inputTokens / turns,
        cacheWriteTokens: (focusedRecord.cacheWriteTokens ?? 0) / turns,
        cacheReadTokens: (focusedRecord.cacheReadTokens ?? 0) / turns,
        outputTokens: (focusedRecord.outputTokens ?? 0) / turns,
        thinkingTokens: (focusedRecord.thinkingTokens ?? 0) / turns,
        agenticTurns: turns,
      },
      resolved.pricing,
    );
    return {
      inputUSD: receipt.uncachedInputUSD * turns,
      cacheWriteUSD: receipt.cacheWriteUSD * turns,
      cacheReadUSD: receipt.cacheReadUSD * turns,
      outputUSD: receipt.outputAndThinkingUSD * turns,
    };
  }, [config.modelOverrides, config.pricingModels, focusedRecord, sortedModelEntries]);

  const currentScope: QuotaScope = config.quotaScope ?? 'per-session';
  const currentRainScope: RainScope = config.rainScope ?? 'cli-window';
  const summaryHour = config.dailySummaryHour ?? 22;
  const summaryMinute = config.dailySummaryMinute ?? 0;
  const tokenPollInterval = config.tokenPollIntervalSeconds ?? 30;
  const dailyRefreshInterval = config.dailyRefreshIntervalMinutes ?? 60;

  return (
    <div data-testid="daily-heatmap-panel" className="space-y-3">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-muted)]">
            <Coins size={13} strokeWidth={2.2} className="text-[var(--gold-text)]" />
            <span>{t.dailyKpiTotal}</span>
          </div>
          <div className="mt-1 font-mono-num text-sm font-black text-[var(--ink-primary)]">
            {formatMoney(periodStats.totalCostUSD, config.currency, config.vndRate)}
          </div>
          <div className="mt-0.5 truncate font-mono-num text-[11px] font-bold text-[var(--jade-ink)]">
            {periodConversion.exact.toFixed(2)} {activeItemLabel} · {formatCompactTokens(periodStats.totalTokens)} tok
          </div>
        </div>

        <div className="rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-muted)]">
            <Flame size={13} strokeWidth={2.2} className="text-[var(--vermilion-ink)]" />
            <span>{t.dailyKpiCurrentStreak}</span>
          </div>
          <div className="mt-1 font-mono-num text-base font-black text-[var(--ink-primary)]">
            {periodStats.currentStreak}{' '}
            <span className="text-xs font-bold text-[var(--ink-secondary)]">
              {t.dailyDaysUnit}
            </span>
          </div>
        </div>

        <div className="rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-muted)]">
            <Trophy size={13} strokeWidth={2.2} className="text-[var(--gold-text)]" />
            <span>{t.dailyKpiLongestStreak}</span>
          </div>
          <div className="mt-1 font-mono-num text-base font-black text-[var(--ink-primary)]">
            {periodStats.longestStreak}{' '}
            <span className="text-xs font-bold text-[var(--ink-secondary)]">
              {t.dailyDaysUnit}
            </span>
          </div>
        </div>

        <div className="rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-muted)]">
            <CalendarDays size={13} strokeWidth={2.2} className="text-[var(--jade-ink)]" />
            <span>{t.dailyKpiActiveDays}</span>
          </div>
          <div className="mt-1 font-mono-num text-base font-black text-[var(--ink-primary)]">
            {periodStats.activeDays}{' '}
            <span className="text-xs font-bold text-[var(--ink-secondary)]">
              {t.dailyDaysUnit}
            </span>
          </div>
        </div>
      </div>

      {/* Main Heatmap Panel */}
      <Panel
        title={t.dailyPanelTitle}
        variant="cream"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Period Switcher: Day / Month (default) / Year */}
            <div className="flex items-center rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] p-0.5">
              {(
                [
                  { id: 'day', label: t.dailyPeriodDay },
                  { id: 'month', label: t.dailyPeriodMonth },
                  { id: 'year', label: t.dailyPeriodYear },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`daily-period-${item.id}`}
                  onClick={() => handleSelectPeriod(item.id)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold transition-colors ${
                    period === item.id
                      ? 'bg-[var(--gold-main)] text-[#241C14]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Intensity Metric Toggle */}
            <div
              data-testid="daily-metric-toggle"
              className="flex items-center rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] p-0.5"
            >
              <button
                type="button"
                data-testid="daily-metric-tokens"
                onClick={() => setMetric('tokens')}
                className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold transition-colors ${
                  metric === 'tokens'
                    ? 'bg-[var(--jade-fill)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t.dailyMetricTokens}
              </button>
              <button
                type="button"
                data-testid="daily-metric-cost"
                onClick={() => setMetric('cost')}
                className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold transition-colors ${
                  metric === 'cost'
                    ? 'bg-[var(--gold-deep)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t.dailyMetricCost}
              </button>
            </div>

            {onRefreshDaily ? (
              <Button
                variant="paper"
                size="sm"
                onClick={() => void onRefreshDaily()}
                disabled={isRefreshingDaily}
                icon={
                  <RefreshCw
                    size={12}
                    strokeWidth={2.3}
                    className={isRefreshingDaily ? 'animate-spin' : ''}
                  />
                }
                data-testid="daily-refresh-btn"
                className="!px-2 !py-0.5 text-[11px]"
              >
                {t.dailyRefreshNowBtn}
              </Button>
            ) : null}

            {onRecalculateDaily ? (
              <Button
                variant="gold"
                size="sm"
                onClick={() => void onRecalculateDaily()}
                disabled={isRecalculatingDaily}
                icon={
                  <Coins
                    size={12}
                    strokeWidth={2.3}
                    className={isRecalculatingDaily ? 'animate-spin' : ''}
                  />
                }
                data-testid="daily-recalculate-btn"
                className="!px-2 !py-0.5 text-[11px]"
              >
                {isRecalculatingDaily ? t.recalculatingBtn : t.recalculateBtn}
              </Button>
            ) : null}
          </div>
        }
      >
        <div className="space-y-3">
          {/* Navigation Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                variant="paper"
                size="sm"
                onClick={() => handleNavigate(-1)}
                icon={<ChevronLeft size={13} strokeWidth={2.4} />}
                data-testid="daily-nav-prev"
                className="!px-2"
              />
              <span
                data-testid="daily-period-heading"
                className="min-w-[96px] text-center font-mono-num text-xs font-black text-[var(--ink-primary)]"
              >
                {periodHeading}
              </span>
              <Button
                variant="paper"
                size="sm"
                onClick={() => handleNavigate(1)}
                icon={<ChevronRight size={13} strokeWidth={2.4} />}
                data-testid="daily-nav-next"
                className="!px-2"
              />
              <Button
                variant="paper"
                size="sm"
                onClick={handleJumpCurrent}
                data-testid="daily-nav-current"
                className="!px-2 !py-0.5 text-[10px]"
              >
                {t.dailyJumpCurrent}
              </Button>
            </div>

            {/* Intensity Legend */}
            {period !== 'day' && (
              <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--ink-muted)]">
                <span>{t.dailyLess}</span>
                {([0, 1, 2, 3, 4] as const).map((lvl) => (
                  <span
                    key={lvl}
                    className="inline-block h-3 w-3 rounded-[3px] border border-[var(--ink-hairline)]"
                    style={{ backgroundColor: getHeatColorVar(lvl, metric) }}
                  />
                ))}
                <span>{t.dailyMore}</span>
              </div>
            )}
          </div>

          {/* YEAR VIEW: 53-week GitHub-style Contribution Heatmap */}
          {period === 'year' && (
            <div
              data-testid="daily-year-heatmap"
              className="overflow-x-auto rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] p-3"
              onMouseLeave={() => setHoveredDate(null)}
            >
              <div className="inline-block min-w-max">
                {/* Month Labels Row */}
                <div className="mb-1 flex pl-7 text-[10px] font-extrabold text-[var(--ink-muted)]">
                  {yearGrid.weeks.map((_, wIdx) => {
                    const found = yearGrid.monthLabels.find((m) => m.weekIndex === wIdx);
                    return (
                      <div key={wIdx} className="w-[14px] shrink-0 text-left">
                        {found ? found.label : ''}
                      </div>
                    );
                  })}
                </div>

                {/* Weekday Rows + 53 Week Columns */}
                <div className="flex gap-1">
                  <div className="flex flex-col justify-between pr-1 text-[9px] font-extrabold text-[var(--ink-muted)]">
                    {t.dailyWeekdaysShort.map((wd, idx) => (
                      <span
                        key={wd}
                        className="flex h-[12px] items-center leading-none"
                        style={{ opacity: idx % 2 === 1 ? 1 : 0.45 }}
                      >
                        {wd}
                      </span>
                    ))}
                  </div>

                  <div className="flex gap-[2px]">
                    {yearGrid.weeks.map((week, wIdx) => (
                      <div key={wIdx} className="flex flex-col gap-[2px]">
                        {week.map((cell) => {
                          const rec = daysMap[cell.dateKey];
                          const val = rec
                            ? metric === 'tokens'
                              ? rec.totalTokens
                              : rec.totalCostUSD
                            : 0;
                          const level = cell.inYear
                            ? computeIntensityLevel(val, periodStats.maxVal)
                            : 0;
                          const isSelected = cell.dateKey === inspectedDay;
                          return (
                            <button
                              key={cell.dateKey}
                              type="button"
                              disabled={!cell.inYear}
                              onClick={() => {
                                if (cell.inYear) {
                                  setInspectedDay((prev) =>
                                    prev === cell.dateKey ? null : cell.dateKey,
                                  );
                                }
                              }}
                              onMouseEnter={() => {
                                if (cell.inYear) setHoveredDate(cell.dateKey);
                              }}
                              title={
                                cell.inYear
                                  ? `${cell.dateKey}: ${formatCompactTokens(rec?.totalTokens ?? 0)} tok · ${formatMoney(rec?.totalCostUSD ?? 0, config.currency, config.vndRate)}`
                                  : ''
                              }
                              data-testid={`heatmap-cell-${cell.dateKey}`}
                              className={`h-[12px] w-[12px] rounded-[2px] border transition-transform ${
                                !cell.inYear
                                  ? 'opacity-0 pointer-events-none border-transparent'
                                  : isSelected
                                    ? 'border-[var(--ink-primary)] scale-110'
                                    : 'border-[var(--ink-hairline)] hover:scale-110'
                              }`}
                              style={{
                                backgroundColor: cell.inYear
                                  ? getHeatColorVar(level, metric)
                                  : 'transparent',
                              }}
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* YEAR VIEW: 12-Month Breakdown Grid */}
          {period === 'year' && (
            <div
              data-testid="daily-year-months-grid"
              className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between text-[11px] font-extrabold text-[var(--ink-secondary)]">
                <span>{t.dailyMonthlyBreakdownTitle}</span>
                <span className="font-mono-num text-[10px] text-[var(--ink-muted)]">
                  {anchorYear}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
                {yearMonthlyRows.map((row) => {
                  const val =
                    metric === 'tokens' ? row.record.totalTokens : row.record.totalCostUSD;
                  const level = computeIntensityLevel(val, maxMonthVal);
                  const monthItems = computeLiveItemMetrics(
                    row.record.totalCostUSD,
                    activeItem.priceUSD,
                  ).count;
                  const hasActivity = row.record.totalTokens > 0 || row.record.totalCostUSD > 0;
                  return (
                    <button
                      key={row.monthKey}
                      type="button"
                      data-testid={`year-month-card-${row.monthKey}`}
                      onClick={() => {
                        setAnchorDate(`${row.monthKey}-01`);
                        setInspectedDay(null);
                        setHoveredDate(null);
                        handleSelectPeriod('month');
                      }}
                      className="flex flex-col justify-between rounded-lg border-2 border-[var(--ink-hairline)] p-2 text-left transition-colors hover:border-[var(--ink-primary)]"
                      style={{ backgroundColor: getHeatColorVar(level, metric) }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-black text-[var(--ink-primary)]">
                          {t.dailyMonthsShort[row.monthIndex] ?? pad2(row.monthIndex + 1)}
                        </span>
                        {row.activeDays > 0 ? (
                          <span className="font-mono-num text-[9px] font-bold text-[var(--ink-muted)]">
                            {row.activeDays}d
                          </span>
                        ) : null}
                      </div>
                      {hasActivity ? (
                        <div className="mt-1 space-y-0.5 leading-tight">
                          <div className="truncate font-mono-num text-[10px] font-black text-[var(--ink-primary)]">
                            {formatMoney(row.record.totalCostUSD, config.currency, config.vndRate)}
                          </div>
                          <div className="truncate font-mono-num text-[9px] font-bold text-[var(--ink-secondary)]">
                            {formatCompactTokens(row.record.totalTokens)}
                            {monthItems > 0 ? ` · +${monthItems}` : ''}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-1 font-mono-num text-[9px] font-bold text-[var(--ink-muted)]">
                          0
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* MONTH VIEW: Calendar Grid with Per-Day Token & Item Badge */}
          {period === 'month' && (
            <div
              data-testid="daily-month-grid"
              className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] p-2.5"
              onMouseLeave={() => setHoveredDate(null)}
            >
              <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[10px] font-extrabold text-[var(--ink-muted)]">
                {t.dailyWeekdaysShort.map((wd) => (
                  <div key={wd}>{wd}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {monthGrid.map((cell, idx) => {
                  if (!cell.dateKey) {
                    return <div key={`blank-${idx}`} className="h-14 rounded-lg" />;
                  }
                  const rec = daysMap[cell.dateKey];
                  const val = rec
                    ? metric === 'tokens'
                      ? rec.totalTokens
                      : rec.totalCostUSD
                    : 0;
                  const level = computeIntensityLevel(val, periodStats.maxVal);
                  const isSelected = cell.dateKey === inspectedDay;
                  const dayItems = rec
                    ? computeLiveItemMetrics(rec.totalCostUSD, activeItem.priceUSD).count
                    : 0;
                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      data-testid={`heatmap-cell-${cell.dateKey}`}
                      onClick={() =>
                        setInspectedDay((prev) =>
                          prev === cell.dateKey ? null : cell.dateKey!,
                        )
                      }
                      onMouseEnter={() => setHoveredDate(cell.dateKey!)}
                      className={`flex h-14 flex-col justify-between rounded-lg border-2 p-1.5 text-left transition-colors ${
                        isSelected
                          ? 'border-[var(--ink-primary)]'
                          : 'border-[var(--ink-hairline)] hover:border-[var(--border-gold)]'
                      }`}
                      style={{ backgroundColor: getHeatColorVar(level, metric) }}
                    >
                      <span className="font-mono-num text-[11px] font-black text-[var(--ink-primary)]">
                        {cell.dayNum}
                      </span>
                      {rec && (rec.totalTokens > 0 || rec.totalCostUSD > 0) ? (
                        <div className="space-y-0.5 leading-none">
                          <div className="truncate font-mono-num text-[9px] font-extrabold text-[var(--ink-primary)]">
                            {formatCompactTokens(rec.totalTokens)}
                          </div>
                          {dayItems > 0 && (
                            <div className="truncate font-mono-num text-[9px] font-black text-[var(--gold-text)]">
                              +{dayItems}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Focused Day Summary Hero Card */}
          <div
            data-testid="daily-hero-card"
            className="rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] p-3 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-1.5">
                  <img
                    src={activeImgSrc}
                    alt={activeItemLabel}
                    className="h-full w-full object-contain"
                    draggable={false}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-muted)]">
                    <Calendar size={12} strokeWidth={2.2} />
                    <span>
                      {activeDrillDay
                        ? t.dailyHeroTitleDay
                        : period === 'month'
                          ? t.dailyHeroTitleMonth
                          : t.dailyHeroTitleYear}
                    </span>
                    <Badge variant="paper">
                      <span className="font-mono-num text-[10px]">{focusedDate}</span>
                    </Badge>
                    {period !== 'day' && inspectedDay ? (
                      <button
                        type="button"
                        data-testid="daily-clear-day-filter"
                        onClick={() => {
                          setInspectedDay(null);
                          setHoveredDate(null);
                        }}
                        className="rounded-md border border-[var(--ink-primary)] bg-[var(--paper-cream)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--ink-primary)] hover:bg-[var(--gold-main)] hover:text-[#241C14]"
                      >
                        {period === 'month' ? t.dailyBackToMonth : t.dailyBackToYear}
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                    <span
                      data-testid="daily-hero-conversion"
                      className="font-display text-base font-black text-[var(--ink-primary)]"
                    >
                      {focusedConversion.exact.toFixed(2)} {activeItemLabel}
                    </span>
                    <Badge variant="gold">
                      <span className="font-mono-num text-[11px]">
                        +{focusedConversion.count}
                      </span>
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="font-mono-num text-sm font-black text-[var(--ink-primary)]">
                  {formatMoney(focusedConversion.cost, config.currency, config.vndRate)}
                </div>
                <div className="font-mono-num text-[11px] font-bold text-[var(--ink-secondary)]">
                  {formatCompactTokens(focusedRecord?.totalTokens ?? 0)} tok ·{' '}
                  {focusedRecord?.turns ?? 0} {t.dailyTurnsLabel}
                </div>
              </div>
            </div>

            {!focusedRecord || (focusedRecord.totalTokens === 0 && focusedRecord.totalCostUSD === 0) ? (
              <p className="rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] px-3 py-2.5 text-center text-xs font-bold text-[var(--ink-muted)]">
                {activeDrillDay
                  ? t.dailyNoActivity
                  : period === 'month'
                    ? t.dailyNoActivityMonth
                    : t.dailyNoActivityYear}
              </p>
            ) : (
              <div className="space-y-3">
                {/* 4-Category Token + Cost Breakdown Strip (Input / Cache Read / Cache Write / Output) */}
                <div
                  data-testid="daily-token-cost-strip"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  {(
                    [
                      {
                        key: 'input',
                        label: t.dailyInputLabel,
                        tokens: focusedRecord.inputTokens,
                        costUSD: focusedTokenCosts.inputUSD,
                        tone: 'text-[var(--ink-primary)]',
                      },
                      {
                        key: 'cache-read',
                        label: t.dailyCacheReadLabel,
                        tokens: focusedRecord.cacheReadTokens ?? 0,
                        costUSD: focusedTokenCosts.cacheReadUSD,
                        tone: 'text-[var(--jade-ink)]',
                      },
                      {
                        key: 'cache-write',
                        label: t.dailyCacheWriteLabel,
                        tokens: focusedRecord.cacheWriteTokens ?? 0,
                        costUSD: focusedTokenCosts.cacheWriteUSD,
                        tone: 'text-[var(--ink-secondary)]',
                      },
                      {
                        key: 'output',
                        label: t.dailyOutputLabel,
                        tokens:
                          (focusedRecord.outputTokens ?? 0) +
                          (focusedRecord.thinkingTokens ?? 0),
                        costUSD: focusedTokenCosts.outputUSD,
                        tone: 'text-[var(--gold-text)]',
                      },
                    ] as const
                  ).map((bucket) => {
                    const totalSplit =
                      focusedTokenCosts.inputUSD +
                      focusedTokenCosts.cacheReadUSD +
                      focusedTokenCosts.cacheWriteUSD +
                      focusedTokenCosts.outputUSD;
                    const sharePct =
                      totalSplit > 0 ? Math.round((bucket.costUSD / totalSplit) * 100) : 0;
                    return (
                      <div
                        key={bucket.key}
                        data-testid={`daily-cost-card-${bucket.key}`}
                        className="rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-extrabold text-[var(--ink-muted)]">
                          <span className="truncate">{bucket.label}</span>
                          {sharePct > 0 ? (
                            <span className="font-mono-num">{sharePct}%</span>
                          ) : null}
                        </div>
                        <div className={`font-mono-num text-xs font-black ${bucket.tone}`}>
                          {formatMoney(bucket.costUSD, config.currency, config.vndRate)}
                        </div>
                        <div className="font-mono-num text-[10px] font-bold text-[var(--ink-muted)]">
                          {formatCompactTokens(bucket.tokens)} tok
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Per-CLI & Per-Model Breakdown Bars */}
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  <div className="rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-secondary)]">
                      <Terminal size={12} strokeWidth={2.2} />
                      <span>{t.dailyBreakdownCli}</span>
                    </div>
                    {sortedCliEntries.map(([cliId, entry]) => {
                      const pct =
                        focusedRecord.totalCostUSD > 0
                          ? Math.min(100, (entry.costUSD / focusedRecord.totalCostUSD) * 100)
                          : focusedRecord.totalTokens > 0
                            ? Math.min(100, (entry.totalTokens / focusedRecord.totalTokens) * 100)
                            : 0;
                      return (
                        <div key={cliId} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-extrabold text-[var(--ink-primary)]">
                              {entry.label || cliId}
                            </span>
                            <span className="shrink-0 font-mono-num font-bold text-[var(--ink-secondary)]">
                              {formatMoney(entry.costUSD, config.currency, config.vndRate)} ·{' '}
                              {formatCompactTokens(entry.totalTokens)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper-parchment)]">
                            <div
                              className="h-full rounded-full bg-[var(--jade-fill)]"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--ink-secondary)]">
                      <Cpu size={12} strokeWidth={2.2} />
                      <span>{t.dailyBreakdownModel}</span>
                    </div>
                    {sortedModelEntries.slice(0, 6).map(([modelId, entry]) => {
                      const pct =
                        focusedRecord.totalCostUSD > 0
                          ? Math.min(100, (entry.costUSD / focusedRecord.totalCostUSD) * 100)
                          : focusedRecord.totalTokens > 0
                            ? Math.min(100, (entry.totalTokens / focusedRecord.totalTokens) * 100)
                            : 0;
                      const resolvedPricing = resolveCliModelPricing(
                        modelId,
                        config.pricingModels,
                        config.modelOverrides,
                      ).pricing;
                      const hasPerModelTokens =
                        entry.inputTokens > 0 ||
                        entry.cacheReadTokens > 0 ||
                        entry.outputTokens > 0;
                      return (
                        <div key={modelId} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-mono-num font-extrabold text-[var(--ink-primary)]">
                              {entry.label || modelId}
                            </span>
                            <span className="shrink-0 font-mono-num font-bold text-[var(--ink-secondary)]">
                              {formatMoney(entry.costUSD, config.currency, config.vndRate)} ·{' '}
                              {formatCompactTokens(entry.totalTokens)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 font-mono-num text-[9px] font-bold text-[var(--ink-muted)]">
                            <span>
                              ${resolvedPricing.priceIn} / ${resolvedPricing.priceCacheRead} / $
                              {resolvedPricing.priceOut} /1M
                            </span>
                            {hasPerModelTokens ? (
                              <span>
                                In {formatCompactTokens(entry.inputTokens)} · Cache{' '}
                                {formatCompactTokens(
                                  entry.cacheReadTokens + (entry.cacheWriteTokens ?? 0),
                                )}{' '}
                                · Out{' '}
                                {formatCompactTokens(
                                  entry.outputTokens + (entry.thinkingTokens ?? 0),
                                )}
                              </span>
                            ) : null}
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--paper-parchment)]">
                            <div
                              className="h-full rounded-full bg-[var(--gold-main)]"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Panel>

      {/* Daily Rollover & Shared CLI Quota Controls */}
      <Panel
        title={t.dailyControlsTitle}
        variant="ivory"
        actions={<Sparkles size={14} strokeWidth={2.2} className="text-[var(--gold-text)]" />}
      >
        <div className="space-y-3">
          {/* Quota Scope Toggle */}
          <div className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Layers size={14} strokeWidth={2.2} className="text-[var(--jade-ink)]" />
                <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                  {t.quotaScopeLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant={currentScope === 'per-session' ? 'gold' : 'paper'}
                  size="sm"
                  data-testid="quota-scope-per-session"
                  onClick={() => onUpdateConfig({ quotaScope: 'per-session' })}
                >
                  {t.quotaScopePerSession}
                </Button>
                <Button
                  variant={currentScope === 'per-cli' ? 'gold' : 'paper'}
                  size="sm"
                  data-testid="quota-scope-per-cli"
                  onClick={() => onUpdateConfig({ quotaScope: 'per-cli' })}
                >
                  {t.quotaScopePerCli}
                </Button>
              </div>
            </div>
            <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
              {t.quotaScopeDesc}
            </p>
          </div>

          {/* Rain Display Scope Toggle */}
          <div className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <CloudRain size={14} strokeWidth={2.2} className="text-[var(--gold-text)]" />
                <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                  {t.rainScopeLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant={currentRainScope === 'cli-window' ? 'gold' : 'paper'}
                  size="sm"
                  data-testid="rain-scope-cli-window"
                  onClick={() => onUpdateConfig({ rainScope: 'cli-window' })}
                >
                  {t.rainScopeCliWindow}
                </Button>
                <Button
                  variant={currentRainScope === 'everywhere' ? 'gold' : 'paper'}
                  size="sm"
                  data-testid="rain-scope-everywhere"
                  onClick={() => onUpdateConfig({ rainScope: 'everywhere' })}
                >
                  {t.rainScopeEverywhere}
                </Button>
              </div>
            </div>
            <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
              {t.rainScopeDesc}
            </p>
          </div>

          {/* Token Measurement Interval Selector (default 30s batch polling) */}
          <div className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock size={13} strokeWidth={2.2} className="text-[var(--gold-text)]" />
                <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                  {t.tokenPollIntervalLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { secs: 5, label: t.intervalShort5s },
                    { secs: 15, label: t.intervalShort15s },
                    { secs: 30, label: t.intervalShort30s },
                    { secs: 60, label: t.intervalShort1m },
                    { secs: 300, label: t.intervalShort5m },
                  ] as const
                ).map(({ secs, label }) => (
                  <Button
                    key={secs}
                    variant={tokenPollInterval === secs ? 'gold' : 'paper'}
                    size="sm"
                    onClick={() => onUpdateConfig({ tokenPollIntervalSeconds: secs })}
                    data-testid={`token-poll-interval-${secs}`}
                    className="!px-2 !py-0.5 font-mono-num text-[11px]"
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
              {t.tokenPollIntervalDesc}
            </p>
          </div>

          {/* Heatmap Auto-Refresh Interval Selector (default 1h to save CPU) */}
          <div className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <RefreshCw size={13} strokeWidth={2.2} className="text-[var(--jade-ink)]" />
                <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                  {t.dailyRefreshIntervalLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { mins: 15, label: t.intervalShort15m },
                    { mins: 30, label: t.intervalShort30m },
                    { mins: 60, label: t.intervalShort1h },
                    { mins: 360, label: t.intervalShort6h },
                    { mins: 1440, label: t.intervalShort24h },
                  ] as const
                ).map(({ mins, label }) => (
                  <Button
                    key={mins}
                    variant={dailyRefreshInterval === mins ? 'gold' : 'paper'}
                    size="sm"
                    onClick={() => onUpdateConfig({ dailyRefreshIntervalMinutes: mins })}
                    data-testid={`daily-refresh-interval-${mins}`}
                    className="!px-2 !py-0.5 font-mono-num text-[11px]"
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
              {t.dailyRefreshIntervalDesc}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {/* Midnight Reset Toggle */}
            <div
              data-testid="toggle-daily-reset-midnight"
              className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5"
            >
              <ToggleSwitch
                checked={config.dailyResetOverlayAtMidnight ?? true}
                onChange={(v) => onUpdateConfig({ dailyResetOverlayAtMidnight: v })}
                label={t.dailyResetMidnightLabel}
                description={t.dailyResetMidnightDesc}
              />
            </div>

            {/* Daily Summary Notification + Time Picker */}
            <div
              data-testid="toggle-daily-summary-notif"
              className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2"
            >
              <ToggleSwitch
                checked={config.dailySummaryEnabled ?? true}
                onChange={(v) => onUpdateConfig({ dailySummaryEnabled: v })}
                label={t.dailySummaryNotifLabel}
                description={t.dailySummaryNotifDesc}
              />
              <div className="flex items-center justify-between gap-2 border-t border-[var(--ink-hairline)] pt-2">
                <span className="flex items-center gap-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                  <Clock size={12} strokeWidth={2.2} />
                  {t.dailySummaryTimeLabel}
                </span>
                <div className="flex items-center gap-1">
                  <select
                    aria-label="Daily summary hour"
                    data-testid="daily-summary-hour"
                    disabled={!(config.dailySummaryEnabled ?? true)}
                    value={summaryHour}
                    onChange={(e) =>
                      onUpdateConfig({ dailySummaryHour: Number(e.target.value) })
                    }
                    className="rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] px-2 py-0.5 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {pad2(h)}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono-num text-xs font-black">:</span>
                  <select
                    aria-label="Daily summary minute"
                    data-testid="daily-summary-minute"
                    disabled={!(config.dailySummaryEnabled ?? true)}
                    value={summaryMinute}
                    onChange={(e) =>
                      onUpdateConfig({ dailySummaryMinute: Number(e.target.value) })
                    }
                    className="rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] px-2 py-0.5 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                  >
                    {[0, 15, 30, 45].map((m) => (
                      <option key={m} value={m}>
                        {pad2(m)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
});

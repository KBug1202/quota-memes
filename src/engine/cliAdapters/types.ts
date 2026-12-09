import type {
  AudioSettings,
  CatalogItem,
  ComponentVisibilityConfig,
  CurrencyCode,
  LanguageCode,
  ModelPricing,
  PriceSource,
  PricingRegistryId,
  ThemeMode,
  UiScale,
} from '../../types/models';
import type { ModelMatchType, ModelRateOverride } from '../cliModelMapper';

export type TrackedAppId =
  | 'antigravity-cli'
  | 'antigravity-desktop'
  | 'claude-code-cli'
  | 'codex-cli'
  | 'gemini-cli'
  | 'vscode-ext'
  | 'cursor-ext'
  | 'unknown';

export interface RelativeAnchor {
  relX: number; // 0..1 relative to window width
  relY: number; // 0..1 relative to window height
}

export interface HyprlandWindowInfo {
  address: string;
  pid: number;
  workspaceId: number;
  monitorId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  className: string;
  title: string;
  appId?: TrackedAppId;
  cwd?: string;
}

export interface CliUsageDelta {
  adapterId: string;
  conversationId: string;
  stepIndex: number;
  model: string;
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  status: string;
  createdAt: string;
  isSubagent: boolean;
}

export interface CliAdapterContext {
  conversationId: string;
  transcriptPath: string;
  modelName?: string;
  includeSubagents?: boolean;
}

export interface CliReadResult {
  deltas: CliUsageDelta[];
  updatedCursors: Record<string, number[]>;
  isTerminalTurn: boolean;
  latestMainModel: string | null;
  subagentIds: string[];
}

export interface CliTranscriptAdapter {
  id: string;
  name: string;
  canHandle(context: CliAdapterContext): boolean;
  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult;
}

export interface QuotaBucketSnapshot {
  id: string;
  groupName: string;
  name: string;
  window: '5h' | 'weekly' | string;
  remainingFraction: number;
  resetTime: string;
}

export interface UsageQuotaSnapshot {
  fetchedAt: string;
  buckets: QuotaBucketSnapshot[];
}

export type QuotaScope = 'per-cli' | 'per-session';
export type RainScope = 'cli-window' | 'everywhere';
export type SummaryPeriod = 'day' | 'month' | 'year';
export type StudioCloseBehavior = 'ask' | 'studio' | 'all';

export interface DailyBreakdownEntry {
  label?: string;
  costUSD: number;
  inputCostUSD?: number;
  cacheWriteCostUSD?: number;
  cacheReadCostUSD?: number;
  outputCostUSD?: number;
  totalTokens: number;
  inputTokens: number;
  cacheWriteTokens?: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
  turns: number;
}

export interface DailyUsageRecord {
  date: string; // YYYY-MM-DD (local calendar date)
  totalCostUSD: number;
  inputCostUSD?: number;
  cacheWriteCostUSD?: number;
  cacheReadCostUSD?: number;
  outputCostUSD?: number;
  totalTokens: number;
  inputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  turns: number;
  byCli: Record<string, DailyBreakdownEntry>;
  byModel: Record<string, DailyBreakdownEntry>;
  updatedAt?: string;
}

export interface DailyHistoryFile {
  version: number;
  days: Record<string, DailyUsageRecord>;
  updatedAt?: string;
}

export interface PluginConfig {
  selectedItemId: string;
  currency: CurrencyCode;
  vndRate: number;
  bundleThreshold: number;
  audio: AudioSettings;
  theme: ThemeMode;
  language: LanguageCode;
  uiScale: UiScale;
  reducedFx: boolean;
  pricingLocked: boolean;
  offlineManualPricing: boolean;
  autoPricingSync?: boolean;
  pricingSyncIntervalMinutes?: number;
  pricingSourceId: PricingRegistryId;
  pricingModels: ModelPricing[];
  lastPricingSyncAt: string;
  lastPricingSource: PriceSource;
  modelOverrides: Record<string, ModelRateOverride>;
  overlayAutoStart: boolean;
  alwaysShowIcon: boolean;
  inlineCardEnabled: boolean;
  includeSubagents: boolean;
  showCountBadge: boolean;
  fallDistancePx: number; // 0 = full window bottom bounce; >0 = fade out after N px
  defaultIconAnchor: RelativeAnchor;
  windowIconOffsets: Record<string, RelativeAnchor>;
  hiddenIcons: Record<string, string>;
  quotaScope?: QuotaScope;
  rainScope?: RainScope;
  summaryPeriod?: SummaryPeriod;
  studioCloseBehavior?: StudioCloseBehavior;
  dailyResetOverlayAtMidnight?: boolean;
  dailySummaryEnabled?: boolean;
  dailySummaryHour?: number;
  dailySummaryMinute?: number;
  dailyRefreshIntervalMinutes?: number;
  tokenPollIntervalSeconds?: number;
  components: ComponentVisibilityConfig;
}

export interface SessionBucket {
  sessionKey: string;
  appId: TrackedAppId;
  label: string;
  windowAddress?: string;
  accumulatedUSD: number;
  sessionCount: number;
  totalSpentUSD: number;
  inputCostUSD?: number;
  cacheWriteCostUSD?: number;
  cacheReadCostUSD?: number;
  outputCostUSD?: number;
  totalInputTokens: number;
  totalCacheWriteTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  totalThinkingTokens: number;
  lastModel: string;
  provenanceLabel: string;
  updatedAt: string;
}

export interface RecordedCliTurn {
  id: string;
  sessionKey?: string;
  appId?: TrackedAppId;
  timestamp: string;
  conversationId: string;
  model: string;
  matchedModelId: string;
  matchType: ModelMatchType;
  provenanceLabel: string;
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  inputCostUSD?: number;
  cacheWriteCostUSD?: number;
  cacheReadCostUSD?: number;
  outputCostUSD?: number;
  costUSD: number;
  isSubagent: boolean;
}

export interface PendingTurnAccumulator {
  conversationId: string;
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  inputCostUSD?: number;
  cacheWriteCostUSD?: number;
  cacheReadCostUSD?: number;
  outputCostUSD?: number;
  costUSD: number;
  subagentStepCount: number;
  model: string;
  provenanceLabel: string;
  spawnedInTurn: number;
}

export interface PluginState {
  accumulatedUSD: number;
  sessionCount: number;
  totalSpentUSD: number;
  totalInputCostUSD?: number;
  totalCacheWriteCostUSD?: number;
  totalCacheReadCostUSD?: number;
  totalOutputCostUSD?: number;
  totalInputTokens: number;
  totalCacheWriteTokens: number;
  totalCacheReadTokens: number;
  totalOutputTokens: number;
  totalThinkingTokens: number;
  cursors: Record<string, number[]>;
  pendingTurn: PendingTurnAccumulator | null;
  recentTurns: RecordedCliTurn[];
  sessions: Record<string, SessionBucket>;
  cliPools?: Record<string, SessionBucket>;
  activeDate?: string;
  windowToSession: Record<string, string>;
  lastQuotaSnapshot: UsageQuotaSnapshot | null;
  updatedAt: string;
}

export type OverlayConfigSlice = Pick<
  PluginConfig,
  | 'currency'
  | 'vndRate'
  | 'theme'
  | 'language'
  | 'uiScale'
  | 'reducedFx'
  | 'audio'
  | 'alwaysShowIcon'
  | 'offlineManualPricing'
  | 'showCountBadge'
  | 'fallDistancePx'
  | 'defaultIconAnchor'
  | 'windowIconOffsets'
  | 'hiddenIcons'
  | 'quotaScope'
  | 'rainScope'
  | 'components'
>;

export type OverlayEvent =
  | {
      type: 'turn_delta';
      timestamp: string;
      sessionKey?: string;
      appId?: TrackedAppId;
      windowAddress?: string;
      deltaCostUSD: number;
      deltaTokens: number;
      model: string;
      provenanceLabel: string;
      spawnCount: number;
      accumulatedUSD: number;
      sessionCount: number;
      totalSpentUSD: number;
      fillRatio: number;
      item: CatalogItem;
      quota: UsageQuotaSnapshot | null;
      config: OverlayConfigSlice;
    }
  | {
      type: 'session_bound';
      sessionKey: string;
      appId: TrackedAppId;
      windowAddress: string;
      session: SessionBucket;
      item: CatalogItem;
    }
  | {
      type: 'config_updated';
      config: Partial<PluginConfig> | OverlayConfigSlice;
      item: CatalogItem;
      customItems?: CatalogItem[];
      state?: PluginState;
    }
  | {
      type: 'state_reset';
      sessionKey?: string;
      windowAddress?: string;
      item: CatalogItem;
      state: PluginState;
    }
  | {
      type: 'test_rain';
      spawnCount: number;
      sessionKey?: string;
      windowAddress?: string;
      item: CatalogItem;
      config: OverlayConfigSlice;
    }
  | { type: 'ping' }
  | { type: 'quit' };

export interface AgyHookPayload {
  conversationId?: string;
  transcriptPath?: string;
  artifactDirectoryPath?: string;
  workspacePaths?: string[];
  modelName?: string;
  lastUserInput?: string;
  hookEventName?: string;
  cwd?: string;
  terminationReason?: string;
  fullyIdle?: boolean;
}

// ============================================================================
// Shared Contracts & Data Models — Xưởng Quy Đổi Token (Desktop & CLI App)
// ============================================================================

export interface TokenUsageInput {
  uncachedInputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  agenticTurns: number;
}

// --- Pricing, Currency & Multi-Registry Sync -------------------------------

export type ProviderName = 'Anthropic' | 'OpenAI' | 'Google' | 'DeepSeek' | 'xAI' | 'Custom';
export type PriceSource = 'models-dev' | 'openrouter' | 'litellm-live' | 'litellm-snapshot' | 'custom';
export type PricingRegistryId = 'auto' | 'models-dev' | 'openrouter' | 'litellm';
export type CurrencyCode = 'USD' | 'VND';

export const DEFAULT_VND_RATE = 25_450;

export interface ContextPricingTier {
  thresholdTokens: number;
  priceIn: number;
  priceCacheWrite: number;
  priceCacheRead: number;
  priceOut: number;
}

export interface ModelPricing {
  id: string;
  openRouterId?: string;
  name: string;
  provider: ProviderName;
  priceIn: number;         // USD per 1M input tokens
  priceCacheWrite: number; // USD per 1M cache write tokens
  priceCacheRead: number;  // USD per 1M cache read tokens
  priceOut: number;        // USD per 1M output + thinking tokens
  contextWindow: number;
  source: PriceSource;
  updatedAt: string;       // ISO-8601
  officialPricingUrl: string;
  isCustomOverride?: boolean;
  contextTier?: ContextPricingTier;
}

export interface CostReceipt {
  uncachedInputUSD: number;
  cacheWriteUSD: number;
  cacheReadUSD: number;
  outputAndThinkingUSD: number;
  turnCostUSD: number;
  agenticTurns: number;
  totalPromptCostUSD: number;
}

export interface PriceDiff {
  modelId: string;
  modelName: string;
  oldPricing: Pick<ModelPricing, 'priceIn' | 'priceCacheWrite' | 'priceCacheRead' | 'priceOut'>;
  newPricing: Pick<ModelPricing, 'priceIn' | 'priceCacheWrite' | 'priceCacheRead' | 'priceOut'>;
}

export interface PricingSyncResult {
  status: 'synced' | 'offline-fallback' | 'locked';
  models: ModelPricing[];
  diffs: PriceDiff[];
  addedModels?: ModelPricing[];
  sourceUsed?: PriceSource;
  syncedAt: string;
  errorMessage?: string;
}

export interface PersistedPricingState {
  models: ModelPricing[];
  locked: boolean;
  lastSyncedAt: string;
  lastSource: PriceSource;
}

// --- 12 Default Cutout PNG Items, Image Importer & 3-Tier Autofill ---------

export type ItemCategory = 'tech' | 'gaming' | 'lifestyle' | 'food' | 'custom';

export type DefaultItemId =
  | 'su-57'
  | 't90m-tank'
  | 'brass-bullet'
  | 'rtx-5090'
  | 'ram-ddr5-16gb'
  | 'xbox-5'
  | 'mercedes-benz'
  | 'gta-6'
  | 'quan-huy'
  | 'valorant-rr'
  | 'robux'
  | 'primogem'
  | 'vbucks'
  | 'pubg-uc'
  | 'pho-viet'
  | 'mi-hao-hao';

export interface CatalogItem {
  id: string;
  name: string;
  priceUSD: number;
  category: ItemCategory;
  isCustom: boolean;
  svgId?: DefaultItemId;
  imagePath?: string; // Bundled transparent cutout PNG path (./items/<id>.png)
  stampDataUrl?: string; // Offscreen Canvas Cutout / Paper Stamp PNG data URL
  createdAt?: string;
}

export interface PriceChipSuggestion {
  label: string;
  priceUSD: number;
  source: 'regex' | 'dictionary' | 'multi-number';
  rawMatch?: string;
}

export interface AutofillResult {
  suggestedName: string;
  primaryPriceUSD: number | null;
  chips: PriceChipSuggestion[];
}

export interface ImageLoadResult {
  image?: HTMLImageElement;
  errorType?: 'invalid-url' | 'cors-or-image-error';
  errorMessage?: string;
}

// --- Remainder Accumulation ------------------------------------------------

export const MIN_ITEM_PRICE_USD = 0.01;

export interface AccumulationResult {
  total: number;
  spawnCount: number;
  nextRemainder: number;
  fillRatio: number;
}

// --- Audio, Language, Theme & Component Visibility -------------------------

export type AudioTimbre = 'water' | 'wood-paper' | 'arcade-8bit' | 'minimal';
export type SoundChannel = 'ui' | 'progress' | 'stamp' | 'bounce';
export type CustomSoundSlot = SoundChannel;
export type BuiltInSoundBundleId = AudioTimbre;
export type SoundBundleFallback = 'silent' | BuiltInSoundBundleId;
export type LanguageCode = 'vi' | 'en';

export interface SoundBundle {
  id: string;
  name: string;
  isCustom: boolean;
  baseStyle: SoundBundleFallback;
  customFiles: Partial<Record<SoundChannel, string>>;
  customFileNames: Partial<Record<SoundChannel, string>>;
}

export interface ComponentVisibilityConfig {
  showCountBadge: boolean;
  showHoverRing: boolean;
  showFadedBase: boolean;
  showRainEffect: boolean;
  showQuickPopupAudio: boolean;
  showQuickPopupFall: boolean;
  showQuickPopupItems: boolean;
  showStudioActiveBar: boolean;
  showStudioQuotaCard: boolean;
  iconSizePx: number; // 44..112
  iconOpacity: number; // 35..100
}

export interface AudioSettings {
  muted: boolean;
  masterVolume: number; // 0..100
  enableUiTactile: boolean;
  enableProgressAndStamp: boolean;
  enableRainBounce: boolean;
  timbre: AudioTimbre;
  activeBundleId?: string;
  soundBundles?: Record<string, SoundBundle>;
  customSounds?: Partial<Record<CustomSoundSlot, string>>;
  customSoundNames?: Partial<Record<CustomSoundSlot, string>>;
}

export const MAX_BOUNCE_VOICES_PER_SEC = 8;

export interface BounceVoiceCheckResult {
  allowed: boolean;
  nextTimestamps: number[];
}

export type ThemeMode = 'light' | 'dark';
export type UiScale = 0.9 | 1 | 1.1;

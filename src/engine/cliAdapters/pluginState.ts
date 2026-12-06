import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_ITEMS, DEFAULT_SELECTED_ITEM_ID } from '../../data/defaultItems';
import { cloneSnapshotModels, SNAPSHOT_UPDATED_AT } from '../../data/pricingSnapshot';
import { normalizeAudioBundles } from '../soundBundles';
import { DEFAULT_VND_RATE, type CatalogItem, type ComponentVisibilityConfig } from '../../types/models';
import type {
  PluginConfig,
  PluginState,
  SessionBucket,
  TrackedAppId,
} from './types';

export interface OverlayIpcEndpoint {
  kind: 'unix' | 'tcp';
  path?: string;
  host?: string;
  port?: number;
}

export const DEFAULT_WINDOWS_IPC_PORT = 47891;

export function getDataDir(): string {
  const envDir = process.env.QUOTA_MEMES_HOME?.trim();
  if (envDir) return envDir;
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'quota-memes');
  }
  return path.join(os.homedir(), '.config', 'quota-memes');
}

export function getOverlaySocketPath(): string {
  if (process.env.QUOTA_MEMES_SOCKET?.trim()) {
    return process.env.QUOTA_MEMES_SOCKET.trim();
  }
  const runtimeDir = process.env.XDG_RUNTIME_DIR?.trim() || os.tmpdir();
  return path.join(runtimeDir, 'quota-memes.sock');
}

export function getOverlayIpcEndpoint(): OverlayIpcEndpoint {
  const envPort = process.env.QUOTA_MEMES_PORT?.trim();
  if (envPort && Number.isFinite(Number(envPort)) && Number(envPort) > 0) {
    return { kind: 'tcp', host: '127.0.0.1', port: Math.round(Number(envPort)) };
  }
  if (process.platform === 'win32') {
    return { kind: 'tcp', host: '127.0.0.1', port: DEFAULT_WINDOWS_IPC_PORT };
  }
  return { kind: 'unix', path: getOverlaySocketPath() };
}

export function createDefaultComponentsConfig(): ComponentVisibilityConfig {
  return {
    showCountBadge: true,
    showHoverRing: true,
    showFadedBase: true,
    showRainEffect: true,
    showQuickPopupAudio: true,
    showQuickPopupFall: true,
    showQuickPopupItems: true,
    showStudioActiveBar: true,
    showStudioQuotaCard: true,
    iconSizePx: 64,
    iconOpacity: 100,
  };
}

export function getOverlayPidPath(): string {
  const runtimeDir = process.env.XDG_RUNTIME_DIR?.trim() || os.tmpdir();
  return path.join(runtimeDir, 'quota-memes.pid');
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function createDefaultPluginConfig(): PluginConfig {
  return {
    selectedItemId: DEFAULT_SELECTED_ITEM_ID,
    currency: 'USD',
    vndRate: DEFAULT_VND_RATE,
    bundleThreshold: 10,
    audio: normalizeAudioBundles({
      muted: false,
      masterVolume: 70,
      enableUiTactile: true,
      enableProgressAndStamp: false,
      enableRainBounce: true,
      timbre: 'water',
    }),
    theme: 'light',
    language: 'vi',
    uiScale: 1,
    reducedFx: false,
    pricingLocked: false,
    offlineManualPricing: false,
    pricingSourceId: 'auto',
    pricingModels: cloneSnapshotModels(),
    lastPricingSyncAt: SNAPSHOT_UPDATED_AT,
    lastPricingSource: 'litellm-snapshot',
    modelOverrides: {},
    overlayAutoStart: true,
    alwaysShowIcon: false,
    inlineCardEnabled: false,
    includeSubagents: true,
    showCountBadge: true,
    fallDistancePx: 0,
    defaultIconAnchor: { relX: 0.93, relY: 0.88 },
    windowIconOffsets: {},
    hiddenIcons: {},
    components: createDefaultComponentsConfig(),
  };
}

export function createDefaultPluginState(): PluginState {
  return {
    accumulatedUSD: 0,
    sessionCount: 0,
    totalSpentUSD: 0,
    totalInputTokens: 0,
    totalCacheWriteTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    totalThinkingTokens: 0,
    cursors: {},
    pendingTurn: null,
    recentTurns: [],
    sessions: {},
    windowToSession: {},
    lastQuotaSnapshot: null,
    updatedAt: new Date().toISOString(),
  };
}

export function loadPluginConfig(dataDir: string = getDataDir()): PluginConfig {
  const defaults = createDefaultPluginConfig();
  const stored = readJsonSafe<Partial<PluginConfig>>(
    path.join(dataDir, 'config.json'),
  );
  if (!stored) return defaults;
  const mergedComponents: ComponentVisibilityConfig = {
    ...defaults.components,
    ...(stored.components ?? {}),
  };
  if (typeof stored.showCountBadge === 'boolean' && stored.components?.showCountBadge === undefined) {
    mergedComponents.showCountBadge = stored.showCountBadge;
  }

  const mergedPricingModels = (() => {
    if (!Array.isArray(stored.pricingModels) || stored.pricingModels.length === 0) {
      return defaults.pricingModels;
    }
    const storedById = new Map(stored.pricingModels.map((m) => [m.id, m]));
    const defaultsById = new Map(defaults.pricingModels.map((m) => [m.id, m]));
    // Put latest built-in 2026 flagships first (preserving user overrides or synced live rates)
    const mergedList = defaults.pricingModels.map((defModel) => {
      const existing = storedById.get(defModel.id);
      if (!existing) return { ...defModel };
      if (existing.isCustomOverride || existing.source !== 'litellm-snapshot') {
        return existing;
      }
      return { ...defModel };
    });
    // Preserve any user custom models or dynamically discovered live models
    for (const extra of stored.pricingModels) {
      if (!defaultsById.has(extra.id)) {
        mergedList.unshift(extra);
      }
    }
    return mergedList;
  })();

  const validSources = new Set(['auto', 'models-dev', 'openrouter', 'litellm']);

  const merged: PluginConfig = {
    ...defaults,
    ...stored,
    language: stored.language === 'en' ? 'en' : 'vi',
    alwaysShowIcon: Boolean(stored.alwaysShowIcon ?? defaults.alwaysShowIcon),
    offlineManualPricing: Boolean(stored.offlineManualPricing ?? defaults.offlineManualPricing),
    pricingSourceId:
      typeof stored.pricingSourceId === 'string' && validSources.has(stored.pricingSourceId)
        ? stored.pricingSourceId
        : 'auto',
    showCountBadge: mergedComponents.showCountBadge,
    components: mergedComponents,
    audio: normalizeAudioBundles({
      ...defaults.audio,
      ...(stored.audio ?? {}),
    }),
    pricingModels: mergedPricingModels,
    modelOverrides: stored.modelOverrides ?? {},
    defaultIconAnchor: stored.defaultIconAnchor ?? defaults.defaultIconAnchor,
    windowIconOffsets: stored.windowIconOffsets ?? {},
    hiddenIcons: stored.hiddenIcons ?? {},
  };

  // Auto-migrate removed legacy default item IDs (e.g., 'coffee') to 'pho-viet'
  const allItems = getAllCatalogItems(dataDir);
  if (!allItems.some((item) => item.id === merged.selectedItemId)) {
    merged.selectedItemId = DEFAULT_SELECTED_ITEM_ID;
  }

  return merged;
}

export function savePluginConfig(
  config: PluginConfig,
  dataDir: string = getDataDir(),
): void {
  atomicWriteJson(path.join(dataDir, 'config.json'), config);
}

export function loadPluginState(dataDir: string = getDataDir()): PluginState {
  const defaults = createDefaultPluginState();
  const stored = readJsonSafe<Partial<PluginState>>(
    path.join(dataDir, 'state.json'),
  );
  let merged: PluginState = stored
    ? {
        ...defaults,
        ...stored,
        cursors: stored.cursors ?? {},
        recentTurns: Array.isArray(stored.recentTurns) ? stored.recentTurns : [],
        sessions: stored.sessions ?? {},
        windowToSession: stored.windowToSession ?? {},
      }
    : defaults;

  // One-time safe migration from legacy agy PLUGIN_DATA state.json ONLY for the canonical user config dir
  if (
    !process.env.QUOTA_MEMES_HOME?.trim() &&
    path.resolve(dataDir) === path.resolve(getDataDir()) &&
    merged.totalSpentUSD === 0 &&
    Object.keys(merged.sessions).length === 0
  ) {
    const legacyStatePath = path.join(
      os.homedir(),
      '.gemini',
      'antigravity-cli',
      'plugin_data',
      'quota-memes',
      'state.json',
    );
    if (path.resolve(path.dirname(legacyStatePath)) !== path.resolve(dataDir)) {
      const legacy = readJsonSafe<Partial<PluginState>>(legacyStatePath);
      if (
        legacy &&
        ((legacy.totalSpentUSD ?? 0) > 0 ||
          Object.keys(legacy.sessions ?? {}).length > 0)
      ) {
        merged = {
          ...defaults,
          ...legacy,
          cursors: legacy.cursors ?? {},
          recentTurns: Array.isArray(legacy.recentTurns) ? legacy.recentTurns : [],
          sessions: legacy.sessions ?? {},
          windowToSession: legacy.windowToSession ?? {},
        };
        try {
          atomicWriteJson(path.join(dataDir, 'state.json'), merged);
        } catch {
          // ignore read-only migration failure
        }
      }
    }
  }

  return merged;
}

export function savePluginState(
  state: PluginState,
  dataDir: string = getDataDir(),
): void {
  atomicWriteJson(path.join(dataDir, 'state.json'), {
    ...state,
    updatedAt: new Date().toISOString(),
  });
}

export function getOrCreateSessionBucket(
  state: PluginState,
  sessionKey: string,
  meta: {
    appId?: TrackedAppId;
    label?: string;
    windowAddress?: string;
    lastModel?: string;
    provenanceLabel?: string;
  } = {},
): SessionBucket {
  const existing = state.sessions[sessionKey];
  if (existing) {
    if (meta.windowAddress) existing.windowAddress = meta.windowAddress;
    if (meta.appId && existing.appId === 'unknown') existing.appId = meta.appId;
    if (meta.label) existing.label = meta.label;
    if (meta.lastModel) existing.lastModel = meta.lastModel;
    if (meta.provenanceLabel) existing.provenanceLabel = meta.provenanceLabel;
    existing.updatedAt = new Date().toISOString();
    return existing;
  }

  const created: SessionBucket = {
    sessionKey,
    appId: meta.appId ?? 'antigravity-cli',
    label: meta.label ?? sessionKey,
    windowAddress: meta.windowAddress,
    accumulatedUSD: 0,
    sessionCount: 0,
    totalSpentUSD: 0,
    totalInputTokens: 0,
    totalCacheWriteTokens: 0,
    totalCacheReadTokens: 0,
    totalOutputTokens: 0,
    totalThinkingTokens: 0,
    lastModel: meta.lastModel ?? 'unknown-model',
    provenanceLabel: meta.provenanceLabel ?? 'Snapshot Chuẩn',
    updatedAt: new Date().toISOString(),
  };
  state.sessions[sessionKey] = created;
  return created;
}

export function loadCustomItemsFile(dataDir: string = getDataDir()): CatalogItem[] {
  const stored = readJsonSafe<unknown>(path.join(dataDir, 'custom-items.json'));
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (item): item is CatalogItem =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as CatalogItem).id === 'string' &&
      typeof (item as CatalogItem).name === 'string' &&
      typeof (item as CatalogItem).priceUSD === 'number',
  );
}

export function saveCustomItemsFile(
  items: CatalogItem[],
  dataDir: string = getDataDir(),
): void {
  atomicWriteJson(path.join(dataDir, 'custom-items.json'), items);
}

export function getAllCatalogItems(dataDir: string = getDataDir()): CatalogItem[] {
  return [...DEFAULT_ITEMS, ...loadCustomItemsFile(dataDir)];
}

export function getActiveCatalogItem(
  config: PluginConfig,
  dataDir: string = getDataDir(),
): CatalogItem {
  const all = getAllCatalogItems(dataDir);
  return (
    all.find((item) => item.id === config.selectedItemId) ??
    DEFAULT_ITEMS.find((item) => item.id === DEFAULT_SELECTED_ITEM_ID) ??
    DEFAULT_ITEMS[0]
  );
}

export function resetSingleSessionState(
  sessionKey: string,
  dataDir: string = getDataDir(),
): PluginState {
  const state = loadPluginState(dataDir);
  const target = state.sessions[sessionKey];
  if (target) {
    target.accumulatedUSD = 0;
    target.sessionCount = 0;
    target.totalSpentUSD = 0;
    target.totalInputTokens = 0;
    target.totalCacheWriteTokens = 0;
    target.totalCacheReadTokens = 0;
    target.totalOutputTokens = 0;
    target.totalThinkingTokens = 0;
    target.updatedAt = new Date().toISOString();
  }
  savePluginState(state, dataDir);
  return state;
}

export function resetSessionState(dataDir: string = getDataDir()): PluginState {
  const prev = loadPluginState(dataDir);
  const fresh: PluginState = {
    ...createDefaultPluginState(),
    cursors: prev.cursors,
    windowToSession: prev.windowToSession,
    lastQuotaSnapshot: prev.lastQuotaSnapshot,
  };
  savePluginState(fresh, dataDir);
  return fresh;
}

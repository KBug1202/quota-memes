import { DEFAULT_ITEMS } from '../data/defaultItems';
import { cloneSnapshotModels, SNAPSHOT_UPDATED_AT } from '../data/pricingSnapshot';
import { normalizeAudioBundles } from '../engine/soundBundles';
import type {
  DailyHistoryFile,
  PluginConfig,
  PluginState,
  UsageQuotaSnapshot,
} from '../engine/cliAdapters/types';
import {
  DEFAULT_VND_RATE,
  type CatalogItem,
  type PricingSyncResult,
} from '../types/models';

export interface StudioBootstrapData {
  config: PluginConfig;
  state: PluginState;
  customItems: CatalogItem[];
  overlayRunning: boolean;
  dailyHistory?: DailyHistoryFile;
}

export interface StudioBridgeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

type PendingResolver = {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
};

declare global {
  interface Window {
    __quotaStudioResolve?: (id: string, response: StudioBridgeResponse) => void;
    __quotaStudioExternalUpdate?: (patch: Partial<StudioBootstrapData>) => void;
    __quotaStudioCloseRequested?: () => void;
    ipc?: {
      postMessage: (message: string) => void;
    };
    webkit?: {
      messageHandlers?: {
        quotaBridge?: {
          postMessage: (msg: unknown) => void;
        };
      };
    };
  }
}

const pendingMap = new Map<string, PendingResolver>();
const externalListeners = new Set<(patch: Partial<StudioBootstrapData>) => void>();
const closeRequestListeners = new Set<() => void>();
let seq = 1;

if (typeof window !== 'undefined') {
  window.__quotaStudioResolve = (id: string, response: StudioBridgeResponse) => {
    const entry = pendingMap.get(id);
    if (!entry) return;
    pendingMap.delete(id);
    if (response.ok) {
      entry.resolve(response.data);
    } else {
      entry.reject(new Error(response.error || 'Studio bridge error'));
    }
  };
  window.__quotaStudioExternalUpdate = (patch: Partial<StudioBootstrapData>) => {
    for (const cb of externalListeners) {
      try {
        cb(patch);
      } catch {
        // ignore listener errors
      }
    }
  };
  window.__quotaStudioCloseRequested = () => {
    for (const cb of closeRequestListeners) {
      try {
        cb();
      } catch {
        // ignore listener errors
      }
    }
  };
}

export function subscribeStudioExternalUpdate(
  cb: (patch: Partial<StudioBootstrapData>) => void,
): () => void {
  externalListeners.add(cb);
  return () => {
    externalListeners.delete(cb);
  };
}

export function subscribeStudioCloseRequested(cb: () => void): () => void {
  closeRequestListeners.add(cb);
  return () => {
    closeRequestListeners.delete(cb);
  };
}

export function isNativeStudioBridgeAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    (typeof window.ipc?.postMessage === 'function' ||
      typeof window.webkit?.messageHandlers?.quotaBridge?.postMessage === 'function')
  );
}

export function invokeStudioBridge<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  if (!isNativeStudioBridgeAvailable()) {
    return fallbackBridgeCall<T>(action, payload);
  }

  return new Promise<T>((resolve, reject) => {
    const id = `req_${seq++}_${Date.now()}`;
    pendingMap.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
    });

    if (action !== 'pickCustomSound') {
      const timeoutMs =
        action === 'refreshQuota'
          ? 20_000
          : action === 'syncPricesNow' || action === 'recalculateCosts'
            ? 25_000
            : 10_000;
      window.setTimeout(() => {
        if (pendingMap.has(id)) {
          pendingMap.delete(id);
          reject(new Error(`Bridge timeout: ${action}`));
        }
      }, timeoutMs);
    }

    if (typeof window.ipc?.postMessage === 'function') {
      window.ipc.postMessage(JSON.stringify({ id, action, payload }));
    } else {
      window.webkit!.messageHandlers!.quotaBridge!.postMessage({
        id,
        action,
        payload,
      });
    }
  });
}

function createFallbackBootstrap(): StudioBootstrapData {
  const config: PluginConfig = {
    selectedItemId: DEFAULT_ITEMS.find((i) => i.id === 'pho-viet')?.id ?? DEFAULT_ITEMS[0].id,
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
    autoPricingSync: true,
    pricingSyncIntervalMinutes: 1440,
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
    quotaScope: 'per-session',
    rainScope: 'cli-window',
    summaryPeriod: 'month',
    studioCloseBehavior: 'ask',
    dailyResetOverlayAtMidnight: true,
    dailySummaryEnabled: true,
    dailySummaryHour: 22,
    dailySummaryMinute: 0,
    dailyRefreshIntervalMinutes: 60,
    tokenPollIntervalSeconds: 30,
    components: {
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
    },
  };
  const state: PluginState = {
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
    cliPools: {},
    activeDate: new Date().toISOString().slice(0, 10),
    windowToSession: {},
    lastQuotaSnapshot: null,
    updatedAt: new Date().toISOString(),
  };
  return {
    config,
    state,
    customItems: [],
    overlayRunning: false,
    dailyHistory: {
      version: 1,
      days: {},
    },
  };
}

async function fallbackBridgeCall<T>(
  action: string,
  payload: Record<string, unknown>,
): Promise<T> {
  if (action === 'getInitialData') {
    return createFallbackBootstrap() as T;
  }
  if (action === 'overlayStatus') {
    return { running: false } as T;
  }
  if (action === 'refreshQuota') {
    return { quota: null as UsageQuotaSnapshot | null } as T;
  }
  if (action === 'getDailyHistory') {
    const empty: DailyHistoryFile = { version: 1, days: {} };
    return {
      history: empty,
      today: new Date().toISOString().slice(0, 10),
    } as T;
  }
  if (action === 'recalculateCosts') {
    return {
      summary: {
        oldTotalSpentUSD: 0,
        newTotalSpentUSD: 0,
        oldDailyTotalUSD: 0,
        newDailyTotalUSD: 0,
        sessionsUpdated: 0,
        cliPoolsUpdated: 0,
        daysUpdated: 0,
        turnsUpdated: 0,
        syncedModelsCount: cloneSnapshotModels().length,
        itemCountBefore: 0,
        itemCountAfter: 0,
        itemName: DEFAULT_ITEMS[0].name,
      },
    } as T;
  }
  if (action === 'syncPricesNow') {
    const res: PricingSyncResult = {
      status: 'offline-fallback',
      models: cloneSnapshotModels(),
      diffs: [],
      syncedAt: new Date().toISOString(),
    };
    return {
      synced: false,
      result: res,
    } as T;
  }
  return payload as T;
}

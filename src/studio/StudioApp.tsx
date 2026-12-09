import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Check,
  CloudRain,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Lock,
  Moon,
  Package,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import { DailyHeatmapPanel } from '../components/daily/DailyHeatmapPanel';
import { CustomItemModal } from '../components/items/CustomItemModal';
import { ItemCatalogPanel } from '../components/items/ItemCatalogPanel';
import { getItemImagePath } from '../components/items/ItemSvgArt';
import { Badge, Button, Panel, Slider, Tabs, ToggleSwitch, type TabItem } from '../components/ui';
import { DEFAULT_ITEMS, DEFAULT_SELECTED_ITEM_ID } from '../data/defaultItems';
import { SNAPSHOT_MODELS } from '../data/pricingSnapshot';
import type {
  DailyHistoryFile,
  PluginConfig,
  PluginState,
  UsageQuotaSnapshot,
} from '../engine/cliAdapters/types';
import {
  applyManualPriceOverride,
  resetModelPriceOverride,
  syncModelPrices,
} from '../engine/priceRegistry';
import { computeLiveItemMetrics } from '../engine/accumulator';
import { resolveCliModelPricing } from '../engine/cliModelMapper';
import {
  aggregateDailyPeriod,
  getCurrentMonthKey,
  getCurrentYearKey,
  getTodayLocalDateKey,
  normalizeDailyHistory,
} from '../engine/dailyHistory';
import { calculateCostReceipt, formatMoney } from '../engine/pricingMath';
import { sharedSoundEngine } from '../engine/soundEngine';
import {
  BUILTIN_SOUND_BUNDLE_IDS,
  createCustomSoundBundle,
  normalizeAudioBundles,
  resolveActiveSoundBundle,
} from '../engine/soundBundles';
import {
  STUDIO_STRINGS,
  buildAiCustomizePrompt,
  getLocalizedItemName,
} from '../i18n/translations';
import type {
  AudioSettings,
  BuiltInSoundBundleId,
  CatalogItem,
  ComponentVisibilityConfig,
  CustomSoundSlot,
  LanguageCode,
  ModelPricing,
  PricingRegistryId,
  SoundBundle,
  SoundBundleFallback,
  SoundChannel,
  UiScale,
} from '../types/models';
import {
  invokeStudioBridge,
  isNativeStudioBridgeAvailable,
  subscribeStudioCloseRequested,
  subscribeStudioExternalUpdate,
  type StudioBootstrapData,
} from './bridge';

type StudioTabId = 'items' | 'audio' | 'display' | 'customize' | 'sessions' | 'daily' | 'policy';

function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function StudioApp() {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<StudioTabId>('items');
  const [config, setConfig] = useState<PluginConfig | null>(null);
  const [sessionState, setSessionState] = useState<PluginState | null>(null);
  const [dailyHistory, setDailyHistory] = useState<DailyHistoryFile>({
    version: 1,
    days: {},
  });
  const [customItems, setCustomItems] = useState<CatalogItem[]>([]);
  const [overlayRunning, setOverlayRunning] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('gemini-4-neon');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [rememberCloseChoice, setRememberCloseChoice] = useState(false);
  const [isSyncingPrices, setIsSyncingPrices] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [isRefreshingDaily, setIsRefreshingDaily] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [overrideIn, setOverrideIn] = useState('');
  const [overrideCacheWrite, setOverrideCacheWrite] = useState('');
  const [overrideCacheRead, setOverrideCacheRead] = useState('');
  const [overrideOut, setOverrideOut] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newBundleName, setNewBundleName] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const inFlightSaveRef = useRef(false);
  const queuedConfigRef = useRef<PluginConfig | null>(null);
  const lastLocalSaveAtRef = useRef(0);
  const configRef = useRef<PluginConfig | null>(null);
  const dailyFetchSeqRef = useRef(0);
  const prevTabRef = useRef<StudioTabId>(activeTab);
  configRef.current = config;

  const loadAll = useCallback(async () => {
    try {
      const data = await invokeStudioBridge<StudioBootstrapData>('getInitialData');
      setConfig(data.config);
      setSessionState(data.state);
      if (data.dailyHistory) {
        setDailyHistory(normalizeDailyHistory(data.dailyHistory));
      }
      setCustomItems(data.customItems);
      setOverlayRunning(data.overlayRunning);
      sharedSoundEngine.updateSettings(data.config.audio);
      if (data.config.pricingModels.length > 0) {
        const first = data.config.pricingModels[0];
        setSelectedModelId((prev) =>
          data.config.pricingModels.some((m) => m.id === prev) ? prev : first.id,
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const handleRefreshDaily = useCallback(async () => {
    const seq = ++dailyFetchSeqRef.current;
    setIsRefreshingDaily(true);
    try {
      const res = await invokeStudioBridge<{ history?: unknown } | DailyHistoryFile>(
        'getDailyHistory',
      );
      const raw =
        res && typeof res === 'object' && 'history' in res && res.history !== undefined
          ? res.history
          : res;
      if (raw && seq === dailyFetchSeqRef.current) {
        setDailyHistory(normalizeDailyHistory(raw));
      }
    } finally {
      setIsRefreshingDaily(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (activeTab === 'daily' && prev !== 'daily') {
      void handleRefreshDaily();
    }
  }, [activeTab, handleRefreshDaily]);

  useEffect(() => {
    return subscribeStudioExternalUpdate((patch) => {
      if (typeof patch.overlayRunning === 'boolean') {
        setOverlayRunning(patch.overlayRunning);
      }
      if (patch.state) {
        setSessionState(patch.state);
      }
      if (patch.dailyHistory) {
        dailyFetchSeqRef.current += 1;
        setDailyHistory(normalizeDailyHistory(patch.dailyHistory));
      }
      if (Array.isArray(patch.customItems)) {
        setCustomItems(patch.customItems);
      }
      if (
        patch.config &&
        !inFlightSaveRef.current &&
        Date.now() - lastLocalSaveAtRef.current > 350
      ) {
        const incoming = patch.config;
        setConfig((prev) => {
          const nextAudio = incoming.audio
            ? normalizeAudioBundles(incoming.audio)
            : prev?.audio;
          if (nextAudio) {
            sharedSoundEngine.updateSettings(nextAudio);
          }
          if (!prev) {
            return nextAudio ? { ...incoming, audio: nextAudio } : incoming;
          }
          return {
            ...prev,
            ...incoming,
            audio: nextAudio ?? prev.audio,
            components: {
              ...prev.components,
              ...(incoming.components ?? {}),
            },
          };
        });
      }
    });
  }, []);

  useEffect(() => {
    if (!config) return;
    const root = document.documentElement;
    if (config.theme === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else {
      root.removeAttribute('data-theme');
    }
    root.style.setProperty('--ui-scale', String(config.uiScale));
    if (config.reducedFx) {
      root.classList.add('reduced-fx');
    } else {
      root.classList.remove('reduced-fx');
    }
  }, [config]);

  const executeCloseStudioOnly = useCallback(async () => {
    setCloseModalOpen(false);
    void invokeStudioBridge('closeStudio').catch(() => {
      if (typeof window !== 'undefined') window.close();
    });
  }, []);

  const executeQuitAll = useCallback(async () => {
    setCloseModalOpen(false);
    void invokeStudioBridge('quitAll').catch(() => {
      if (typeof window !== 'undefined') window.close();
    });
  }, []);

  const handleCloseWindow = useCallback(() => {
    if (!overlayRunning) {
      void executeCloseStudioOnly();
      return;
    }
    const behavior = configRef.current?.studioCloseBehavior ?? 'ask';
    if (behavior === 'studio') {
      void executeCloseStudioOnly();
    } else if (behavior === 'all') {
      void executeQuitAll();
    } else {
      setRememberCloseChoice(false);
      setCloseModalOpen(true);
    }
  }, [overlayRunning, executeCloseStudioOnly, executeQuitAll]);

  useEffect(() => {
    return subscribeStudioCloseRequested(() => {
      handleCloseWindow();
    });
  }, [handleCloseWindow]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (closeModalOpen) {
          e.preventDefault();
          setCloseModalOpen(false);
          return;
        }
        if (!customModalOpen) {
          const target = e.target as HTMLInputElement | null;
          if (
            target &&
            target.dataset?.clearOnEscape === 'true' &&
            typeof target.value === 'string' &&
            target.value.length > 0
          ) {
            return;
          }
          e.preventDefault();
          handleCloseWindow();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeModalOpen, customModalOpen, handleCloseWindow]);

  const persistConfig = useCallback(async (next: PluginConfig) => {
    setConfig(next);
    sharedSoundEngine.updateSettings(next.audio);
    lastLocalSaveAtRef.current = Date.now();
    if (inFlightSaveRef.current) {
      queuedConfigRef.current = next;
      return;
    }
    inFlightSaveRef.current = true;
    let current: PluginConfig | null = next;
    try {
      while (current) {
        queuedConfigRef.current = null;
        try {
          await invokeStudioBridge('saveConfig', { config: current });
        } catch {
          // Standalone fallback
        }
        lastLocalSaveAtRef.current = Date.now();
        current = queuedConfigRef.current;
      }
    } finally {
      inFlightSaveRef.current = false;
    }
  }, []);

  const handlePatchConfig = useCallback(
    (patch: Partial<PluginConfig>) => {
      const current = configRef.current;
      if (!current) return;
      void persistConfig({ ...current, ...patch });
    },
    [persistConfig],
  );

  const updateAudio = useCallback(
    (patch: Partial<AudioSettings>) => {
      if (!config) return;
      void persistConfig({
        ...config,
        audio: normalizeAudioBundles({ ...config.audio, ...patch }),
      });
    },
    [config, persistConfig],
  );

  const updateComponents = useCallback(
    (patch: Partial<ComponentVisibilityConfig>) => {
      if (!config) return;
      const nextComps: ComponentVisibilityConfig = {
        ...config.components,
        ...patch,
      };
      void persistConfig({
        ...config,
        showCountBadge: nextComps.showCountBadge,
        components: nextComps,
      });
    },
    [config, persistConfig],
  );

  const playUiClick = useCallback(() => {
    sharedSoundEngine.playUiTactile();
  }, []);

  const lang: LanguageCode = config?.language === 'en' ? 'en' : 'vi';
  const t = STUDIO_STRINGS[lang];

  const activeItem = useMemo<CatalogItem>(() => {
    const all = [...customItems, ...DEFAULT_ITEMS];
    const id = config?.selectedItemId ?? DEFAULT_SELECTED_ITEM_ID;
    return (
      all.find((i) => i.id === id) ??
      DEFAULT_ITEMS.find((i) => i.id === DEFAULT_SELECTED_ITEM_ID) ??
      DEFAULT_ITEMS[0]
    );
  }, [config?.selectedItemId, customItems]);

  const selectedModel = useMemo<ModelPricing>(() => {
    const models = config?.pricingModels ?? SNAPSHOT_MODELS;
    return (
      models.find((m) => m.id === selectedModelId) ?? models[0] ?? SNAPSHOT_MODELS[0]
    );
  }, [config?.pricingModels, selectedModelId]);

  useEffect(() => {
    setOverrideIn(String(selectedModel.priceIn));
    setOverrideCacheWrite(String(selectedModel.priceCacheWrite));
    setOverrideCacheRead(String(selectedModel.priceCacheRead));
    setOverrideOut(String(selectedModel.priceOut));
  }, [
    selectedModel.id,
    selectedModel.priceIn,
    selectedModel.priceCacheWrite,
    selectedModel.priceCacheRead,
    selectedModel.priceOut,
  ]);

  const handleSelectItem = useCallback(
    (item: CatalogItem) => {
      if (!config) return;
      void persistConfig({ ...config, selectedItemId: item.id });
    },
    [config, persistConfig],
  );

  const handleSaveCustomItem = useCallback(
    async (item: CatalogItem): Promise<{ error?: string }> => {
      const next = [item, ...customItems.filter((c) => c.id !== item.id)];
      setCustomItems(next);
      try {
        await invokeStudioBridge('saveCustomItems', { items: next });
        if (config) {
          await persistConfig({ ...config, selectedItemId: item.id });
        }
        return {};
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'Save error' };
      }
    },
    [config, customItems, persistConfig],
  );

  const handleDeleteCustomItem = useCallback(
    async (id: string) => {
      const next = customItems.filter((c) => c.id !== id);
      setCustomItems(next);
      await invokeStudioBridge('saveCustomItems', { items: next });
      if (config && config.selectedItemId === id) {
        await persistConfig({ ...config, selectedItemId: DEFAULT_SELECTED_ITEM_ID });
      }
    },
    [config, customItems, persistConfig],
  );

  const handleResetSession = useCallback(async () => {
    playUiClick();
    const next = await invokeStudioBridge<PluginState>('resetSession');
    if (next) setSessionState(next);
  }, [playUiClick]);

  const handleToggleOverlay = useCallback(async () => {
    playUiClick();
    if (overlayRunning) {
      await invokeStudioBridge('overlayStop');
      setOverlayRunning(false);
    } else {
      const res = await invokeStudioBridge<{ running: boolean }>('overlayStart');
      setOverlayRunning(Boolean(res?.running ?? true));
    }
  }, [overlayRunning, playUiClick]);

  const handleTestRain = useCallback(async () => {
    playUiClick();
    await invokeStudioBridge('testRain', { spawnCount: 3 });
  }, [playUiClick]);

  const handleRefreshQuota = useCallback(async () => {
    playUiClick();
    const res = await invokeStudioBridge<{ quota: UsageQuotaSnapshot | null }>(
      'refreshQuota',
    );
    if (res?.quota && sessionState) {
      setSessionState({ ...sessionState, lastQuotaSnapshot: res.quota });
    }
  }, [playUiClick, sessionState]);

  const handleRecalculateCosts = useCallback(async () => {
    if (!config) return;
    setIsRecalculating(true);
    try {
      const res = await invokeStudioBridge<{
        summary?: {
          oldTotalSpentUSD?: number;
          newTotalSpentUSD?: number;
          daysUpdated?: number;
        };
        config?: PluginConfig;
        state?: PluginState;
        dailyHistory?: DailyHistoryFile;
      }>('recalculateCosts', { syncPrices: false, scanTranscripts: true });

      if (res?.config) {
        setConfig(res.config);
      }
      if (res?.state) {
        setSessionState(res.state);
      }
      if (res?.dailyHistory) {
        dailyFetchSeqRef.current += 1;
        setDailyHistory(normalizeDailyHistory(res.dailyHistory));
      }
      const oldUsd = res?.summary?.oldTotalSpentUSD ?? sessionState?.totalSpentUSD ?? 0;
      const newUsd = res?.summary?.newTotalSpentUSD ?? res?.state?.totalSpentUSD ?? oldUsd;
      const days = res?.summary?.daysUpdated ?? Object.keys(dailyHistory.days).length;
      setSyncStatusMsg(
        t.recalculatedMsg(
          formatMoney(oldUsd, config.currency, config.vndRate),
          formatMoney(newUsd, config.currency, config.vndRate),
          days,
        ),
      );
    } finally {
      setIsRecalculating(false);
    }
  }, [config, dailyHistory.days, sessionState?.totalSpentUSD, t]);

  const handleSyncPrices = useCallback(async () => {
    if (!config) return;
    if (config.offlineManualPricing) {
      setSyncStatusMsg(t.syncOfflineModeMsg);
      return;
    }
    setIsSyncingPrices(true);
    setSyncStatusMsg(null);
    try {
      if (isNativeStudioBridgeAvailable()) {
        const rpcRes = await invokeStudioBridge<{
          synced?: boolean;
          result?: {
            status?: string;
            diffs?: unknown[];
            addedModels?: unknown[];
            sourceUsed?: string;
            errorMessage?: string;
          } | null;
          config?: PluginConfig;
          state?: PluginState;
          dailyHistory?: DailyHistoryFile;
        }>('syncPricesNow', { recalculate: true });

        if (rpcRes?.config) {
          setConfig(rpcRes.config);
        }
        if (rpcRes?.state) {
          setSessionState(rpcRes.state);
        }
        if (rpcRes?.dailyHistory) {
          dailyFetchSeqRef.current += 1;
          setDailyHistory(normalizeDailyHistory(rpcRes.dailyHistory));
        }

        const r = rpcRes?.result;
        if (!r || r.status === 'offline-fallback') {
          setSyncStatusMsg(t.syncFallbackMsg);
        } else if (r.status === 'locked') {
          setSyncStatusMsg(
            r.errorMessage === 'offline-manual-mode' ? t.syncOfflineModeMsg : t.syncLockedMsg,
          );
        } else {
          const srcUsed = r.sourceUsed ?? 'models-dev';
          const addedCount = Array.isArray(r.addedModels) ? r.addedModels.length : 0;
          const diffCount = Array.isArray(r.diffs) ? r.diffs.length : 0;
          const srcLabel =
            srcUsed === 'models-dev'
              ? 'models.dev'
              : srcUsed === 'litellm-live'
                ? 'LiteLLM GitHub'
                : 'OpenRouter';
          setSyncStatusMsg(
            addedCount > 0 || diffCount > 0
              ? t.syncDoneMultiMsg(srcLabel, addedCount, diffCount)
              : `${t.syncDoneSameMsg} (${srcLabel})`,
          );
        }
        return;
      }

      const res = await syncModelPrices(config.pricingModels, {
        locked: config.pricingLocked,
        offlineOnly: config.offlineManualPricing,
        source: config.pricingSourceId ?? 'auto',
        discoverNew: true,
        applyImmediately: true,
      });
      if (res.status === 'locked') {
        setSyncStatusMsg(
          res.errorMessage === 'offline-manual-mode'
            ? t.syncOfflineModeMsg
            : t.syncLockedMsg,
        );
      } else if (res.status === 'synced') {
        const srcUsed = res.sourceUsed ?? 'models-dev';
        await persistConfig({
          ...config,
          pricingModels: res.models,
          lastPricingSyncAt: res.syncedAt,
          lastPricingSource: srcUsed,
        });
        const addedCount = res.addedModels?.length ?? 0;
        const srcLabel =
          srcUsed === 'models-dev'
            ? 'models.dev'
            : srcUsed === 'litellm-live'
              ? 'LiteLLM GitHub'
              : 'OpenRouter';
        setSyncStatusMsg(
          addedCount > 0 || res.diffs.length > 0
            ? t.syncDoneMultiMsg(srcLabel, addedCount, res.diffs.length)
            : `${t.syncDoneSameMsg} (${srcLabel})`,
        );
      } else {
        setSyncStatusMsg(t.syncFallbackMsg);
      }
    } finally {
      setIsSyncingPrices(false);
    }
  }, [config, persistConfig, t]);

  const handleApplyManualOverride = useCallback(() => {
    if (!config) return;
    const pIn = Number(overrideIn);
    const pCw = Number(overrideCacheWrite);
    const pCr = Number(overrideCacheRead);
    const pOut = Number(overrideOut);
    if (
      !Number.isFinite(pIn) ||
      pIn < 0 ||
      !Number.isFinite(pCw) ||
      pCw < 0 ||
      !Number.isFinite(pCr) ||
      pCr < 0 ||
      !Number.isFinite(pOut) ||
      pOut < 0
    ) {
      return;
    }
    const updated = applyManualPriceOverride(selectedModel, {
      priceIn: pIn,
      priceCacheWrite: pCw,
      priceCacheRead: pCr,
      priceOut: pOut,
    });
    const nextModels = config.pricingModels.map((m) =>
      m.id === selectedModel.id ? updated : m,
    );
    void persistConfig({ ...config, pricingModels: nextModels }).then(() => {
      if (isNativeStudioBridgeAvailable()) {
        void handleRecalculateCosts();
      }
    });
    setSyncStatusMsg(t.savedCustomPriceMsg(selectedModel.name));
  }, [
    config,
    handleRecalculateCosts,
    overrideIn,
    overrideCacheWrite,
    overrideCacheRead,
    overrideOut,
    persistConfig,
    selectedModel,
    t,
  ]);

  const handleResetManualOverride = useCallback(() => {
    if (!config) return;
    const nextModels = resetModelPriceOverride(
      selectedModel.id,
      SNAPSHOT_MODELS,
      config.pricingModels,
    );
    void persistConfig({ ...config, pricingModels: nextModels }).then(() => {
      if (isNativeStudioBridgeAvailable()) {
        void handleRecalculateCosts();
      }
    });
    setSyncStatusMsg(t.restoredPriceMsg(selectedModel.name));
  }, [config, handleRecalculateCosts, persistConfig, selectedModel.id, selectedModel.name, t]);

  const handleAddCustomModel = useCallback(() => {
    if (!config) return;
    const cleanName = newModelName.trim();
    if (!cleanName) return;
    const slug = `custom-${cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || Date.now()}`;
    const pIn = Math.max(0, Number(overrideIn) || 0);
    const pCw = Math.max(0, Number(overrideCacheWrite) || 0);
    const pCr = Math.max(0, Number(overrideCacheRead) || 0);
    const pOut = Math.max(0, Number(overrideOut) || 0);
    const customModel: ModelPricing = {
      id: slug,
      name: cleanName,
      provider: 'Custom',
      priceIn: pIn,
      priceCacheWrite: pCw,
      priceCacheRead: pCr,
      priceOut: pOut,
      contextWindow: 200_000,
      source: 'custom',
      updatedAt: new Date().toISOString(),
      officialPricingUrl: '',
      isCustomOverride: true,
    };
    const nextModels = [
      customModel,
      ...config.pricingModels.filter((m) => m.id !== slug),
    ];
    void persistConfig({ ...config, pricingModels: nextModels });
    setSelectedModelId(slug);
    setNewModelName('');
    setSyncStatusMsg(t.addedCustomModelMsg(cleanName));
  }, [
    config,
    newModelName,
    overrideIn,
    overrideCacheWrite,
    overrideCacheRead,
    overrideOut,
    persistConfig,
    t,
  ]);

  const handlePickCustomSound = useCallback(
    async (slot: CustomSoundSlot) => {
      if (!config) return;
      playUiClick();
      const normalized = normalizeAudioBundles(config.audio);
      const bundleId = normalized.activeBundleId ?? 'water';
      const res = await invokeStudioBridge<{
        canceled?: boolean;
        path?: string;
        name?: string;
      }>('pickCustomSound', { slot, bundleId });
      if (res && !res.canceled && res.path) {
        const bundles = { ...(normalized.soundBundles ?? {}) };
        const cur = bundles[bundleId];
        if (cur) {
          bundles[bundleId] = {
            ...cur,
            customFiles: { ...cur.customFiles, [slot]: res.path },
            customFileNames: { ...cur.customFileNames, [slot]: res.name ?? res.path },
          };
          setConfig({
            ...config,
            audio: normalizeAudioBundles({ ...normalized, soundBundles: bundles }),
          });
        }
      }
    },
    [config, playUiClick],
  );

  const handleClearCustomSound = useCallback(
    async (slot: CustomSoundSlot) => {
      if (!config) return;
      playUiClick();
      const normalized = normalizeAudioBundles(config.audio);
      const bundleId = normalized.activeBundleId ?? 'water';
      await invokeStudioBridge('clearCustomSound', { slot, bundleId });
      const bundles = { ...(normalized.soundBundles ?? {}) };
      const cur = bundles[bundleId];
      if (cur) {
        const nextFiles = { ...cur.customFiles };
        const nextNames = { ...cur.customFileNames };
        delete nextFiles[slot];
        delete nextNames[slot];
        bundles[bundleId] = {
          ...cur,
          customFiles: nextFiles,
          customFileNames: nextNames,
        };
        setConfig({
          ...config,
          audio: normalizeAudioBundles({ ...normalized, soundBundles: bundles }),
        });
      }
    },
    [config, playUiClick],
  );

  const handlePlaySample = useCallback((kind: CustomSoundSlot | 'bundle') => {
    void invokeStudioBridge('playSound', { kind }).catch(() => {
      if (kind === 'bundle') sharedSoundEngine.playPreviewSequence();
      else if (kind === 'ui') sharedSoundEngine.playUiTactile();
      else if (kind === 'progress') sharedSoundEngine.playProgressFill(0.65);
      else if (kind === 'bounce') sharedSoundEngine.playRainBounce(1);
      else sharedSoundEngine.playStampDing();
    });
  }, []);

  const handleSelectSoundBundle = useCallback(
    (bundleId: string) => {
      if (!config) return;
      const normalized = normalizeAudioBundles({
        ...config.audio,
        activeBundleId: bundleId,
      });
      void persistConfig({ ...config, audio: normalized }).then(() => {
        handlePlaySample('stamp');
      });
    },
    [config, handlePlaySample, persistConfig],
  );

  const handleCreateSoundBundle = useCallback(() => {
    if (!config) return;
    const clean = newBundleName.trim();
    if (!clean) return;
    const normalized = normalizeAudioBundles(config.audio);
    const created = createCustomSoundBundle(clean, 'silent');
    const nextBundles: Record<string, SoundBundle> = {
      ...(normalized.soundBundles ?? {}),
      [created.id]: created,
    };
    setNewBundleName('');
    void persistConfig({
      ...config,
      audio: normalizeAudioBundles({
        ...normalized,
        activeBundleId: created.id,
        soundBundles: nextBundles,
      }),
    });
  }, [config, newBundleName, persistConfig]);

  const handleDeleteSoundBundle = useCallback(
    async (bundleId: string) => {
      if (!config) return;
      const normalized = normalizeAudioBundles(config.audio);
      const nextBundles = { ...(normalized.soundBundles ?? {}) };
      if (!nextBundles[bundleId]?.isCustom) return;
      delete nextBundles[bundleId];
      await invokeStudioBridge('deleteSoundBundle', { bundleId }).catch(() => {});
      const nextActive =
        normalized.activeBundleId === bundleId ? 'water' : normalized.activeBundleId;
      void persistConfig({
        ...config,
        audio: normalizeAudioBundles({
          ...normalized,
          activeBundleId: nextActive,
          soundBundles: nextBundles,
        }),
      });
    },
    [config, persistConfig],
  );

  const handleChangeBundleFallback = useCallback(
    (fallback: SoundBundleFallback) => {
      if (!config) return;
      const normalized = normalizeAudioBundles(config.audio);
      const activeId = normalized.activeBundleId ?? 'water';
      const cur = normalized.soundBundles?.[activeId];
      if (!cur || !cur.isCustom) return;
      const nextBundles = {
        ...(normalized.soundBundles ?? {}),
        [activeId]: { ...cur, baseStyle: fallback },
      };
      void persistConfig({
        ...config,
        audio: normalizeAudioBundles({ ...normalized, soundBundles: nextBundles }),
      });
    },
    [config, persistConfig],
  );

  const aiPromptText = useMemo(
    () => buildAiCustomizePrompt(lang, config),
    [lang, config],
  );

  const handleToggleHideIcon = useCallback(
    (key: string, label: string) => {
      if (!config) return;
      playUiClick();
      const nextHidden = { ...(config.hiddenIcons ?? {}) };
      if (key in nextHidden) {
        delete nextHidden[key];
      } else {
        nextHidden[key] = label;
      }
      void persistConfig({ ...config, hiddenIcons: nextHidden });
    },
    [config, persistConfig, playUiClick],
  );

  const handleRestoreIcon = useCallback(
    (key: string) => {
      if (!config) return;
      playUiClick();
      const nextHidden = { ...(config.hiddenIcons ?? {}) };
      delete nextHidden[key];
      void persistConfig({ ...config, hiddenIcons: nextHidden });
    },
    [config, persistConfig, playUiClick],
  );

  const handleRestoreAllIcons = useCallback(() => {
    if (!config) return;
    playUiClick();
    void persistConfig({ ...config, hiddenIcons: {} });
  }, [config, persistConfig, playUiClick]);

  const handleCopyPrompt = useCallback(async () => {
    playUiClick();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(aiPromptText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = aiPromptText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }, [aiPromptText, playUiClick]);

  if (loading || !config || !sessionState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-stage-deep)] text-[var(--text-on-stage)]">
        <span className="font-display text-base font-bold">{t.loading}</span>
      </div>
    );
  }

  const activeSessions = Object.values(sessionState.sessions ?? {}).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const activeCliPools = Object.values(sessionState.cliPools ?? {}).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const isPooledQuotaView = config.quotaScope === 'per-cli';
  const currentRainScope = config.rainScope ?? 'cli-window';
  const displayedSessionRows = isPooledQuotaView ? activeCliPools : activeSessions;
  const quotaBuckets = sessionState.lastQuotaSnapshot?.buckets ?? [];
  const activeImgSrc =
    activeItem.stampDataUrl ||
    activeItem.imagePath ||
    getItemImagePath(activeItem.svgId);
  const activeItemLabel = getLocalizedItemName(activeItem, lang);

  const normalizedAudio = normalizeAudioBundles(config.audio);
  const activeBundle = resolveActiveSoundBundle(normalizedAudio);
  const allSoundBundles: SoundBundle[] = [
    ...BUILTIN_SOUND_BUNDLE_IDS.map((id) => normalizedAudio.soundBundles![id]).filter(Boolean),
    ...Object.values(normalizedAudio.soundBundles ?? {}).filter((b) => b.isCustom),
  ];

  const styleLabels: Record<BuiltInSoundBundleId, string> = {
    water: t.timbreWater,
    'wood-paper': t.timbreWood,
    'arcade-8bit': t.timbre8bit,
    minimal: t.timbreMinimal,
  };

  const getBundleDisplayName = (b: SoundBundle): string => {
    if (!b.isCustom && b.id in styleLabels) {
      return styleLabels[b.id as BuiltInSoundBundleId];
    }
    return b.name;
  };

  const soundSlots: Array<{ slot: SoundChannel; label: string }> = [
    { slot: 'ui', label: t.slotUi },
    { slot: 'progress', label: t.slotProgress },
    { slot: 'stamp', label: t.slotStamp },
    { slot: 'bounce', label: t.slotBounce },
  ];

  const hiddenIconEntries = Object.entries(config.hiddenIcons ?? {});
  const activeSummaryPeriod = config.summaryPeriod ?? 'month';
  const summaryBadgeRecord =
    activeSummaryPeriod === 'day'
      ? dailyHistory.days[getTodayLocalDateKey()]
      : activeSummaryPeriod === 'year'
        ? aggregateDailyPeriod(dailyHistory.days, getCurrentYearKey())
        : aggregateDailyPeriod(dailyHistory.days, getCurrentMonthKey());
  const todayDailyCostLabel =
    summaryBadgeRecord && summaryBadgeRecord.totalCostUSD > 0
      ? formatMoney(summaryBadgeRecord.totalCostUSD, config.currency, config.vndRate)
      : null;

  const navTabs: TabItem<StudioTabId>[] = [
    {
      id: 'items',
      label: t.tabItems,
      icon: <Package size={14} strokeWidth={2.2} />,
      testId: 'studio-tab-items',
    },
    {
      id: 'daily',
      label: t.tabDaily,
      icon: <CalendarDays size={14} strokeWidth={2.3} />,
      accent: 'jade',
      testId: 'studio-tab-daily',
      badge: (
        <span className="rounded-md border border-current/25 px-1.5 py-0.5 tabular-nums font-mono-num text-[10px] font-extrabold leading-none">
          {todayDailyCostLabel ?? t.dailyQuickBadge}
        </span>
      ),
    },
    { id: 'audio', label: t.tabAudio, icon: <Volume2 size={14} strokeWidth={2.2} /> },
    { id: 'display', label: t.tabDisplay, icon: <Sliders size={14} strokeWidth={2.2} /> },
    { id: 'customize', label: t.tabCustomize, icon: <Wand2 size={14} strokeWidth={2.2} /> },
    {
      id: 'sessions',
      label: t.tabSessions,
      icon: <Activity size={14} strokeWidth={2.2} />,
      badge:
        activeSessions.length > 0 ? (
          <span className="tabular-nums font-mono-num text-[10px] font-extrabold">
            {activeSessions.length}
          </span>
        ) : undefined,
    },
    { id: 'policy', label: t.tabPolicy, icon: <ShieldCheck size={14} strokeWidth={2.2} /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-stage-deep)] text-[var(--ink-primary)]">
      {/* Sticky Compact Header — Close (X) ALWAYS pinned at top-right */}
      <header className="sticky top-0 z-30 border-b-2 border-[var(--border-gold)] bg-[var(--bg-stage-surface)] px-4 py-2.5">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          {/* Left: Brand + Overlay toggle */}
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={activeImgSrc}
              alt={activeItemLabel}
              className="h-7 w-7 shrink-0 object-contain"
              draggable={false}
            />
            <span className="truncate font-display text-sm font-extrabold tracking-wide text-[var(--text-on-stage)]">
              {t.brandTitle}
            </span>
            <Button
              variant={overlayRunning ? 'jade' : 'paper'}
              size="sm"
              onClick={() => void handleToggleOverlay()}
              icon={<Power size={13} strokeWidth={2.3} />}
              className="!px-2.5 !py-1 text-[11px]"
              data-testid="studio-overlay-toggle"
            >
              {overlayRunning ? t.overlayOn : t.overlayOff}
            </Button>
            <Button
              variant={activeTab === 'daily' ? 'gold' : 'jade'}
              size="sm"
              onClick={() => {
                playUiClick();
                setActiveTab('daily');
              }}
              icon={<CalendarDays size={13} strokeWidth={2.3} />}
              className="!px-2.5 !py-1 text-[11px]"
              title={t.dailyQuickOpenTitle}
              data-testid="studio-header-daily-btn"
            >
              {t.tabDaily}
            </Button>
          </div>

          {/* Right: Language VI/EN + Currency + Mute + Theme + Fixed Top-Right Close Button */}
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="paper"
              size="sm"
              onClick={() => {
                playUiClick();
                void persistConfig({
                  ...config,
                  language: lang === 'vi' ? 'en' : 'vi',
                });
              }}
              icon={<Globe size={13} strokeWidth={2.2} />}
              className="!px-2 !py-1 text-[11px] font-mono-num uppercase"
              title={t.langTitle}
              data-testid="studio-lang-toggle"
            >
              {lang.toUpperCase()}
            </Button>

            <Button
              variant="paper"
              size="sm"
              onClick={() => {
                playUiClick();
                void persistConfig({
                  ...config,
                  currency: config.currency === 'USD' ? 'VND' : 'USD',
                });
              }}
              icon={<Coins size={13} strokeWidth={2.2} />}
              className="!px-2 !py-1 text-[11px] font-mono-num"
              title={t.currencyTitle}
            >
              {config.currency}
            </Button>

            <Button
              variant={config.audio.muted ? 'vermilion' : 'paper'}
              size="sm"
              onClick={() => {
                playUiClick();
                updateAudio({ muted: !config.audio.muted });
              }}
              aria-label={config.audio.muted ? t.unmuteTitle : t.muteTitle}
              title={config.audio.muted ? t.unmuteTitle : t.muteTitle}
              className="!px-2 !py-1"
              icon={
                config.audio.muted ? (
                  <VolumeX size={14} strokeWidth={2.2} />
                ) : (
                  <Volume2 size={14} strokeWidth={2.2} />
                )
              }
            />

            <Button
              variant="paper"
              size="sm"
              onClick={() => {
                playUiClick();
                void persistConfig({
                  ...config,
                  theme: config.theme === 'dark' ? 'light' : 'dark',
                });
              }}
              aria-label={t.themeTitle}
              title={t.themeTitle}
              data-testid="studio-theme-toggle"
              className="!px-2 !py-1"
              icon={
                config.theme === 'dark' ? (
                  <Sun size={14} strokeWidth={2.2} />
                ) : (
                  <Moon size={14} strokeWidth={2.2} />
                )
              }
            />

            <button
              type="button"
              onClick={handleCloseWindow}
              aria-label={t.closeTitle}
              title={t.closeTitle}
              data-testid="studio-close-btn"
              className="ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-[#241C14] bg-[var(--vermilion-paper)] text-[var(--vermilion-ink)] transition-colors hover:bg-[var(--vermilion-fill)] hover:text-[#FFFCF5]"
            >
              <X size={16} strokeWidth={2.6} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Compact 7-Tab Content */}
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-3 px-4 py-3">
        <Tabs
          tabs={navTabs}
          activeId={activeTab}
          onChange={(tab) => {
            playUiClick();
            setActiveTab(tab);
          }}
          size="sm"
          ariaLabel={t.brandTitle}
          className="w-full"
        />

        {/* TAB 1: ITEMS */}
        {activeTab === 'items' && (
          <div className="space-y-3">
            {config.components.showStudioActiveBar && (
              <div className="anime-paper-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] px-3.5 py-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border-2 border-solid border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-1">
                    <img
                      src={activeImgSrc}
                      alt={activeItemLabel}
                      className="h-10 w-10 object-contain"
                      draggable={false}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-display text-sm font-extrabold text-[var(--ink-primary)]">
                        {activeItemLabel}
                      </span>
                      <Badge
                        variant="gold"
                        icon={<Sparkles size={11} strokeWidth={2.2} />}
                      >
                        <span className="tabular-nums font-mono-num">
                          +
                          {sessionState.totalSpentUSD > 0
                            ? computeLiveItemMetrics(
                                sessionState.totalSpentUSD,
                                activeItem.priceUSD,
                              ).count
                            : sessionState.sessionCount}
                        </span>
                      </Badge>
                    </div>
                    <div className="text-xs font-bold tabular-nums font-mono-num text-[var(--ink-secondary)]">
                      {formatMoney(activeItem.priceUSD, config.currency, config.vndRate)}{' '}
                      {t.perItem} · {t.spent}{' '}
                      {formatMoney(sessionState.totalSpentUSD, config.currency, config.vndRate)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="jade"
                    size="sm"
                    onClick={() => {
                      playUiClick();
                      setActiveTab('daily');
                    }}
                    icon={<CalendarDays size={13} strokeWidth={2.3} />}
                    title={t.dailyQuickOpenTitle}
                    data-testid="items-open-daily-btn"
                  >
                    {todayDailyCostLabel
                      ? `${t.tabDaily} · ${todayDailyCostLabel}`
                      : t.tabDaily}
                  </Button>
                  <Button
                    variant="gold"
                    size="sm"
                    onClick={() => void handleTestRain()}
                    icon={<CloudRain size={14} strokeWidth={2.2} />}
                  >
                    {t.testRain}
                  </Button>
                  <Button
                    variant="paper"
                    size="sm"
                    onClick={() => void handleResetSession()}
                    icon={<RotateCcw size={13} strokeWidth={2.2} />}
                    title={t.resetTitle}
                  >
                    {t.reset}
                  </Button>
                </div>
              </div>
            )}

            <ItemCatalogPanel
              customItems={customItems}
              selectedItemId={activeItem.id}
              currency={config.currency}
              vndRate={config.vndRate}
              language={lang}
              onSelectItem={handleSelectItem}
              onDeleteCustomItem={(id) => void handleDeleteCustomItem(id)}
              onOpenCustomModal={() => setCustomModalOpen(true)}
              onUiInteract={playUiClick}
            />
          </div>
        )}

        {/* TAB 2: AUDIO — STRICTLY ISOLATED SOUND BUNDLES */}
        {activeTab === 'audio' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Panel
              title={t.bundlePanelTitle}
              actions={
                <Button
                  variant="gold"
                  size="sm"
                  onClick={() => handlePlaySample('bundle')}
                  icon={<Play size={12} strokeWidth={2.2} />}
                  data-testid="preview-sound-bundle-btn"
                >
                  {t.previewBundleBtn}
                </Button>
              }
              variant="cream"
            >
              <div className="space-y-3">
                <ToggleSwitch
                  checked={config.audio.muted}
                  onChange={(v) => updateAudio({ muted: v })}
                  label={t.muteAll}
                />

                <Slider
                  label={t.masterVolume}
                  min={0}
                  max={100}
                  step={1}
                  value={config.audio.masterVolume}
                  onChange={(val) => updateAudio({ masterVolume: val })}
                  valueDisplay={`${config.audio.masterVolume}%`}
                />

                <div className="space-y-1.5">
                  <span className="text-xs font-extrabold text-[var(--ink-secondary)]">
                    {t.bundlePanelTitle}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {allSoundBundles.map((b) => {
                      const active = b.id === activeBundle.id;
                      return (
                        <div key={b.id} className="relative flex items-center gap-1">
                          <Button
                            variant={active ? 'gold' : 'paper'}
                            size="sm"
                            onClick={() => handleSelectSoundBundle(b.id)}
                            data-testid={`sound-bundle-${b.id}`}
                            className="w-full justify-between text-[11px]"
                          >
                            <span className="truncate">{getBundleDisplayName(b)}</span>
                          </Button>
                          {b.isCustom ? (
                            <Button
                              variant="vermilion"
                              size="sm"
                              onClick={() => void handleDeleteSoundBundle(b.id)}
                              title={t.deleteBundleTitle}
                              aria-label={t.deleteBundleTitle}
                              className="!px-2 shrink-0"
                              icon={<Trash2 size={12} strokeWidth={2.2} />}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Create New Custom Bundle */}
                <div className="flex items-center gap-1.5 border-t border-[var(--ink-hairline)] pt-2">
                  <input
                    type="text"
                    value={newBundleName}
                    onChange={(e) => setNewBundleName(e.target.value)}
                    placeholder={t.createBundlePlaceholder}
                    data-testid="new-sound-bundle-input"
                    className="min-w-0 flex-1 rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] px-2.5 py-1 text-xs font-bold text-[var(--ink-primary)]"
                  />
                  <Button
                    variant="paper"
                    size="sm"
                    onClick={handleCreateSoundBundle}
                    icon={<Plus size={12} strokeWidth={2.2} />}
                    data-testid="create-sound-bundle-btn"
                  >
                    {t.createBundleBtn}
                  </Button>
                </div>

                <div className="space-y-2 border-t border-[var(--ink-hairline)] pt-2">
                  <ToggleSwitch
                    checked={config.audio.enableUiTactile}
                    onChange={(v) => updateAudio({ enableUiTactile: v })}
                    label={t.channelUi}
                  />
                  <ToggleSwitch
                    checked={config.audio.enableProgressAndStamp}
                    onChange={(v) => updateAudio({ enableProgressAndStamp: v })}
                    label={t.channelProgress}
                  />
                  <ToggleSwitch
                    checked={config.audio.enableRainBounce}
                    onChange={(v) => updateAudio({ enableRainBounce: v })}
                    label={t.channelBounce}
                  />
                </div>
              </div>
            </Panel>

            <Panel
              title={`${getBundleDisplayName(activeBundle)} · ${t.bundleDetailsTitle}`}
              actions={
                <Badge variant={activeBundle.isCustom ? 'jade' : 'gold'}>
                  {activeBundle.isCustom ? t.customBundleBadge : t.builtInBadge}
                </Badge>
              }
              variant="ivory"
            >
              <div className="space-y-2.5">
                {activeBundle.isCustom ? (
                  <label className="block space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                    <span>{t.fallbackLabel}</span>
                    <select
                      aria-label={t.fallbackLabel}
                      data-testid="custom-bundle-fallback-select"
                      value={activeBundle.baseStyle}
                      onChange={(e) =>
                        handleChangeBundleFallback(e.target.value as SoundBundleFallback)
                      }
                      className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink-primary)]"
                    >
                      <option value="silent">{t.fallbackSilent}</option>
                      <option value="water">{t.timbreWater}</option>
                      <option value="wood-paper">{t.timbreWood}</option>
                      <option value="arcade-8bit">{t.timbre8bit}</option>
                      <option value="minimal">{t.timbreMinimal}</option>
                    </select>
                  </label>
                ) : null}

                {soundSlots.map(({ slot, label }) => {
                  const customName = activeBundle.customFileNames?.[slot];
                  const fallbackDesc =
                    activeBundle.baseStyle === 'silent'
                      ? t.silentSourceLabel
                      : t.synthSourceLabel(
                          styleLabels[activeBundle.baseStyle as BuiltInSoundBundleId] ??
                            activeBundle.baseStyle,
                        );
                  return (
                    <div
                      key={slot}
                      data-testid={`bundle-channel-${slot}`}
                      className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                          {label}
                        </span>
                        <Badge variant={customName ? 'jade' : 'paper'}>
                          <span className="max-w-[155px] truncate">
                            {customName ?? fallbackDesc}
                          </span>
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="gold"
                          size="sm"
                          onClick={() => void handlePickCustomSound(slot)}
                          icon={<FolderOpen size={13} strokeWidth={2.2} />}
                          className="flex-1 text-[11px]"
                        >
                          {t.chooseFile}
                        </Button>
                        <Button
                          variant="paper"
                          size="sm"
                          onClick={() => handlePlaySample(slot)}
                          icon={<Play size={13} strokeWidth={2.2} />}
                          title={t.previewSound}
                          className="!px-2.5"
                        />
                        {customName ? (
                          <Button
                            variant="vermilion"
                            size="sm"
                            onClick={() => void handleClearCustomSound(slot)}
                            icon={<Trash2 size={13} strokeWidth={2.2} />}
                            title={t.restoreDefault}
                            className="!px-2.5"
                          />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 3: DISPLAY */}
        {activeTab === 'display' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Panel title={t.appearancePanel} variant="cream">
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <span className="text-xs font-extrabold text-[var(--ink-secondary)]">
                    {t.themeLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant={config.theme === 'light' ? 'gold' : 'paper'}
                      size="sm"
                      onClick={() => {
                        playUiClick();
                        void persistConfig({ ...config, theme: 'light' });
                      }}
                      icon={<Sun size={14} strokeWidth={2.2} />}
                    >
                      {t.themeLight}
                    </Button>
                    <Button
                      variant={config.theme === 'dark' ? 'gold' : 'paper'}
                      size="sm"
                      onClick={() => {
                        playUiClick();
                        void persistConfig({ ...config, theme: 'dark' });
                      }}
                      icon={<Moon size={14} strokeWidth={2.2} />}
                    >
                      {t.themeDark}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-extrabold text-[var(--ink-secondary)]">
                    {t.languageLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant={lang === 'vi' ? 'gold' : 'paper'}
                      size="sm"
                      onClick={() => {
                        playUiClick();
                        void persistConfig({ ...config, language: 'vi' });
                      }}
                    >
                      Tiếng Việt
                    </Button>
                    <Button
                      variant={lang === 'en' ? 'gold' : 'paper'}
                      size="sm"
                      onClick={() => {
                        playUiClick();
                        void persistConfig({ ...config, language: 'en' });
                      }}
                    >
                      English
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-extrabold text-[var(--ink-secondary)]">
                    {t.uiScaleLabel}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([0.9, 1, 1.1] as UiScale[]).map((sc) => (
                      <Button
                        key={sc}
                        variant={config.uiScale === sc ? 'gold' : 'paper'}
                        size="sm"
                        onClick={() => {
                          playUiClick();
                          void persistConfig({ ...config, uiScale: sc });
                        }}
                      >
                        {Math.round(sc * 100)}%
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[var(--ink-hairline)] pt-2.5">
                  <ToggleSwitch
                    checked={config.reducedFx}
                    onChange={(v) => void persistConfig({ ...config, reducedFx: v })}
                    label={t.reducedFx}
                  />
                </div>
              </div>
            </Panel>

            <Panel title={t.overlayBehaviorPanel} variant="ivory">
              <div className="space-y-3">
                <div
                  data-testid="toggle-always-show"
                  className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5"
                >
                  <ToggleSwitch
                    checked={Boolean(config.alwaysShowIcon)}
                    onChange={(v) => void persistConfig({ ...config, alwaysShowIcon: v })}
                    label={t.alwaysShowIcon}
                    description={t.alwaysShowDesc}
                  />
                </div>

                <div
                  data-testid="display-rain-scope-panel"
                  className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2"
                >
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
                        data-testid="display-rain-scope-cli-window"
                        onClick={() => {
                          playUiClick();
                          void persistConfig({ ...config, rainScope: 'cli-window' });
                        }}
                      >
                        {t.rainScopeCliWindow}
                      </Button>
                      <Button
                        variant={currentRainScope === 'everywhere' ? 'gold' : 'paper'}
                        size="sm"
                        data-testid="display-rain-scope-everywhere"
                        onClick={() => {
                          playUiClick();
                          void persistConfig({ ...config, rainScope: 'everywhere' });
                        }}
                      >
                        {t.rainScopeEverywhere}
                      </Button>
                    </div>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                    {t.rainScopeDesc}
                  </p>
                </div>

                <div
                  data-testid="display-close-behavior-panel"
                  className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Power size={14} strokeWidth={2.2} className="text-[var(--vermilion-ink)]" />
                      <span className="text-xs font-extrabold text-[var(--ink-primary)]">
                        {t.closeBehaviorLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ['ask', t.closeBehaviorAsk],
                          ['studio', t.closeBehaviorStudioOnly],
                          ['all', t.closeBehaviorQuitAll],
                        ] as const
                      ).map(([val, lbl]) => (
                        <Button
                          key={val}
                          variant={(config.studioCloseBehavior ?? 'ask') === val ? 'gold' : 'paper'}
                          size="sm"
                          data-testid={`display-close-behavior-${val}`}
                          onClick={() => {
                            playUiClick();
                            void persistConfig({ ...config, studioCloseBehavior: val });
                          }}
                        >
                          {lbl}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                    {t.closeBehaviorDesc}
                  </p>
                </div>

                <Slider
                  label={t.fallHeightLabel}
                  min={0}
                  max={500}
                  step={20}
                  value={config.fallDistancePx ?? 0}
                  onChange={(val) => void persistConfig({ ...config, fallDistancePx: val })}
                  valueDisplay={
                    (config.fallDistancePx ?? 0) === 0
                      ? t.fallBottom
                      : `${config.fallDistancePx}px`
                  }
                />

                <div className="space-y-2 border-t border-[var(--ink-hairline)] pt-2.5">
                  <ToggleSwitch
                    checked={config.components.showCountBadge}
                    onChange={(v) => updateComponents({ showCountBadge: v })}
                    label={t.showCountBadge}
                  />
                  <ToggleSwitch
                    checked={config.overlayAutoStart}
                    onChange={(v) => void persistConfig({ ...config, overlayAutoStart: v })}
                    label={t.overlayAutoStart}
                  />
                  <ToggleSwitch
                    checked={config.includeSubagents}
                    onChange={(v) => void persistConfig({ ...config, includeSubagents: v })}
                    label={t.includeSubagents}
                  />
                  <ToggleSwitch
                    checked={config.inlineCardEnabled}
                    onChange={(v) => void persistConfig({ ...config, inlineCardEnabled: v })}
                    label={t.inlineCardEnabled}
                  />
                </div>
              </div>
            </Panel>

            {/* Individually Hidden Icons Panel */}
            <Panel
              title={`${t.hiddenIconsPanel}${hiddenIconEntries.length > 0 ? ` (${hiddenIconEntries.length})` : ''}`}
              actions={
                hiddenIconEntries.length > 0 ? (
                  <Button
                    variant="gold"
                    size="sm"
                    onClick={handleRestoreAllIcons}
                    icon={<Eye size={12} strokeWidth={2.2} />}
                    data-testid="restore-all-icons-btn"
                  >
                    {t.restoreAllIconsBtn}
                  </Button>
                ) : null
              }
              variant="cream"
              className="md:col-span-2"
            >
              <div data-testid="hidden-icons-panel" className="space-y-1.5">
                {hiddenIconEntries.length === 0 ? (
                  <p className="text-xs font-bold text-[var(--ink-muted)]">
                    {t.hiddenIconsEmpty}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {hiddenIconEntries.map(([key, label]) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-extrabold text-[var(--ink-primary)]">
                            {label}
                          </div>
                          <div className="truncate font-mono-num text-[10px] text-[var(--ink-muted)]">
                            {key}
                          </div>
                        </div>
                        <Button
                          variant="paper"
                          size="sm"
                          onClick={() => handleRestoreIcon(key)}
                          icon={<Eye size={12} strokeWidth={2.2} />}
                          data-testid={`restore-icon-${key}`}
                          className="shrink-0 !px-2 !py-1 text-[11px]"
                        >
                          {t.restoreIconBtn}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 4: CUSTOMIZE ALL COMPONENTS & AI PROMPT */}
        {activeTab === 'customize' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Panel title={t.componentsPanel} variant="cream">
              <div className="space-y-2.5">
                <Slider
                  label={t.iconSizeLabel}
                  min={44}
                  max={112}
                  step={4}
                  value={config.components.iconSizePx}
                  onChange={(val) => updateComponents({ iconSizePx: val })}
                  valueDisplay={`${config.components.iconSizePx}px`}
                />
                <Slider
                  label={t.iconOpacityLabel}
                  min={35}
                  max={100}
                  step={5}
                  value={config.components.iconOpacity}
                  onChange={(val) => updateComponents({ iconOpacity: val })}
                  valueDisplay={`${config.components.iconOpacity}%`}
                />

                <div className="space-y-2 border-t border-[var(--ink-hairline)] pt-2.5">
                  <ToggleSwitch
                    checked={config.components.showCountBadge}
                    onChange={(v) => updateComponents({ showCountBadge: v })}
                    label={t.showCountBadge}
                  />
                  <ToggleSwitch
                    checked={config.components.showHoverRing}
                    onChange={(v) => updateComponents({ showHoverRing: v })}
                    label={t.compHoverRing}
                  />
                  <ToggleSwitch
                    checked={config.components.showFadedBase}
                    onChange={(v) => updateComponents({ showFadedBase: v })}
                    label={t.compFadedBase}
                  />
                  <ToggleSwitch
                    checked={config.components.showRainEffect}
                    onChange={(v) => updateComponents({ showRainEffect: v })}
                    label={t.compRainEffect}
                  />
                  <ToggleSwitch
                    checked={config.components.showQuickPopupAudio}
                    onChange={(v) => updateComponents({ showQuickPopupAudio: v })}
                    label={t.compPopupAudio}
                  />
                  <ToggleSwitch
                    checked={config.components.showQuickPopupFall}
                    onChange={(v) => updateComponents({ showQuickPopupFall: v })}
                    label={t.compPopupFall}
                  />
                  <ToggleSwitch
                    checked={config.components.showQuickPopupItems}
                    onChange={(v) => updateComponents({ showQuickPopupItems: v })}
                    label={t.compPopupItems}
                  />
                  <ToggleSwitch
                    checked={config.components.showStudioActiveBar}
                    onChange={(v) => updateComponents({ showStudioActiveBar: v })}
                    label={t.compStudioBar}
                  />
                  <ToggleSwitch
                    checked={config.components.showStudioQuotaCard}
                    onChange={(v) => updateComponents({ showStudioQuotaCard: v })}
                    label={t.compStudioQuota}
                  />
                </div>
              </div>
            </Panel>

            <Panel
              title={t.aiPromptPanel}
              actions={
                <Button
                  variant={copiedPrompt ? 'jade' : 'gold'}
                  size="sm"
                  onClick={() => void handleCopyPrompt()}
                  icon={
                    copiedPrompt ? (
                      <Check size={13} strokeWidth={2.4} />
                    ) : (
                      <Copy size={13} strokeWidth={2.2} />
                    )
                  }
                  data-testid="copy-ai-prompt-btn"
                >
                  {copiedPrompt ? t.copiedPromptBtn : t.copyPromptBtn}
                </Button>
              }
              variant="ivory"
            >
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">
                  {t.aiPromptHint}
                </p>
                <textarea
                  readOnly
                  value={aiPromptText}
                  rows={14}
                  data-testid="ai-prompt-textarea"
                  className="w-full resize-none rounded-xl border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] p-2.5 font-mono-num text-[11px] leading-relaxed text-[var(--ink-primary)]"
                />
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 5: SESSIONS, 4-COL MANUAL PRICING & PRIVACY POLICY */}
        {activeTab === 'sessions' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Panel
                title={isPooledQuotaView ? t.sessionsPooledTitle : t.sessionsIndividualTitle}
                actions={
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] p-0.5">
                      <button
                        type="button"
                        data-testid="sessions-scope-per-cli"
                        onClick={() => void persistConfig({ ...config, quotaScope: 'per-cli' })}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold transition-colors ${
                          isPooledQuotaView
                            ? 'bg-[var(--gold-main)] text-[#241C14]'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {t.sessionsViewPooledBtn}
                      </button>
                      <button
                        type="button"
                        data-testid="sessions-scope-per-session"
                        onClick={() => void persistConfig({ ...config, quotaScope: 'per-session' })}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold transition-colors ${
                          !isPooledQuotaView
                            ? 'bg-[var(--gold-main)] text-[#241C14]'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {t.sessionsViewIndividualBtn}
                      </button>
                    </div>
                    <Button
                      variant="paper"
                      size="sm"
                      onClick={() => void handleResetSession()}
                      icon={<RotateCcw size={12} strokeWidth={2.2} />}
                    >
                      {t.reset}
                    </Button>
                  </div>
                }
                variant="cream"
              >
                <div className="space-y-2">
                  {displayedSessionRows.length === 0 ? (
                    <p className="rounded-xl border border-solid border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-3 py-4 text-center text-xs font-bold text-[var(--ink-muted)]">
                      {isPooledQuotaView ? t.noCliPools : t.noSessions}
                    </p>
                  ) : (
                    displayedSessionRows.slice(0, 8).map((s) => {
                      const isHidden =
                        s.sessionKey in (config.hiddenIcons ?? {}) ||
                        Boolean(s.windowAddress && s.windowAddress in (config.hiddenIcons ?? {}));
                      const totalTok =
                        s.totalInputTokens +
                        (s.totalCacheWriteTokens ?? 0) +
                        s.totalCacheReadTokens +
                        s.totalOutputTokens +
                        s.totalThinkingTokens;
                      const hasStoredSplit =
                        (s.inputCostUSD ?? 0) > 0 ||
                        (s.cacheWriteCostUSD ?? 0) > 0 ||
                        (s.cacheReadCostUSD ?? 0) > 0 ||
                        (s.outputCostUSD ?? 0) > 0;
                      const splitReceipt = hasStoredSplit
                        ? {
                            uncachedInputUSD: s.inputCostUSD ?? 0,
                            cacheWriteUSD: s.cacheWriteCostUSD ?? 0,
                            cacheReadUSD: s.cacheReadCostUSD ?? 0,
                            outputAndThinkingUSD: s.outputCostUSD ?? 0,
                          }
                        : calculateCostReceipt(
                            {
                              uncachedInputTokens: s.totalInputTokens,
                              cacheWriteTokens: s.totalCacheWriteTokens ?? 0,
                              cacheReadTokens: s.totalCacheReadTokens,
                              outputTokens: s.totalOutputTokens,
                              thinkingTokens: s.totalThinkingTokens,
                              agenticTurns: 1,
                            },
                            {
                              ...resolveCliModelPricing(
                                s.lastModel,
                                config.pricingModels,
                                config.modelOverrides,
                              ).pricing,
                              contextTier: undefined,
                            },
                          );
                      return (
                        <div
                          key={s.sessionKey}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-extrabold text-[var(--ink-primary)]">
                                {s.label}
                              </span>
                              {isHidden ? (
                                <Badge variant="paper">
                                  <span className="text-[10px]">{t.sessionIconHiddenBadge}</span>
                                </Badge>
                              ) : null}
                            </div>
                            <div className="truncate font-mono-num text-[11px] text-[var(--ink-muted)]">
                              {s.lastModel} · {formatCompactTokens(totalTok)} tok
                            </div>
                            {totalTok > 0 ? (
                              <div className="truncate font-mono-num text-[10px] font-bold text-[var(--ink-secondary)]">
                                In {formatCompactTokens(s.totalInputTokens)} (
                                {formatMoney(
                                  splitReceipt.uncachedInputUSD,
                                  config.currency,
                                  config.vndRate,
                                )}
                                ) · Cache{' '}
                                {formatCompactTokens(
                                  s.totalCacheReadTokens + (s.totalCacheWriteTokens ?? 0),
                                )}{' '}
                                (
                                {formatMoney(
                                  splitReceipt.cacheReadUSD + splitReceipt.cacheWriteUSD,
                                  config.currency,
                                  config.vndRate,
                                )}
                                ) · Out{' '}
                                {formatCompactTokens(s.totalOutputTokens + s.totalThinkingTokens)}{' '}
                                (
                                {formatMoney(
                                  splitReceipt.outputAndThinkingUSD,
                                  config.currency,
                                  config.vndRate,
                                )}
                                )
                              </div>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Badge variant="gold">
                              <span className="tabular-nums font-mono-num">
                                +
                                {s.totalSpentUSD > 0
                                  ? computeLiveItemMetrics(
                                      s.totalSpentUSD,
                                      activeItem.priceUSD,
                                    ).count
                                  : s.sessionCount}
                              </span>
                            </Badge>
                            <span className="tabular-nums font-mono-num font-extrabold text-[var(--ink-primary)]">
                              {formatMoney(s.totalSpentUSD, config.currency, config.vndRate)}
                            </span>
                            <Button
                              variant={isHidden ? 'vermilion' : 'paper'}
                              size="sm"
                              onClick={() => handleToggleHideIcon(s.sessionKey, s.label)}
                              icon={
                                isHidden ? (
                                  <EyeOff size={12} strokeWidth={2.2} />
                                ) : (
                                  <Eye size={12} strokeWidth={2.2} />
                                )
                              }
                              title={
                                isHidden
                                  ? t.showThisSessionIconTitle
                                  : t.hideThisSessionIconTitle
                              }
                              data-testid={`toggle-session-icon-${s.sessionKey}`}
                              className="!px-1.5 !py-1"
                            />
                          </div>
                        </div>
                      );
                    })
                  )}

                  {config.components.showStudioQuotaCard && (
                    <div className="border-t border-[var(--ink-hairline)] pt-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-[var(--ink-secondary)]">
                          {t.quotaHeading}
                        </span>
                        <Button
                          variant="paper"
                          size="sm"
                          onClick={() => void handleRefreshQuota()}
                          icon={<RefreshCw size={12} strokeWidth={2.2} />}
                          className="!px-2 !py-0.5 text-[11px]"
                        >
                          {t.refreshQuota}
                        </Button>
                      </div>
                      {quotaBuckets.length === 0 ? (
                        <p className="text-[11px] font-bold text-[var(--ink-muted)]">
                          {t.quotaEmpty}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {quotaBuckets.map((b) => (
                            <Badge key={b.id} variant="paper">
                              <span className="font-mono-num">
                                {b.name}: {Math.round(b.remainingFraction * 100)}%
                              </span>
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </Panel>

              <Panel
                title={t.pricingPanel}
                actions={
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant={config.pricingLocked ? 'vermilion' : 'paper'}
                      size="sm"
                      onClick={() =>
                        void persistConfig({ ...config, pricingLocked: !config.pricingLocked })
                      }
                      icon={
                        config.pricingLocked ? (
                          <Lock size={12} strokeWidth={2.2} />
                        ) : (
                          <Unlock size={12} strokeWidth={2.2} />
                        )
                      }
                      title={t.lockPricingTitle}
                      className="!px-2"
                    />
                    <Button
                      variant="gold"
                      size="sm"
                      onClick={() => void handleSyncPrices()}
                      disabled={isSyncingPrices || config.offlineManualPricing}
                      icon={<Layers size={12} strokeWidth={2.2} />}
                      data-testid="studio-sync-prices-btn"
                    >
                      {isSyncingPrices ? '...' : t.syncBtn}
                    </Button>
                  </div>
                }
                variant="ivory"
              >
                <div className="space-y-2.5">
                  <div
                    data-testid="toggle-offline-pricing"
                    className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2"
                  >
                    <ToggleSwitch
                      checked={Boolean(config.offlineManualPricing)}
                      onChange={(v) =>
                        void persistConfig({ ...config, offlineManualPricing: v })
                      }
                      label={t.offlineManualToggle}
                      description={t.offlineManualDesc}
                    />
                  </div>

                  <div
                    data-testid="auto-pricing-sync-controls"
                    className={`rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2 space-y-2 transition-opacity ${
                      config.offlineManualPricing || config.pricingLocked
                        ? 'opacity-50 pointer-events-none'
                        : ''
                    }`}
                    aria-disabled={Boolean(config.offlineManualPricing || config.pricingLocked)}
                  >
                    <ToggleSwitch
                      checked={config.autoPricingSync ?? true}
                      onChange={(v) =>
                        void persistConfig({ ...config, autoPricingSync: v })
                      }
                      label={t.autoPricingToggle}
                      description={t.autoPricingDesc}
                      disabled={Boolean(config.offlineManualPricing || config.pricingLocked)}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ink-hairline)] pt-2">
                      <span className="text-[11px] font-bold text-[var(--ink-secondary)]">
                        {t.pricingIntervalLabel}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { mins: 15, label: t.intervalShort15m },
                            { mins: 60, label: t.intervalShort1h },
                            { mins: 360, label: t.intervalShort6h },
                            { mins: 720, label: t.intervalShort12h },
                            { mins: 1440, label: t.intervalShort24h },
                          ] as const
                        ).map(({ mins, label }) => {
                          const currentInterval = config.pricingSyncIntervalMinutes ?? 1440;
                          const isSelected = currentInterval === mins;
                          const isDisabled =
                            Boolean(config.offlineManualPricing) ||
                            Boolean(config.pricingLocked) ||
                            !(config.autoPricingSync ?? true);
                          return (
                            <Button
                              key={mins}
                              variant={isSelected ? 'gold' : 'paper'}
                              size="sm"
                              disabled={isDisabled}
                              onClick={() =>
                                void persistConfig({
                                  ...config,
                                  pricingSyncIntervalMinutes: mins,
                                })
                              }
                              data-testid={`pricing-interval-${mins}`}
                              className="!px-2 !py-0.5 font-mono-num text-[11px]"
                            >
                              {label}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <label className="block space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                    <span>{t.pricingSourceLabel}</span>
                    <select
                      aria-label={t.pricingSourceLabel}
                      data-testid="pricing-source-select"
                      value={config.pricingSourceId ?? 'auto'}
                      onChange={(e) =>
                        void persistConfig({
                          ...config,
                          pricingSourceId: e.target.value as PricingRegistryId,
                        })
                      }
                      className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink-primary)]"
                    >
                      <option value="auto">{t.pricingSourceAuto}</option>
                      <option value="models-dev">{t.pricingSourceModelsDev}</option>
                      <option value="openrouter">{t.pricingSourceOpenRouter}</option>
                      <option value="litellm">{t.pricingSourceLiteLLM}</option>
                    </select>
                  </label>

                  <select
                    aria-label={t.pricingPanel}
                    value={selectedModel.id}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink-primary)]"
                  >
                    {config.pricingModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.provider}) · In ${m.priceIn} · Cache ${m.priceCacheRead} · Out ${m.priceOut}
                      </option>
                    ))}
                  </select>

                  {/* Linked Official Source & Tiered Pricing Info Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] px-2.5 py-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="paper">
                        <span className="font-mono-num text-[10px]">{selectedModel.source}</span>
                      </Badge>
                      <span className="font-mono-num font-bold text-[var(--ink-secondary)]">
                        {formatCompactTokens(selectedModel.contextWindow)} ctx
                      </span>
                      {selectedModel.contextTier ? (
                        <Badge variant="gold">
                          <span className="font-mono-num text-[10px]">
                            {t.contextTierLabel(
                              Math.round(selectedModel.contextTier.thresholdTokens / 1000),
                              selectedModel.contextTier.priceIn,
                              selectedModel.contextTier.priceCacheRead,
                              selectedModel.contextTier.priceOut,
                            )}
                          </span>
                        </Badge>
                      ) : null}
                    </div>
                    {selectedModel.officialPricingUrl ? (
                      <button
                        type="button"
                        data-testid="open-official-pricing-link"
                        onClick={() =>
                          void invokeStudioBridge('openExternalUrl', {
                            url: selectedModel.officialPricingUrl,
                          })
                        }
                        className="inline-flex items-center gap-1 font-extrabold text-[var(--jade-ink)] underline decoration-1 underline-offset-2 hover:opacity-80"
                      >
                        <ExternalLink size={11} strokeWidth={2.3} />
                        <span>{t.officialPricingLinkBtn}</span>
                      </button>
                    ) : null}
                  </div>

                  {/* Live Token-to-Item Conversion Preview (Input vs Cache Write vs Cache Read vs Output) */}
                  <div
                    data-testid="model-conversion-preview"
                    className="rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2 space-y-1.5"
                  >
                    <div className="text-[10px] font-extrabold text-[var(--ink-secondary)]">
                      {t.conversionPerItemTitle(
                        activeItemLabel,
                        formatMoney(activeItem.priceUSD, config.currency, config.vndRate),
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(
                        [
                          {
                            label: t.dailyInputLabel,
                            rate: selectedModel.priceIn,
                            tone: 'text-[var(--ink-primary)]',
                          },
                          {
                            label: t.dailyCacheReadLabel,
                            rate: selectedModel.priceCacheRead,
                            tone: 'text-[var(--jade-ink)]',
                          },
                          {
                            label: t.dailyCacheWriteLabel,
                            rate: selectedModel.priceCacheWrite,
                            tone: 'text-[var(--ink-secondary)]',
                          },
                          {
                            label: t.dailyOutputLabel,
                            rate: selectedModel.priceOut,
                            tone: 'text-[var(--gold-text)]',
                          },
                        ] as const
                      ).map((col) => {
                        const toksPerItem =
                          col.rate > 0 ? (activeItem.priceUSD / col.rate) * 1_000_000 : 0;
                        return (
                          <div
                            key={col.label}
                            className="rounded-md border border-[var(--ink-hairline)] bg-[var(--paper-ivory)] px-2 py-1"
                          >
                            <div className="truncate text-[9px] font-extrabold text-[var(--ink-muted)]">
                              {col.label}
                            </div>
                            <div className={`font-mono-num text-[11px] font-black ${col.tone}`}>
                              {toksPerItem > 0 ? formatCompactTokens(toksPerItem) : '∞'}
                            </div>
                            <div className="font-mono-num text-[9px] font-bold text-[var(--ink-muted)]">
                              ${col.rate}/1M
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                      <span>{t.inputPer1M}</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        data-testid="manual-price-in"
                        value={overrideIn}
                        onChange={(e) => setOverrideIn(e.target.value)}
                        className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                      <span>{t.outputPer1M}</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        data-testid="manual-price-out"
                        value={overrideOut}
                        onChange={(e) => setOverrideOut(e.target.value)}
                        className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                      <span>{t.cacheWritePer1M}</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        data-testid="manual-price-cache-write"
                        value={overrideCacheWrite}
                        onChange={(e) => setOverrideCacheWrite(e.target.value)}
                        className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] font-bold text-[var(--ink-secondary)]">
                      <span>{t.cacheReadPer1M}</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        data-testid="manual-price-cache-read"
                        value={overrideCacheRead}
                        onChange={(e) => setOverrideCacheRead(e.target.value)}
                        className="w-full rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1 font-mono-num text-xs font-extrabold text-[var(--ink-primary)]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="jade"
                      size="sm"
                      onClick={handleApplyManualOverride}
                      className="flex-1"
                    >
                      {t.savePrice}
                    </Button>
                    <Button
                      variant="gold"
                      size="sm"
                      onClick={() => void handleRecalculateCosts()}
                      disabled={isRecalculating}
                      icon={
                        <RefreshCw
                          size={12}
                          strokeWidth={2.3}
                          className={isRecalculating ? 'animate-spin' : ''}
                        />
                      }
                      data-testid="recalculate-costs-btn"
                    >
                      {isRecalculating ? t.recalculatingBtn : t.recalculateBtn}
                    </Button>
                    <Button
                      variant="paper"
                      size="sm"
                      onClick={handleResetManualOverride}
                    >
                      {t.resetPrice}
                    </Button>
                  </div>

                  {/* Quick Add Custom Model */}
                  <div className="flex items-center gap-1.5 border-t border-[var(--ink-hairline)] pt-2">
                    <input
                      type="text"
                      value={newModelName}
                      onChange={(e) => setNewModelName(e.target.value)}
                      placeholder={t.customModelNamePlaceholder}
                      className="min-w-0 flex-1 rounded-lg border-2 border-[var(--ink-primary)] bg-[var(--paper-cream)] px-2.5 py-1 text-xs font-bold text-[var(--ink-primary)]"
                    />
                    <Button
                      variant="paper"
                      size="sm"
                      onClick={handleAddCustomModel}
                      icon={<Plus size={12} strokeWidth={2.2} />}
                    >
                      {t.addModelBtn}
                    </Button>
                  </div>

                  {syncStatusMsg ? (
                    <p className="text-[11px] font-bold text-[var(--jade-ink)]">
                      {syncStatusMsg}
                    </p>
                  ) : null}
                </div>
              </Panel>
            </div>
          </div>
        )}

        {/* TAB 6: DAILY SUMMARY & GITHUB-STYLE CONTRIBUTION HEATMAP */}
        {activeTab === 'daily' && (
          <DailyHeatmapPanel
            history={dailyHistory}
            config={config}
            activeItem={activeItem}
            lang={lang}
            t={t}
            onUpdateConfig={handlePatchConfig}
            onRefreshDaily={handleRefreshDaily}
            isRefreshingDaily={isRefreshingDaily}
            onRecalculateDaily={handleRecalculateCosts}
            isRecalculatingDaily={isRecalculating}
          />
        )}

        {/* TAB 7: FULL PRIVACY, NETWORK & PERMISSIONS POLICY */}
        {activeTab === 'policy' && (
          <div data-testid="policy-tab-panel" className="space-y-3">
            {/* Core Trust Banner */}
            <Panel
              title={t.policyHeaderTitle}
              actions={
                <Badge variant={config.offlineManualPricing ? 'jade' : 'gold'}>
                  <span className="flex items-center gap-1 text-[11px]">
                    {config.offlineManualPricing ? (
                      <WifiOff size={12} strokeWidth={2.3} />
                    ) : (
                      <ShieldCheck size={12} strokeWidth={2.3} />
                    )}
                    {config.offlineManualPricing
                      ? t.policyOfflineActiveBadge
                      : (config.autoPricingSync ?? true) && !config.pricingLocked
                        ? t.policyAutoSyncBadge(
                            (() => {
                              const mins = config.pricingSyncIntervalMinutes ?? 1440;
                              if (mins === 15) return t.intervalShort15m;
                              if (mins === 60) return t.intervalShort1h;
                              if (mins === 360) return t.intervalShort6h;
                              if (mins === 720) return t.intervalShort12h;
                              if (mins === 1440) return t.intervalShort24h;
                              if (mins % 60 === 0) return `${mins / 60}h`;
                              return `${mins}${config.language === 'en' ? 'm' : 'p'}`;
                            })(),
                          )
                        : t.policyManualOnlyBadge}
                  </span>
                </Badge>
              }
              variant="cream"
            >
              <p className="text-xs font-bold leading-relaxed text-[var(--ink-primary)]">
                {t.policyHeaderSubtitle}
              </p>
            </Panel>

            {/* Offline Kill Switch */}
            <Panel title={t.policyControlsTitle} variant="ivory">
              <div
                data-testid="policy-toggle-offline"
                className="rounded-xl border border-[var(--ink-hairline)] bg-[var(--paper-cream)] p-2.5"
              >
                <ToggleSwitch
                  checked={Boolean(config.offlineManualPricing)}
                  onChange={(v) =>
                    void persistConfig({ ...config, offlineManualPricing: v })
                  }
                  label={t.offlineManualToggle}
                  description={t.offlineManualDesc}
                />
              </div>
            </Panel>

            {/* 1. Local Data & 3. System Permissions (concise key points) */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Panel
                title={t.policyLocalDataTitle}
                actions={<HardDrive size={15} strokeWidth={2.2} className="text-[var(--ink-secondary)]" />}
                variant="cream"
              >
                <ul className="space-y-1.5 text-xs">
                  {t.policyLocalDataItems.map((row, idx) => (
                    <li key={idx} className="leading-relaxed">
                      <span className="font-extrabold text-[var(--ink-primary)]">{row.title}:</span>{' '}
                      <span className="font-semibold text-[var(--ink-secondary)]">{row.detail}</span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel
                title={t.policyPermissionsTitle}
                actions={<Lock size={15} strokeWidth={2.2} className="text-[var(--ink-secondary)]" />}
                variant="ivory"
              >
                <ul className="space-y-1.5 text-xs">
                  {t.policyPermissionsItems.map((row, idx) => (
                    <li key={idx} className="leading-relaxed">
                      <span className="font-extrabold text-[var(--ink-primary)]">{row.title}:</span>{' '}
                      <span className="font-semibold text-[var(--ink-secondary)]">{row.detail}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>

            {/* 2. Outbound Network Transparency Table */}
            <Panel title={t.policyNetworkTitle} variant="cream">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-[var(--ink-primary)] text-[11px] font-extrabold uppercase tracking-wide text-[var(--ink-secondary)]">
                      {t.policyNetworkCols.map((col, idx) => (
                        <th key={idx} className="px-2.5 py-2">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {t.policyNetworkRows.map((row, idx) => (
                      <tr
                        key={idx}
                        data-testid={`policy-network-row-${idx}`}
                        className="border-b border-[var(--ink-hairline)] align-top last:border-b-0"
                      >
                        <td className="px-2.5 py-2 font-mono-num font-extrabold text-[var(--ink-primary)]">
                          {row.target}
                        </td>
                        <td className="px-2.5 py-2 font-semibold text-[var(--ink-secondary)]">
                          {row.purpose}
                        </td>
                        <td className="px-2.5 py-2 font-semibold text-[var(--ink-secondary)]">
                          {row.trigger}
                        </td>
                        <td className="px-2.5 py-2 font-extrabold text-[var(--jade-ink)]">
                          {row.control}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2.5 border-t border-[var(--ink-hairline)] pt-2 text-[11px] font-bold text-[var(--ink-muted)]">
                {t.policyOpenFileNote}
              </p>
            </Panel>
          </div>
        )}
      </main>

      <CustomItemModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        onSaveItem={handleSaveCustomItem}
        onUiInteract={playUiClick}
        vndRate={config.vndRate}
      />

      {closeModalOpen && (
        <div
          data-testid="studio-close-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="studio-close-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setCloseModalOpen(false)}
        >
          <div
            className="anime-paper-surface w-full max-w-md rounded-2xl border-2 border-[var(--ink-primary)] bg-[var(--paper-ivory)] p-4 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Power size={18} strokeWidth={2.4} className="text-[var(--vermilion-ink)] shrink-0" />
                <h2
                  id="studio-close-modal-title"
                  className="font-display text-sm font-extrabold text-[var(--ink-primary)]"
                >
                  {t.closeModalTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                aria-label={t.closeModalCancelBtn}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <X size={14} strokeWidth={2.4} />
              </button>
            </div>

            <p className="text-xs font-semibold leading-relaxed text-[var(--ink-secondary)]">
              {t.closeModalDesc}
            </p>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--ink-hairline)] bg-[var(--paper-cream)] px-2.5 py-2 text-xs font-semibold text-[var(--ink-primary)]">
              <input
                type="checkbox"
                data-testid="studio-close-remember-checkbox"
                checked={rememberCloseChoice}
                onChange={(e) => setRememberCloseChoice(e.target.checked)}
                className="h-4 w-4 accent-[var(--gold-fill)]"
              />
              <span>{t.closeModalRememberLabel}</span>
            </label>

            <div className="flex flex-col gap-2 pt-1">
              <Button
                variant="jade"
                size="sm"
                data-testid="studio-close-only-btn"
                className="w-full justify-center"
                onClick={() => {
                  playUiClick();
                  void (async () => {
                    if (rememberCloseChoice && config) {
                      await persistConfig({ ...config, studioCloseBehavior: 'studio' });
                    }
                    await executeCloseStudioOnly();
                  })();
                }}
              >
                {t.closeModalStudioOnlyBtn}
              </Button>
              <Button
                variant="vermilion"
                size="sm"
                data-testid="studio-quit-all-btn"
                className="w-full justify-center"
                onClick={() => {
                  playUiClick();
                  void (async () => {
                    if (rememberCloseChoice && config) {
                      await persistConfig({ ...config, studioCloseBehavior: 'all' });
                    }
                    await executeQuitAll();
                  })();
                }}
              >
                {t.closeModalQuitAllBtn}
              </Button>
              <Button
                variant="paper"
                size="sm"
                data-testid="studio-close-cancel-btn"
                className="w-full justify-center"
                onClick={() => {
                  playUiClick();
                  setCloseModalOpen(false);
                }}
              >
                {t.closeModalCancelBtn}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

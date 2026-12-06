import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { computeLiveItemMetrics } from '../accumulator';
import { resolveCliModelPricing } from '../cliModelMapper';
import { calculateCostReceipt, formatMoney } from '../pricingMath';
import { antigravityAdapter } from './antigravityAdapter';
import { claudeCodeAdapter } from './claudeCodeAdapter';
import { codexAdapter } from './codexAdapter';
import { geminiCliAdapter } from './geminiCliAdapter';
import { ideExtAdapter } from './ideExtAdapter';
import {
  getActiveCatalogItem,
  getDataDir,
  getOrCreateSessionBucket,
  getOverlayIpcEndpoint,
  loadPluginConfig,
  loadPluginState,
  savePluginState,
  type OverlayIpcEndpoint,
} from './pluginState';
import type {
  AgyHookPayload,
  CliTranscriptAdapter,
  HyprlandWindowInfo,
  OverlayEvent,
  PluginConfig,
  PluginState,
  RecordedCliTurn,
  TrackedAppId,
  UsageQuotaSnapshot,
} from './types';
import { formatQuotaSummaryLine } from './usageQuota';
import { resolveHyprlandWindowForPid } from './windowMatcher';

const ADAPTERS: CliTranscriptAdapter[] = [
  antigravityAdapter,
  claudeCodeAdapter,
  codexAdapter,
  geminiCliAdapter,
  ideExtAdapter,
];
const MAX_RECENT_TURNS = 50;

export function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function renderProgressBar(fillRatio: number, width = 10): string {
  const clamped = Math.max(0, Math.min(1, fillRatio));
  const filled = Math.round(clamped * width);
  return `[${'█'.repeat(filled)}${'░'.repeat(Math.max(0, width - filled))}]`;
}

export interface InlineCardSummary {
  itemName: string;
  itemPriceUSD: number;
  fillRatio: number;
  accumulatedUSD: number;
  sessionCount: number;
  totalSpentUSD: number;
  turnCostUSD: number;
  turnUncachedInput: number;
  turnCacheRead: number;
  turnOutput: number;
  subagentStepCount: number;
  model: string;
  provenanceLabel: string;
  spawnedInTurn: number;
  currency: PluginConfig['currency'];
  vndRate: number;
  quota: UsageQuotaSnapshot | null;
}

export function renderInlineMarkdownCard(summary: InlineCardSummary): string {
  const pct = Math.round(Math.max(0, Math.min(0.9999, summary.fillRatio)) * 100);
  const bar = renderProgressBar(summary.fillRatio, 10);
  const turnMoney = formatMoney(summary.turnCostUSD, summary.currency, summary.vndRate);
  const totalMoney = formatMoney(summary.totalSpentUSD, summary.currency, summary.vndRate);
  const remMoney = formatMoney(summary.accumulatedUSD, summary.currency, summary.vndRate);
  const itemMoney = formatMoney(summary.itemPriceUSD, summary.currency, summary.vndRate);
  const spawnedTag =
    summary.spawnedInTurn > 0 ? ` · **+${summary.spawnedInTurn} chốt lượt này**` : '';
  const subTag =
    summary.subagentStepCount > 0 ? ` · +${summary.subagentStepCount} bước subagent` : '';
  const quotaStr = formatQuotaSummaryLine(summary.quota);

  const lines = [
    `◆ **XƯỞNG QUOTA** · \`${summary.itemName}\` (${itemMoney}) · ${bar} **${pct}%** · Tổng **+${summary.sessionCount}** món${spawnedTag}`,
    `  Lượt này **+${turnMoney}** (\`In ${formatCompactTokens(summary.turnUncachedInput)} · Cache ${formatCompactTokens(summary.turnCacheRead)} · Out ${formatCompactTokens(summary.turnOutput)}\`${subTag}) · \`${summary.model}\` (${summary.provenanceLabel})`,
    `  Phiên: **${totalMoney}** · Phần dư: \`${remMoney}/${itemMoney}\`${quotaStr ? ` · Hạn mức: ${quotaStr}` : ''}`,
  ];
  return lines.join('\n');
}

export function sendOverlayEvent(
  event: OverlayEvent,
  endpointOrSocketPath?: string | OverlayIpcEndpoint,
  timeoutMs = 150,
): Promise<boolean> {
  return new Promise((resolve) => {
    const endpoint: OverlayIpcEndpoint =
      typeof endpointOrSocketPath === 'string'
        ? { kind: 'unix', path: endpointOrSocketPath }
        : endpointOrSocketPath ?? getOverlayIpcEndpoint();

    if (endpoint.kind === 'unix') {
      if (!endpoint.path || !fs.existsSync(endpoint.path)) {
        resolve(false);
        return;
      }
    }

    let settled = false;
    const finish = (ok: boolean) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };

    try {
      const client =
        endpoint.kind === 'tcp'
          ? net.createConnection({
              host: endpoint.host ?? '127.0.0.1',
              port: endpoint.port ?? 47891,
            })
          : net.createConnection({ path: endpoint.path! });
      client.setTimeout(timeoutMs);
      client.on('connect', () => {
        client.write(`${JSON.stringify(event)}\n`, () => {
          client.end();
          finish(true);
        });
      });
      client.on('timeout', () => {
        client.destroy();
        finish(false);
      });
      client.on('error', () => {
        client.destroy();
        finish(false);
      });
    } catch {
      finish(false);
    }
  });
}

export function tryAutoStartOverlay(pluginRoot?: string): void {
  const isWin = process.platform === 'win32';
  if (!isWin) {
    const ep = getOverlayIpcEndpoint();
    if (ep.kind === 'unix' && ep.path && fs.existsSync(ep.path)) return;
    if (!process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) return;
  }

  const root = pluginRoot || process.env.PLUGIN_ROOT;
  if (!root) return;
  const overlayScript = path.join(root, 'native', isWin ? 'overlay_win.py' : 'overlay.py');
  if (!fs.existsSync(overlayScript)) return;

  try {
    const pyCmd = isWin ? 'python' : 'python3';
    const child = spawn(pyCmd, [overlayScript], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        QUOTA_MEMES_PLUGIN_ROOT: root,
        QUOTA_MEMES_HOME: getDataDir(),
      },
    });
    child.unref();
  } catch {
    // Fail open
  }
}

function triggerBackgroundQuotaRefresh(
  dataDir: string,
  pluginRoot?: string,
): void {
  const root = pluginRoot || process.env.PLUGIN_ROOT;
  if (!root) return;
  const cliJs = path.join(root, 'bin', 'quota-meme.mjs');
  if (!fs.existsSync(cliJs)) return;
  try {
    const child = spawn('node', [cliJs, 'status', '--refresh-quota', '--json'], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        QUOTA_MEMES_HOME: dataDir,
        QUOTA_MEMES_PLUGIN_ROOT: root,
      },
    });
    child.unref();
  } catch {
    // Fail open
  }
}

export interface ProcessHookDeps {
  dataDir?: string;
  pluginRoot?: string;
  socketPath?: string;
  skipOverlaySpawn?: boolean;
  skipQuotaFetch?: boolean;
  quotaFetcher?: (
    cached: UsageQuotaSnapshot | null,
    force?: boolean,
  ) => Promise<UsageQuotaSnapshot | null>;
  overlaySender?: (event: OverlayEvent) => Promise<boolean>;
  windowResolver?: () => HyprlandWindowInfo | null;
}

export interface HookOutputPayload {
  injectSteps?: Array<{
    systemMessage: {
      systemMessage: string;
      metadata?: {
        user_markdown?: string;
      };
    };
  }>;
}

export async function processHookEvent(
  payload: AgyHookPayload,
  deps: ProcessHookDeps = {},
): Promise<HookOutputPayload> {
  try {
    const dataDir = deps.dataDir ?? getDataDir();
    const config = loadPluginConfig(dataDir);
    const state: PluginState = loadPluginState(dataDir);
    const activeItem = getActiveCatalogItem(config, dataDir);
    const eventName = payload.hookEventName ?? 'PostInvocation';
    const sender =
      deps.overlaySender ??
      ((ev: OverlayEvent) =>
        sendOverlayEvent(ev, deps.socketPath ?? getOverlayIpcEndpoint()));

    if (config.overlayAutoStart && !deps.skipOverlaySpawn) {
      tryAutoStartOverlay(deps.pluginRoot);
    }

    const conversationId = payload.conversationId ?? 'main';
    const sessionKey = `agy:${conversationId}`;
    const appId: TrackedAppId = 'antigravity-cli';
    const winInfo = deps.windowResolver
      ? deps.windowResolver()
      : resolveHyprlandWindowForPid();
    const windowAddress = winInfo?.address;

    const sessionBucket = getOrCreateSessionBucket(state, sessionKey, {
      appId,
      label: `agy · ${conversationId.slice(0, 8)}`,
      windowAddress,
      lastModel: payload.modelName ?? undefined,
    });
    if (windowAddress) {
      state.windowToSession[windowAddress] = sessionKey;
    }

    if (eventName === 'SessionStart') {
      savePluginState(state, dataDir);
      if (windowAddress) {
        await sender({
          type: 'session_bound',
          sessionKey,
          appId,
          windowAddress,
          session: sessionBucket,
          item: activeItem,
        });
      }
      return {};
    }

    const transcriptPath = payload.transcriptPath ?? '';
    if (!transcriptPath) {
      return {};
    }

    const adapter =
      ADAPTERS.find((a) =>
        a.canHandle({
          conversationId,
          transcriptPath,
          modelName: payload.modelName,
          includeSubagents: config.includeSubagents,
        }),
      ) ?? antigravityAdapter;

    const readResult = adapter.readTurnDeltas(
      {
        conversationId,
        transcriptPath,
        modelName: payload.modelName,
        includeSubagents: config.includeSubagents,
      },
      state.cursors,
    );

    state.cursors = readResult.updatedCursors;

    let deltaCostUSD = 0;
    let deltaInput = 0;
    let deltaCacheWrite = 0;
    let deltaCacheRead = 0;
    let deltaOutput = 0;
    let deltaThinking = 0;
    let subagentStepCount = 0;
    let latestModel = readResult.latestMainModel ?? payload.modelName ?? 'unknown-model';
    let latestProvenance = 'Snapshot Chuẩn';

    const recordedTurns: RecordedCliTurn[] = [];

    for (const delta of readResult.deltas) {
      const resolution = resolveCliModelPricing(
        delta.model,
        config.pricingModels,
        config.modelOverrides,
      );
      const receipt = calculateCostReceipt(
        {
          uncachedInputTokens: delta.uncachedInputTokens,
          cacheWriteTokens: delta.cacheWriteTokens,
          cacheReadTokens: delta.cacheReadTokens,
          outputTokens: delta.outputTokens,
          thinkingTokens: delta.thinkingTokens,
          agenticTurns: 1,
        },
        resolution.pricing,
      );

      deltaCostUSD += receipt.totalPromptCostUSD;
      deltaInput += delta.uncachedInputTokens;
      deltaCacheWrite += delta.cacheWriteTokens;
      deltaCacheRead += delta.cacheReadTokens;
      deltaOutput += delta.outputTokens;
      deltaThinking += delta.thinkingTokens;
      if (delta.isSubagent) subagentStepCount += 1;

      if (!delta.isSubagent || latestModel === 'unknown-model') {
        latestModel = delta.model;
        latestProvenance = resolution.provenanceLabel;
      }

      recordedTurns.push({
        id: `${delta.conversationId}:${delta.stepIndex}`,
        sessionKey,
        appId,
        timestamp: delta.createdAt,
        conversationId: delta.conversationId,
        model: delta.model,
        matchedModelId: resolution.matchedModelId,
        matchType: resolution.matchType,
        provenanceLabel: resolution.provenanceLabel,
        uncachedInputTokens: delta.uncachedInputTokens,
        cacheWriteTokens: delta.cacheWriteTokens,
        cacheReadTokens: delta.cacheReadTokens,
        outputTokens: delta.outputTokens,
        thinkingTokens: delta.thinkingTokens,
        costUSD: receipt.totalPromptCostUSD,
        isSubagent: delta.isSubagent,
      });
    }

    // Independent per-session/window lossless accumulation derived from totalSpentUSD
    const prevSessionMetrics = computeLiveItemMetrics(
      sessionBucket.totalSpentUSD,
      activeItem.priceUSD,
    );
    const nextSessionTotal = Number(
      (sessionBucket.totalSpentUSD + deltaCostUSD).toFixed(10),
    );
    const nextSessionMetrics = computeLiveItemMetrics(
      nextSessionTotal,
      activeItem.priceUSD,
    );
    const sessionSpawnCount = Math.max(
      0,
      nextSessionMetrics.count - prevSessionMetrics.count,
    );

    // Aggregate global lossless accumulation across all sessions
    const nextGlobalTotal = Number((state.totalSpentUSD + deltaCostUSD).toFixed(10));
    const nextGlobalMetrics = computeLiveItemMetrics(
      nextGlobalTotal,
      activeItem.priceUSD,
    );

    if (deltaCostUSD > 0 || recordedTurns.length > 0) {
      sessionBucket.accumulatedUSD = nextSessionMetrics.remainderUSD;
      sessionBucket.sessionCount = nextSessionMetrics.count;
      sessionBucket.totalSpentUSD = nextSessionTotal;
      sessionBucket.totalInputTokens += deltaInput;
      sessionBucket.totalCacheWriteTokens += deltaCacheWrite;
      sessionBucket.totalCacheReadTokens += deltaCacheRead;
      sessionBucket.totalOutputTokens += deltaOutput;
      sessionBucket.totalThinkingTokens += deltaThinking;
      sessionBucket.lastModel = latestModel;
      sessionBucket.provenanceLabel = latestProvenance;
      sessionBucket.updatedAt = new Date().toISOString();

      state.accumulatedUSD = nextGlobalMetrics.remainderUSD;
      state.sessionCount = nextGlobalMetrics.count;
      state.totalSpentUSD = nextGlobalTotal;
      state.totalInputTokens += deltaInput;
      state.totalCacheWriteTokens += deltaCacheWrite;
      state.totalCacheReadTokens += deltaCacheRead;
      state.totalOutputTokens += deltaOutput;
      state.totalThinkingTokens += deltaThinking;
      state.recentTurns = [...recordedTurns.reverse(), ...state.recentTurns].slice(
        0,
        MAX_RECENT_TURNS,
      );

      const prevPending =
        state.pendingTurn && state.pendingTurn.conversationId === conversationId
          ? state.pendingTurn
          : {
              conversationId,
              uncachedInputTokens: 0,
              cacheWriteTokens: 0,
              cacheReadTokens: 0,
              outputTokens: 0,
              thinkingTokens: 0,
              costUSD: 0,
              subagentStepCount: 0,
              model: latestModel,
              provenanceLabel: latestProvenance,
              spawnedInTurn: 0,
            };

      state.pendingTurn = {
        ...prevPending,
        uncachedInputTokens: prevPending.uncachedInputTokens + deltaInput,
        cacheWriteTokens: prevPending.cacheWriteTokens + deltaCacheWrite,
        cacheReadTokens: prevPending.cacheReadTokens + deltaCacheRead,
        outputTokens: prevPending.outputTokens + deltaOutput,
        thinkingTokens: prevPending.thinkingTokens + deltaThinking,
        costUSD: Number((prevPending.costUSD + deltaCostUSD).toFixed(10)),
        subagentStepCount: prevPending.subagentStepCount + subagentStepCount,
        model: latestModel,
        provenanceLabel: latestProvenance,
        spawnedInTurn: prevPending.spawnedInTurn + sessionSpawnCount,
      };
    }

    let quota = state.lastQuotaSnapshot;
    if (!deps.skipQuotaFetch && (readResult.isTerminalTurn || eventName === 'Stop')) {
      if (deps.quotaFetcher) {
        quota = await deps.quotaFetcher(state.lastQuotaSnapshot, false);
        state.lastQuotaSnapshot = quota;
      } else {
        const ageMs = quota?.fetchedAt
          ? Date.now() - Date.parse(quota.fetchedAt)
          : Number.POSITIVE_INFINITY;
        if (!Number.isFinite(ageMs) || ageMs >= 60_000) {
          triggerBackgroundQuotaRefresh(dataDir, deps.pluginRoot);
        }
      }
    }

    const deltaTokens =
      deltaInput + deltaCacheWrite + deltaCacheRead + deltaOutput + deltaThinking;

    if (deltaTokens > 0 || sessionSpawnCount > 0) {
      const overlayEvent: OverlayEvent = {
        type: 'turn_delta',
        timestamp: new Date().toISOString(),
        sessionKey,
        appId,
        windowAddress,
        deltaCostUSD,
        deltaTokens,
        model: latestModel,
        provenanceLabel: latestProvenance,
        spawnCount: sessionSpawnCount,
        accumulatedUSD: sessionBucket.accumulatedUSD,
        sessionCount: sessionBucket.sessionCount,
        totalSpentUSD: sessionBucket.totalSpentUSD,
        fillRatio: nextSessionMetrics.fillRatio,
        item: activeItem,
        quota,
        config: {
          currency: config.currency,
          vndRate: config.vndRate,
          theme: config.theme,
          language: config.language,
          uiScale: config.uiScale,
          reducedFx: config.reducedFx,
          audio: config.audio,
          alwaysShowIcon: config.alwaysShowIcon,
          offlineManualPricing: config.offlineManualPricing,
          showCountBadge: config.showCountBadge,
          fallDistancePx: config.fallDistancePx,
          defaultIconAnchor: config.defaultIconAnchor,
          windowIconOffsets: config.windowIconOffsets,
          hiddenIcons: config.hiddenIcons,
          components: config.components,
        },
      };
      await sender(overlayEvent);
    }

    // Inline terminal text is OFF by default; only emitted if explicitly enabled
    let output: HookOutputPayload = {};
    if (
      eventName === 'PostInvocation' &&
      config.inlineCardEnabled &&
      readResult.isTerminalTurn &&
      state.pendingTurn &&
      state.pendingTurn.costUSD > 0
    ) {
      const pending = state.pendingTurn;
      const md = renderInlineMarkdownCard({
        itemName: activeItem.name,
        itemPriceUSD: activeItem.priceUSD,
        fillRatio:
          activeItem.priceUSD > 0
            ? Math.min(0.999999, sessionBucket.accumulatedUSD / activeItem.priceUSD)
            : 0,
        accumulatedUSD: sessionBucket.accumulatedUSD,
        sessionCount: sessionBucket.sessionCount,
        totalSpentUSD: sessionBucket.totalSpentUSD,
        turnCostUSD: pending.costUSD,
        turnUncachedInput: pending.uncachedInputTokens,
        turnCacheRead: pending.cacheReadTokens,
        turnOutput: pending.outputTokens + pending.thinkingTokens,
        subagentStepCount: pending.subagentStepCount,
        model: pending.model,
        provenanceLabel: pending.provenanceLabel,
        spawnedInTurn: pending.spawnedInTurn,
        currency: config.currency,
        vndRate: config.vndRate,
        quota,
      });
      state.pendingTurn = null;
      output = {
        injectSteps: [
          {
            systemMessage: {
              systemMessage: '',
              metadata: {
                user_markdown: md,
              },
            },
          },
        ],
      };
    } else if (readResult.isTerminalTurn) {
      state.pendingTurn = null;
    }

    savePluginState(state, dataDir);
    return output;
  } catch {
    return {};
  }
}

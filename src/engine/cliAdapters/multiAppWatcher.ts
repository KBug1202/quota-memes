import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeLiveItemMetrics } from '../accumulator';
import { resolveCliModelPricing } from '../cliModelMapper';
import { calculateCostReceipt } from '../pricingMath';
import { antigravityAdapter } from './antigravityAdapter';
import { claudeCodeAdapter } from './claudeCodeAdapter';
import { codexAdapter } from './codexAdapter';
import { geminiCliAdapter } from './geminiCliAdapter';
import { sendOverlayEvent } from './hookProcessor';
import { ideExtAdapter } from './ideExtAdapter';
import {
  getActiveCatalogItem,
  getDataDir,
  getOrCreateSessionBucket,
  loadPluginConfig,
  loadPluginState,
  savePluginState,
} from './pluginState';
import type {
  CliTranscriptAdapter,
  OverlayEvent,
  TrackedAppId,
} from './types';
import { scanActiveAiWindows } from './windowMatcher';

interface WatchedCandidate {
  appId: TrackedAppId;
  sessionKey: string;
  conversationId: string;
  filePath: string;
  adapter: CliTranscriptAdapter;
  mtimeMs: number;
  size: number;
}

function collectRecentFiles(
  rootDir: string,
  maxDepth: number,
  matcher: (fullPath: string) => boolean,
  maxAgeMs: number,
): Array<{ filePath: string; mtimeMs: number; size: number }> {
  const results: Array<{ filePath: string; mtimeMs: number; size: number }> = [];
  if (!fs.existsSync(rootDir)) return results;
  const now = Date.now();

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && matcher(full)) {
        try {
          const st = fs.statSync(full);
          if (now - st.mtimeMs <= maxAgeMs) {
            results.push({ filePath: full, mtimeMs: st.mtimeMs, size: st.size });
          }
        } catch {
          // ignore
        }
      }
    }
  };

  walk(rootDir, 0);
  return results;
}

function discoverCandidates(maxAgeMs: number): WatchedCandidate[] {
  const home = os.homedir();
  const out: WatchedCandidate[] = [];

  // 1. Antigravity Desktop / IDE
  for (const sub of ['antigravity', 'antigravity-ide']) {
    const dir = path.join(home, '.gemini', sub, 'brain');
    for (const f of collectRecentFiles(
      dir,
      4,
      (p) => p.endsWith('transcript.jsonl'),
      maxAgeMs,
    )) {
      const convId = path.basename(path.dirname(path.dirname(path.dirname(f.filePath))));
      out.push({
        appId: 'antigravity-desktop',
        sessionKey: `agy-desktop:${convId}`,
        conversationId: convId,
        filePath: f.filePath,
        adapter: antigravityAdapter,
        mtimeMs: f.mtimeMs,
        size: f.size,
      });
    }
  }

  // 2. Claude Code CLI
  for (const f of collectRecentFiles(
    path.join(home, '.claude', 'projects'),
    3,
    (p) => p.endsWith('.jsonl'),
    maxAgeMs,
  )) {
    const id = path.basename(f.filePath, '.jsonl');
    out.push({
      appId: 'claude-code-cli',
      sessionKey: `claude:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: claudeCodeAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size,
    });
  }

  // 3. OpenAI Codex CLI
  for (const f of collectRecentFiles(
    path.join(home, '.codex', 'sessions'),
    4,
    (p) => p.endsWith('.jsonl'),
    maxAgeMs,
  )) {
    const id = path.basename(f.filePath, '.jsonl');
    out.push({
      appId: 'codex-cli',
      sessionKey: `codex:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: codexAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size,
    });
  }

  // 4. Gemini CLI
  for (const f of collectRecentFiles(
    path.join(home, '.gemini', 'tmp'),
    4,
    (p) => p.includes('/chats/') && p.endsWith('.json'),
    maxAgeMs,
  )) {
    const id = path.basename(f.filePath, '.json');
    out.push({
      appId: 'gemini-cli',
      sessionKey: `gemini-cli:${id}`,
      conversationId: id,
      filePath: f.filePath,
      adapter: geminiCliAdapter,
      mtimeMs: f.mtimeMs,
      size: f.size,
    });
  }

  // 5. VS Code / Cursor (Cline / Roo Code)
  for (const [editor, appId] of [
    ['Code', 'vscode-ext'] as const,
    ['Cursor', 'cursor-ext'] as const,
  ]) {
    for (const ext of ['saoudrizwan.claude-dev', 'rooveterinaryinc.roo-cline']) {
      const tasksDir = path.join(
        home,
        '.config',
        editor,
        'User',
        'globalStorage',
        ext,
        'tasks',
      );
      for (const f of collectRecentFiles(
        tasksDir,
        3,
        (p) => p.endsWith('ui_messages.json'),
        maxAgeMs,
      )) {
        const taskId = path.basename(path.dirname(f.filePath));
        out.push({
          appId,
          sessionKey: `${appId}:${taskId}`,
          conversationId: taskId,
          filePath: f.filePath,
          adapter: ideExtAdapter,
          mtimeMs: f.mtimeMs,
          size: f.size,
        });
      }
    }
  }

  return out;
}

function acquireWatcherPidLock(): () => void {
  const runtimeDir = process.env.XDG_RUNTIME_DIR?.trim() || os.tmpdir();
  const pidFile = path.join(runtimeDir, 'quota-memes-watch.pid');
  try {
    if (fs.existsSync(pidFile)) {
      const oldPid = Number.parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
      if (Number.isFinite(oldPid) && oldPid > 1 && oldPid !== process.pid) {
        try {
          process.kill(oldPid, 'SIGTERM');
        } catch {
          // Old watcher already gone
        }
      }
    }
    fs.writeFileSync(pidFile, String(process.pid), 'utf8');
  } catch {
    // Best-effort PID lock
  }
  return () => {
    try {
      if (fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid)) {
        fs.unlinkSync(pidFile);
      }
    } catch {
      // ignore
    }
  };
}

export async function runMultiAppWatcher(pollMs = 2500): Promise<void> {
  const releaseLock = acquireWatcherPidLock();
  const expectedParentPid = Number.parseInt(
    process.env.QUOTA_MEMES_WATCH_PARENT_PID ?? '',
    10,
  );
  const dataDir = getDataDir();
  const seenFileState = new Map<string, { mtimeMs: number; size: number }>();

  // Cold-start seed: mark existing recent files as already parsed so startup never floods rain
  const initialState = loadPluginState(dataDir);
  let seeded = false;
  for (const cand of discoverCandidates(1000 * 60 * 60 * 6)) {
    seenFileState.set(cand.filePath, { mtimeMs: cand.mtimeMs, size: cand.size });
    const res = cand.adapter.readTurnDeltas(
      {
        conversationId: cand.conversationId,
        transcriptPath: cand.filePath,
        includeSubagents: false,
      },
      initialState.cursors,
    );
    initialState.cursors = res.updatedCursors;
    seeded = true;
  }
  if (seeded) {
    savePluginState(initialState, dataDir);
  }

  const tick = async () => {
    try {
      const candidates = discoverCandidates(1000 * 60 * 10);
      const changed: WatchedCandidate[] = [];
      for (const cand of candidates) {
        const prev = seenFileState.get(cand.filePath);
        if (!prev || prev.mtimeMs !== cand.mtimeMs || prev.size !== cand.size) {
          seenFileState.set(cand.filePath, { mtimeMs: cand.mtimeMs, size: cand.size });
          changed.push(cand);
        }
      }
      if (changed.length === 0) return;

      const config = loadPluginConfig(dataDir);
      const state = loadPluginState(dataDir);
      const activeItem = getActiveCatalogItem(config, dataDir);
      const activeWindows = scanActiveAiWindows();
      let dirty = false;

      for (const cand of changed) {
        const res = cand.adapter.readTurnDeltas(
          {
            conversationId: cand.conversationId,
            transcriptPath: cand.filePath,
            includeSubagents: false,
          },
          state.cursors,
        );
        state.cursors = res.updatedCursors;
        if (res.deltas.length === 0) continue;

        const matchingWin = activeWindows.find((w) => w.appId === cand.appId);
        let deltaCostUSD = 0;
        let deltaTokens = 0;
        let latestModel = res.latestMainModel ?? 'unknown-model';
        let latestProvenance = 'Snapshot Chuẩn';

        for (const d of res.deltas) {
          const resolved = resolveCliModelPricing(
            d.model,
            config.pricingModels,
            config.modelOverrides,
          );
          const receipt = calculateCostReceipt(
            {
              uncachedInputTokens: d.uncachedInputTokens,
              cacheWriteTokens: d.cacheWriteTokens,
              cacheReadTokens: d.cacheReadTokens,
              outputTokens: d.outputTokens,
              thinkingTokens: d.thinkingTokens,
              agenticTurns: 1,
            },
            resolved.pricing,
          );
          deltaCostUSD += receipt.totalPromptCostUSD;
          deltaTokens +=
            d.uncachedInputTokens +
            d.cacheWriteTokens +
            d.cacheReadTokens +
            d.outputTokens +
            d.thinkingTokens;
          latestModel = d.model;
          latestProvenance = resolved.provenanceLabel;

          state.totalInputTokens += d.uncachedInputTokens;
          state.totalCacheWriteTokens += d.cacheWriteTokens;
          state.totalCacheReadTokens += d.cacheReadTokens;
          state.totalOutputTokens += d.outputTokens;
          state.totalThinkingTokens += d.thinkingTokens;
        }

        const bucket = getOrCreateSessionBucket(state, cand.sessionKey, {
          appId: cand.appId,
          label: `${cand.appId} · ${cand.conversationId.slice(0, 8)}`,
          windowAddress: matchingWin?.address,
          lastModel: latestModel,
          provenanceLabel: latestProvenance,
        });

        const prevBucket = computeLiveItemMetrics(bucket.totalSpentUSD, activeItem.priceUSD);
        const nextBucketTotal = Number((bucket.totalSpentUSD + deltaCostUSD).toFixed(10));
        const nextBucket = computeLiveItemMetrics(nextBucketTotal, activeItem.priceUSD);
        const bucketSpawnCount = Math.max(0, nextBucket.count - prevBucket.count);
        bucket.accumulatedUSD = nextBucket.remainderUSD;
        bucket.sessionCount = nextBucket.count;
        bucket.totalSpentUSD = nextBucketTotal;
        if (matchingWin?.address) {
          state.windowToSession[matchingWin.address] = cand.sessionKey;
        }

        // Update global aggregate losslessly from totalSpentUSD
        const nextGlobalTotal = Number((state.totalSpentUSD + deltaCostUSD).toFixed(10));
        const nextGlobal = computeLiveItemMetrics(nextGlobalTotal, activeItem.priceUSD);
        state.accumulatedUSD = nextGlobal.remainderUSD;
        state.sessionCount = nextGlobal.count;
        state.totalSpentUSD = nextGlobalTotal;
        dirty = true;

        const ev: OverlayEvent = {
          type: 'turn_delta',
          timestamp: new Date().toISOString(),
          sessionKey: cand.sessionKey,
          appId: cand.appId,
          windowAddress: matchingWin?.address,
          deltaCostUSD,
          deltaTokens,
          model: latestModel,
          provenanceLabel: latestProvenance,
          spawnCount: bucketSpawnCount,
          accumulatedUSD: bucket.accumulatedUSD,
          sessionCount: bucket.sessionCount,
          totalSpentUSD: bucket.totalSpentUSD,
          fillRatio: nextBucket.fillRatio,
          item: activeItem,
          quota: state.lastQuotaSnapshot,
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
        await sendOverlayEvent(ev);
      }

      if (dirty) {
        savePluginState(state, dataDir);
      }
    } catch {
      // Watcher must never crash
    }
  };

  const intervalId = setInterval(() => {
    if (
      Number.isFinite(expectedParentPid) &&
      expectedParentPid > 1 &&
      process.ppid !== expectedParentPid
    ) {
      try {
        process.kill(expectedParentPid, 0);
      } catch {
        clearInterval(intervalId);
        releaseLock();
        process.exit(0);
      }
    }
    void tick();
  }, pollMs);

  // Keep process alive until SIGTERM/SIGINT
  await new Promise<void>((resolve) => {
    const stop = () => {
      clearInterval(intervalId);
      releaseLock();
      resolve();
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  });
}

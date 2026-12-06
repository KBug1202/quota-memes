import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatCompactTokens,
  processHookEvent,
  renderProgressBar,
  sendOverlayEvent,
} from '../engine/cliAdapters/hookProcessor';
import { runMultiAppWatcher } from '../engine/cliAdapters/multiAppWatcher';
import {
  getActiveCatalogItem,
  getAllCatalogItems,
  getDataDir,
  getOverlaySocketPath,
  loadCustomItemsFile,
  loadPluginConfig,
  loadPluginState,
  resetSessionState,
  resetSingleSessionState,
  savePluginConfig,
  savePluginState,
} from '../engine/cliAdapters/pluginState';
import type { OverlayConfigSlice, RelativeAnchor } from '../engine/cliAdapters/types';
import {
  fetchAgyUsageQuota,
  formatQuotaSummaryLine,
} from '../engine/cliAdapters/usageQuota';
import { scanActiveAiWindows } from '../engine/cliAdapters/windowMatcher';
import { computeLiveItemMetrics } from '../engine/accumulator';
import { syncModelPrices } from '../engine/priceRegistry';
import { formatMoney } from '../engine/pricingMath';
import {
  createCustomSoundBundle,
  isBuiltInBundleId,
  normalizeAudioBundles,
} from '../engine/soundBundles';
import type {
  AudioTimbre,
  ComponentVisibilityConfig,
  CurrencyCode,
  CustomSoundSlot,
  LanguageCode,
  PricingRegistryId,
  SoundBundleFallback,
  ThemeMode,
} from '../types/models';

const PYTHON_BIN = process.platform === 'win32' ? 'python' : 'python3';

function resolvePluginRoot(): string {
  if (process.env.QUOTA_MEMES_PLUGIN_ROOT) {
    return process.env.QUOTA_MEMES_PLUGIN_ROOT;
  }
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(scriptDir, '..');
}

function toOverlayConfigSlice(
  config: ReturnType<typeof loadPluginConfig>,
): OverlayConfigSlice {
  return {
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
  };
}

function printHelp(lang: LanguageCode = 'vi'): void {
  const help =
    lang === 'en'
      ? [
          'Quota Memes — CLI (quota-meme)',
          '',
          'Usage:',
          '  quota-meme status [--json] [--no-quota] [--refresh-quota]',
          '  quota-meme apps [--json]                       List tracked AI CLI/Desktop windows',
          '  quota-meme item [id | list]                    List or switch active conversion item',
          '  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|custom <slot> <file|clear>|test]',
          '  quota-meme lang <vi | en>                      Switch language (Vietnamese / English)',
          '  quota-meme always-show <on | off>              Always show item on screen (even at 0 tokens)',
          '  quota-meme offline <on | off>                  Offline manual pricing mode (block OpenRouter)',
          '  quota-meme icon-size <44-112>                  Set overlay icon size in pixels',
          '  quota-meme icon-opacity <35-100>               Set overlay icon opacity (%)',
          '  quota-meme icon <list|hide <key>|show <key|all>> Hide or restore individual window icons',
          '  quota-meme component <key> <on | off>          Toggle any visible UI/overlay component',
          '  quota-meme fall <px | bottom>                  Set max fall height (0/bottom = window floor)',
          '  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>',
          '  quota-meme badge|inline|reduced-fx <on | off>  Toggle display flags',
          '  quota-meme theme <light | dark>                Switch Light / Dark theme',
          '  quota-meme currency <usd | vnd>                Switch display currency',
          '  quota-meme sync [--apply]                      Sync model prices from OpenRouter',
          '  quota-meme lock | unlock                       Lock / unlock pricing',
          '  quota-meme reset [sessionKey | all] [--json]   Reset one or all sessions',
          '  quota-meme studio                              Open native Settings window (Linux GTK / Windows)',
          '  quota-meme overlay start|stop|status|test [N] [windowAddr]',
        ]
      : [
          'Xưởng Quy Đổi Token — CLI (quota-meme)',
          '',
          'Cách dùng:',
          '  quota-meme status [--json] [--no-quota] [--refresh-quota]',
          '  quota-meme apps [--json]                       Liệt kê các cửa sổ AI CLI/Desktop đang mở',
          '  quota-meme item [id | list]                    Xem danh sách hoặc đổi vật phẩm quy đổi',
          '  quota-meme audio [mute|unmute|volume <0-100>|timbre <water|wood-paper|arcade-8bit|minimal>|ui|progress|bounce <on|off>|custom <slot> <file|clear>|test]',
          '  quota-meme lang <vi | en>                      Chuyển ngôn ngữ Tiếng Việt / English',
          '  quota-meme always-show <on | off>              Luôn hiện icon trên màn hình (kể cả 0 token)',
          '  quota-meme offline <on | off>                  Chế độ Ngoại tuyến (tắt đồng bộ OpenRouter)',
          '  quota-meme icon-size <44-112>                  Chỉnh kích thước icon Overlay (px)',
          '  quota-meme icon-opacity <35-100>               Chỉnh độ rõ nét icon (%)',
          '  quota-meme icon <list|hide <key>|show <key|all>> Ẩn hoặc hiện lại từng icon riêng lẻ',
          '  quota-meme component <key> <on | off>          Bật / tắt từng component hiển thị',
          '  quota-meme fall <px | bottom>                  Chỉnh độ cao rơi (bottom/0 = chạm đáy)',
          '  quota-meme position <top-right|bottom-right|top-left|bottom-left|reset>',
          '  quota-meme badge|inline|reduced-fx <on | off>  Bật / tắt các tùy chọn hiển thị',
          '  quota-meme theme <light | dark>                Đổi giao diện Sáng / Tối',
          '  quota-meme currency <usd | vnd>                Đổi đơn vị tiền tệ hiển thị',
          '  quota-meme sync [--apply]                      Đồng bộ bảng giá từ OpenRouter',
          '  quota-meme lock | unlock                       Khóa / mở khóa bảng giá',
          '  quota-meme reset [sessionKey | all] [--json]   Đặt lại 1 phiên hoặc toàn bộ phiên',
          '  quota-meme studio                              Mở cửa sổ Cài đặt Native (Linux GTK / Windows)',
          '  quota-meme overlay start|stop|status|test [N] [windowAddr]',
        ];
  process.stdout.write(`${help.join('\n')}\n`);
}

async function notifyConfigChanged(): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  await sendOverlayEvent({
    type: 'config_updated',
    config: {
      ...toOverlayConfigSlice(config),
      selectedItemId: config.selectedItemId,
    },
    item,
  });
}

async function handleStatus(args: string[]): Promise<void> {
  const asJson = args.includes('--json');
  const refreshQuota = args.includes('--refresh-quota');
  const noQuota = args.includes('--no-quota');
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const state = loadPluginState(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  const customItems = loadCustomItemsFile(dataDir);

  let quota = state.lastQuotaSnapshot;
  if (!noQuota) {
    quota = await fetchAgyUsageQuota(state.lastQuotaSnapshot, {
      forceRefresh: refreshQuota,
    });
    if (quota) {
      state.lastQuotaSnapshot = quota;
      savePluginState(state, dataDir);
    }
  }

  const overlayRunning = await sendOverlayEvent({ type: 'ping' });

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ config, state, item, customItems, overlayRunning }, null, 2)}\n`,
    );
    return;
  }

  const liveGlobal =
    state.totalSpentUSD > 0
      ? computeLiveItemMetrics(state.totalSpentUSD, item.priceUSD)
      : {
          count: state.sessionCount,
          remainderUSD: state.accumulatedUSD,
          fillRatio:
            item.priceUSD > 0 ? Math.min(0.9999, state.accumulatedUSD / item.priceUSD) : 0,
        };
  const fillRatio = liveGlobal.fillRatio;
  const pct = Math.round(fillRatio * 100);
  const bar = renderProgressBar(fillRatio, 12);
  const quotaLine = formatQuotaSummaryLine(quota);
  const sessionCountActive = Object.keys(state.sessions).length;
  const fallLabel =
    config.fallDistancePx > 0 ? `${config.fallDistancePx}px (mờ giữa chừng)` : 'Chạm đáy cửa sổ';

  const lines = [
    `◆ XƯỞNG QUOTA · ${item.name} (${formatMoney(item.priceUSD, config.currency, config.vndRate)})`,
    `  Tổng hợp: ${bar} ${pct}% · +${liveGlobal.count} món · ${sessionCountActive} phiên độc lập`,
    `  Chi phí:  ${formatMoney(state.totalSpentUSD, config.currency, config.vndRate)} · In ${formatCompactTokens(state.totalInputTokens)} · Cache ${formatCompactTokens(state.totalCacheReadTokens)} · Out ${formatCompactTokens(state.totalOutputTokens + state.totalThinkingTokens)}`,
    `  Hạn mức:  ${quotaLine || 'Chưa có dữ liệu agy usage'}`,
    `  Hiển thị: Overlay ${overlayRunning ? 'Đang chạy' : 'Đã tắt'} · Rơi: ${fallLabel} · Số đếm: ${config.showCountBadge ? 'Bật' : 'Tắt'} · Thẻ chữ CLI: ${config.inlineCardEnabled ? 'Bật' : 'Tắt'}`,
    `  Âm thanh: ${config.audio.muted ? 'Tắt' : `${config.audio.masterVolume}% (${config.audio.timbre})`} · UI:${config.audio.enableUiTactile ? 'Bật' : 'Tắt'} · Chốt:${config.audio.enableProgressAndStamp ? 'Bật' : 'Tắt'} · Mưa:${config.audio.enableRainBounce ? 'Bật' : 'Tắt'}`,
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function handleApps(args: string[]): Promise<void> {
  const asJson = args.includes('--json');
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const state = loadPluginState(dataDir);
  const item = getActiveCatalogItem(config, dataDir);
  const windows = scanActiveAiWindows();

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ windows, sessions: state.sessions, windowToSession: state.windowToSession }, null, 2)}\n`,
    );
    return;
  }

  if (windows.length === 0) {
    process.stdout.write('Không phát hiện cửa sổ AI CLI/Desktop nào đang mở trên Hyprland.\n');
    return;
  }

  process.stdout.write(`Phát hiện ${windows.length} cửa sổ AI đang mở:\n`);
  for (const w of windows) {
    const sKey = state.windowToSession[w.address];
    const bucket = sKey ? state.sessions[sKey] : undefined;
    const liveBucket =
      bucket && bucket.totalSpentUSD > 0
        ? computeLiveItemMetrics(bucket.totalSpentUSD, item.priceUSD)
        : null;
    const pct = liveBucket
      ? Math.round(liveBucket.fillRatio * 100)
      : bucket && item.priceUSD > 0
        ? Math.round(Math.min(0.9999, bucket.accumulatedUSD / item.priceUSD) * 100)
        : 0;
    const count = liveBucket ? liveBucket.count : (bucket?.sessionCount ?? 0);
    process.stdout.write(
      `  - [${w.appId}] ${w.address} (ws:${w.workspaceId} ${w.width}x${w.height}) · ${pct}% · +${count} ${item.name}\n`,
    );
  }
}

async function handleItem(args: string[]): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const all = getAllCatalogItems(dataDir);
  const target = args[0];

  if (!target || target === 'list') {
    for (const it of all) {
      const marker = it.id === config.selectedItemId ? '*' : ' ';
      const money = formatMoney(it.priceUSD, config.currency, config.vndRate);
      process.stdout.write(`${marker} ${it.id.padEnd(16)} ${it.name} (${money})\n`);
    }
    return;
  }

  const found = all.find(
    (it) =>
      it.id.toLowerCase() === target.toLowerCase() ||
      it.name.toLowerCase() === target.toLowerCase(),
  );
  if (!found) {
    process.stderr.write(`Không tìm thấy vật phẩm "${target}". Chạy "quota-meme item list" để xem danh sách.\n`);
    process.exitCode = 1;
    return;
  }

  config.selectedItemId = found.id;
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `Đã chọn vật phẩm: ${found.name} (${formatMoney(found.priceUSD, config.currency, config.vndRate)})\n`,
  );
}

function parseOnOff(val: string | undefined): boolean | null {
  if (!val) return null;
  const v = val.toLowerCase();
  if (['on', 'true', '1', 'bat', 'bật', 'enable'].includes(v)) return true;
  if (['off', 'false', '0', 'tat', 'tắt', 'disable'].includes(v)) return false;
  return null;
}

async function handleAudio(args: string[]): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const sub = (args[0] || '').toLowerCase();

  if (!sub || sub === 'status') {
    const a = config.audio;
    process.stdout.write(
      `Âm thanh: ${a.muted ? 'Đang tắt' : `Đang bật (${a.masterVolume}%)`} · Chất âm: ${a.timbre} · UI: ${a.enableUiTactile ? 'Bật' : 'Tắt'} · Tích lũy/Chốt: ${a.enableProgressAndStamp ? 'Bật' : 'Tắt'} · Mưa nảy: ${a.enableRainBounce ? 'Bật' : 'Tắt'}\n`,
    );
    return;
  }

  if (sub === 'mute' || sub === 'off') {
    config.audio.muted = true;
  } else if (sub === 'unmute' || sub === 'on') {
    config.audio.muted = false;
  } else if (sub === 'volume' || sub === 'vol') {
    const v = Number.parseInt(args[1] ?? '', 10);
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      process.stderr.write('Âm lượng phải là số từ 0 đến 100.\n');
      process.exitCode = 1;
      return;
    }
    config.audio.masterVolume = v;
    if (v > 0) config.audio.muted = false;
  } else if (sub === 'bundle' || sub === 'pack') {
    config.audio = normalizeAudioBundles(config.audio);
    const bundles = config.audio.soundBundles!;
    const action = (args[1] || 'list').toLowerCase();

    if (action === 'list') {
      for (const b of Object.values(bundles)) {
        const mark = b.id === config.audio.activeBundleId ? '*' : ' ';
        const filesCount = Object.keys(b.customFiles).length;
        process.stdout.write(
          ` ${mark} ${b.id.padEnd(20)} ${b.name} (${b.isCustom ? `custom, fallback=${b.baseStyle}` : 'built-in'}, ${filesCount} file)\n`,
        );
      }
      return;
    }

    if (action === 'create') {
      const fbIdx = args.indexOf('--fallback');
      const fallbackRaw = fbIdx >= 0 && args[fbIdx + 1] ? args[fbIdx + 1].toLowerCase() : 'silent';
      const fallback: SoundBundleFallback =
        fallbackRaw === 'silent' || isBuiltInBundleId(fallbackRaw)
          ? (fallbackRaw as SoundBundleFallback)
          : 'silent';
      const nameTokens = args.slice(2).filter((_a, i) => {
        const absIdx = i + 2;
        return absIdx !== fbIdx && absIdx !== fbIdx + 1;
      });
      const bundleName = nameTokens.join(' ').trim();
      if (!bundleName) {
        process.stderr.write('Usage: quota-meme audio bundle create <name> [--fallback silent|water|wood-paper|arcade-8bit|minimal]\n');
        process.exitCode = 1;
        return;
      }
      const created = createCustomSoundBundle(bundleName, fallback);
      bundles[created.id] = created;
      config.audio.activeBundleId = created.id;
      config.audio = normalizeAudioBundles(config.audio);
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã tạo & kích hoạt gói âm thanh "${created.name}" (${created.id}, fallback=${created.baseStyle}).\n`);
      return;
    }

    if (action === 'delete') {
      const targetId = args[2] || '';
      if (!targetId || isBuiltInBundleId(targetId) || !bundles[targetId]) {
        process.stderr.write('Chỉ có thể xóa gói tùy chỉnh tồn tại (không thể xóa 4 gói mẫu).\n');
        process.exitCode = 1;
        return;
      }
      const py = path.join(resolvePluginRoot(), 'native', 'audio_foley.py');
      if (fs.existsSync(py)) {
        try {
          execFileSync(PYTHON_BIN, [py, '--delete-bundle', targetId], {
            env: { ...process.env, QUOTA_MEMES_HOME: dataDir },
          });
        } catch {
          // ignore
        }
      }
      delete bundles[targetId];
      if (config.audio.activeBundleId === targetId) {
        config.audio.activeBundleId = 'water';
      }
      config.audio = normalizeAudioBundles(config.audio);
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã xóa gói âm thanh "${targetId}".\n`);
      return;
    }

    // Switch active bundle by id
    const targetId = args[1] || '';
    if (!bundles[targetId]) {
      process.stderr.write(`Không tìm thấy gói âm thanh "${targetId}". Chạy "quota-meme audio bundle list".\n`);
      process.exitCode = 1;
      return;
    }
    config.audio.activeBundleId = targetId;
    config.audio = normalizeAudioBundles(config.audio);
  } else if (sub === 'timbre' || sub === 'profile' || sub === 'style') {
    const raw = (args[1] || '').toLowerCase();
    const map: Record<string, AudioTimbre> = {
      water: 'water',
      nuoc: 'water',
      'nước': 'water',
      'wood-paper': 'wood-paper',
      wood: 'wood-paper',
      moc: 'wood-paper',
      'arcade-8bit': 'arcade-8bit',
      '8bit': 'arcade-8bit',
      arcade: 'arcade-8bit',
      minimal: 'minimal',
      toigian: 'minimal',
    };
    const next = map[raw];
    if (!next) {
      process.stderr.write('Chất âm hợp lệ / Valid timbres: water | wood-paper | arcade-8bit | minimal.\n');
      process.exitCode = 1;
      return;
    }
    config.audio.timbre = next;
    config.audio.activeBundleId = next;
    config.audio = normalizeAudioBundles(config.audio);
  } else if (sub === 'ui' || sub === 'progress' || sub === 'bounce') {
    const flag = parseOnOff(args[1]);
    if (flag === null) {
      process.stderr.write(`Vui lòng dùng "quota-meme audio ${sub} on|off".\n`);
      process.exitCode = 1;
      return;
    }
    if (sub === 'ui') config.audio.enableUiTactile = flag;
    if (sub === 'progress') config.audio.enableProgressAndStamp = flag;
    if (sub === 'bounce') config.audio.enableRainBounce = flag;
  } else if (sub === 'custom') {
    config.audio = normalizeAudioBundles(config.audio);
    const slot = (args[1] || '').toLowerCase() as CustomSoundSlot;
    const target = args[2];
    const bFlagIdx = args.indexOf('--bundle');
    const bundleId =
      bFlagIdx >= 0 && args[bFlagIdx + 1]
        ? args[bFlagIdx + 1]
        : config.audio.activeBundleId || 'water';
    if (!['ui', 'progress', 'stamp', 'bounce'].includes(slot) || !target) {
      process.stderr.write(
        'Cách dùng: quota-meme audio custom <ui|progress|stamp|bounce> <đường_dẫn_file | clear> [--bundle <id>]\n',
      );
      process.exitCode = 1;
      return;
    }
    const targetBundle = config.audio.soundBundles![bundleId];
    if (!targetBundle) {
      process.stderr.write(`Không tìm thấy gói âm thanh "${bundleId}".\n`);
      process.exitCode = 1;
      return;
    }
    const py = path.join(resolvePluginRoot(), 'native', 'audio_foley.py');
    if (['clear', 'reset', 'default', 'none', 'xoa', 'xóa'].includes(target.toLowerCase())) {
      if (fs.existsSync(py)) {
        try {
          execFileSync(PYTHON_BIN, [py, '--clear', slot, '--bundle', bundleId], {
            env: { ...process.env, QUOTA_MEMES_HOME: dataDir },
          });
        } catch {
          // ignore
        }
      }
      delete targetBundle.customFiles[slot];
      delete targetBundle.customFileNames[slot];
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã xóa âm thanh cá nhân kênh "${slot}" trong gói "${bundleId}".\n`);
      return;
    }
    try {
      const out = execFileSync(PYTHON_BIN, [py, '--import', slot, target, '--bundle', bundleId], {
        encoding: 'utf8',
        env: { ...process.env, QUOTA_MEMES_HOME: dataDir },
      });
      const parsed = JSON.parse(out.trim()) as { path: string; name: string };
      targetBundle.customFiles[slot] = parsed.path;
      targetBundle.customFileNames[slot] = parsed.name;
      savePluginConfig(config, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã gắn âm thanh cá nhân cho kênh "${slot}" trong gói "${bundleId}": ${parsed.name}\n`);
    } catch (err) {
      process.stderr.write(
        `Không thể nhập âm thanh cá nhân: ${err instanceof Error ? err.message : String(err)}\n`,
      );
      process.exitCode = 1;
    }
    return;
  } else if (sub === 'test') {
    const slot = args[1] || 'bundle';
    const pluginRoot = resolvePluginRoot();
    const py = path.join(pluginRoot, 'native', 'audio_foley.py');
    if (fs.existsSync(py)) {
      spawn(PYTHON_BIN, [py, '--preview', slot], {
        stdio: 'ignore',
        env: { ...process.env, QUOTA_MEMES_HOME: dataDir },
      });
      process.stdout.write(`Đang phát thử âm thanh "${slot}" (gói ${config.audio.activeBundleId ?? config.audio.timbre}, ${config.audio.masterVolume}%).\n`);
    }
    return;
  } else {
    process.stderr.write(`Lệnh audio không hợp lệ: "${sub}".\n`);
    process.exitCode = 1;
    return;
  }

  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `Đã cập nhật âm thanh: ${config.audio.muted ? 'Tắt' : `${config.audio.masterVolume}%`} · ${config.audio.timbre} (UI:${config.audio.enableUiTactile ? 'Bật' : 'Tắt'} · Chốt:${config.audio.enableProgressAndStamp ? 'Bật' : 'Tắt'} · Mưa:${config.audio.enableRainBounce ? 'Bật' : 'Tắt'})\n`,
  );
}

async function handleFall(args: string[]): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const raw = (args[0] || '').toLowerCase();

  if (!raw) {
    process.stdout.write(
      `Độ cao rơi hiện tại: ${config.fallDistancePx > 0 ? `${config.fallDistancePx}px (mờ dần giữa chừng)` : 'Chạm đáy cửa sổ CLI (0)'}\n`,
    );
    return;
  }

  if (['bottom', 'full', '0', 'day', 'đáy'].includes(raw)) {
    config.fallDistancePx = 0;
  } else {
    const px = Number.parseInt(raw.replace(/px$/i, ''), 10);
    if (!Number.isFinite(px) || px < 80 || px > 1200) {
      process.stderr.write('Độ cao rơi phải là "bottom" (0) hoặc từ 80 đến 1200 (px).\n');
      process.exitCode = 1;
      return;
    }
    config.fallDistancePx = px;
  }

  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(
    `Đã đặt độ cao rơi: ${config.fallDistancePx > 0 ? `${config.fallDistancePx}px (mờ dần rồi biến mất)` : 'Chạm đáy cửa sổ CLI'}.\n`,
  );
}

async function handlePosition(args: string[]): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  const preset = (args[0] || '').toLowerCase();

  const presets: Record<string, RelativeAnchor> = {
    'top-right': { relX: 0.93, relY: 0.08 },
    'bottom-right': { relX: 0.93, relY: 0.88 },
    'top-left': { relX: 0.05, relY: 0.08 },
    'bottom-left': { relX: 0.05, relY: 0.88 },
  };

  if (preset === 'reset') {
    config.defaultIconAnchor = presets['bottom-right'];
    config.windowIconOffsets = {};
    savePluginConfig(config, dataDir);
    await notifyConfigChanged();
    process.stdout.write('Đã đặt lại vị trí icon mặc định (góc dưới phải mỗi cửa sổ).\n');
    return;
  }

  const anchor = presets[preset];
  if (!anchor) {
    process.stderr.write('Vị trí hợp lệ: top-right | bottom-right | top-left | bottom-left | reset.\n');
    process.exitCode = 1;
    return;
  }

  config.defaultIconAnchor = anchor;
  config.windowIconOffsets = {};
  savePluginConfig(config, dataDir);
  await notifyConfigChanged();
  process.stdout.write(`Đã đặt vị trí mặc định icon: ${preset}.\n`);
}

async function handleOverlay(args: string[]): Promise<void> {
  const sub = args[0] || 'status';
  const pluginRoot = resolvePluginRoot();
  const isWin = process.platform === 'win32';
  const overlayPy = path.join(pluginRoot, 'native', isWin ? 'overlay_win.py' : 'overlay.py');
  const dataDir = getDataDir();

  if (sub === 'status') {
    const running = await sendOverlayEvent({ type: 'ping' });
    process.stdout.write(
      `Overlay: ${running ? 'Đang chạy' : 'Đã tắt'} (socket: ${getOverlaySocketPath()})\n`,
    );
    return;
  }

  if (sub === 'stop') {
    const stopped = await sendOverlayEvent({ type: 'quit' });
    process.stdout.write(stopped ? 'Đã gửi lệnh tắt Overlay.\n' : 'Overlay hiện không chạy.\n');
    return;
  }

  if (sub === 'start') {
    if (await sendOverlayEvent({ type: 'ping' })) {
      process.stdout.write('Overlay đã đang chạy.\n');
      return;
    }
    if (!fs.existsSync(overlayPy)) {
      process.stderr.write(`Không tìm thấy ${overlayPy}\n`);
      process.exitCode = 1;
      return;
    }
    const child = spawn(PYTHON_BIN, [overlayPy], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        QUOTA_MEMES_PLUGIN_ROOT: pluginRoot,
        QUOTA_MEMES_HOME: dataDir,
      },
    });
    child.unref();

    let ready = false;
    for (let i = 0; i < 15; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      if (await sendOverlayEvent({ type: 'ping' })) {
        ready = true;
        break;
      }
    }
    process.stdout.write(
      ready
        ? 'Đã khởi chạy Native Wayland/Hyprland Per-Window Overlay.\n'
        : 'Đã khởi chạy Overlay nền (đang nạp giao diện).\n',
    );
    return;
  }

  if (sub === 'test') {
    const count = Math.max(1, Math.min(200, Number.parseInt(args[1] ?? '3', 10) || 3));
    const windowAddress = args[2];
    const config = loadPluginConfig(dataDir);
    const item = getActiveCatalogItem(config, dataDir);
    const ok = await sendOverlayEvent({
      type: 'test_rain',
      spawnCount: count,
      windowAddress,
      item,
      config: toOverlayConfigSlice(config),
    });
    if (!ok) {
      process.stderr.write('Overlay chưa chạy. Hãy chạy "quota-meme overlay start" trước.\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`Đã gửi sự kiện thử mưa +${count} ${item.name} tới Overlay.\n`);
    return;
  }

  process.stderr.write(`Lệnh overlay không hợp lệ: "${sub}". Dùng start|stop|status|test.\n`);
  process.exitCode = 1;
}

async function handleStudio(): Promise<void> {
  const pluginRoot = resolvePluginRoot();
  const isWin = process.platform === 'win32';
  const studioPy = path.join(pluginRoot, 'native', isWin ? 'studio_win.py' : 'studio.py');
  if (!fs.existsSync(studioPy)) {
    process.stderr.write(`Không tìm thấy ${studioPy}\n`);
    process.exitCode = 1;
    return;
  }
  const child = spawn(PYTHON_BIN, [studioPy], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      QUOTA_MEMES_PLUGIN_ROOT: pluginRoot,
      QUOTA_MEMES_HOME: getDataDir(),
    },
  });
  child.unref();
  const cfg = loadPluginConfig(getDataDir());
  process.stdout.write(
    cfg.language === 'en'
      ? 'Opened native Settings window (zero web server).\n'
      : 'Đã mở cửa sổ Cài đặt Native (không chạy web server).\n',
  );
}

async function handleSync(args: string[]): Promise<void> {
  const dataDir = getDataDir();
  const config = loadPluginConfig(dataDir);
  if (config.offlineManualPricing) {
    process.stdout.write(
      config.language === 'en'
        ? 'Offline manual pricing mode is enabled — OpenRouter sync is blocked. Run "quota-meme offline off" to re-enable.\n'
        : 'Chế độ Ngoại tuyến đang bật — đã chặn đồng bộ OpenRouter. Chạy "quota-meme offline off" để bật lại.\n',
    );
    return;
  }
  const apply = args.includes('--apply');
  const srcFlagIdx = args.indexOf('--source');
  const requestedSource = (
    srcFlagIdx >= 0 && args[srcFlagIdx + 1]
      ? args[srcFlagIdx + 1]
      : config.pricingSourceId ?? 'auto'
  ) as PricingRegistryId;

  const res = await syncModelPrices(config.pricingModels, {
    locked: config.pricingLocked,
    offlineOnly: config.offlineManualPricing,
    source: requestedSource,
    discoverNew: true,
    applyImmediately: apply,
  });

  if (res.status === 'locked') {
    process.stdout.write(
      config.language === 'en'
        ? 'Pricing is locked. Run "quota-meme unlock" before syncing.\n'
        : 'Bảng giá đang khóa. Chạy "quota-meme unlock" trước khi đồng bộ.\n',
    );
    return;
  }
  if (res.status === 'offline-fallback') {
    process.stdout.write(
      `Không kết nối được nguồn giá (${res.errorMessage ?? 'offline'}) — giữ nguyên Snapshot Chuẩn.\n`,
    );
    return;
  }

  const srcLabel =
    res.sourceUsed === 'models-dev'
      ? 'models.dev'
      : res.sourceUsed === 'litellm-live'
        ? 'LiteLLM GitHub'
        : 'OpenRouter';
  const addedCount = res.addedModels?.length ?? 0;

  if (res.diffs.length === 0 && addedCount === 0) {
    config.lastPricingSyncAt = res.syncedAt;
    config.lastPricingSource = res.sourceUsed ?? 'models-dev';
    savePluginConfig(config, dataDir);
    process.stdout.write(`Đã đồng bộ từ ${srcLabel} · Bảng giá đã mới nhất (${config.pricingModels.length} model).\n`);
    return;
  }

  if (addedCount > 0) {
    process.stdout.write(`Phát hiện +${addedCount} model mới từ ${srcLabel}:\n`);
    for (const m of (res.addedModels ?? []).slice(0, 12)) {
      process.stdout.write(`  + ${m.name} (${m.provider}): In $${m.priceIn} | Out $${m.priceOut}\n`);
    }
  }
  if (res.diffs.length > 0) {
    process.stdout.write(`Phát hiện ${res.diffs.length} model có biến động giá (${srcLabel}):\n`);
    for (const d of res.diffs) {
      process.stdout.write(
        `  - ${d.modelName}: In $${d.oldPricing.priceIn} -> $${d.newPricing.priceIn} | Out $${d.oldPricing.priceOut} -> $${d.newPricing.priceOut}\n`,
      );
    }
  }

  if (apply) {
    config.pricingModels = res.models;
    config.lastPricingSyncAt = res.syncedAt;
    config.lastPricingSource = res.sourceUsed ?? 'models-dev';
    config.pricingSourceId = requestedSource;
    savePluginConfig(config, dataDir);
    await notifyConfigChanged();
    process.stdout.write(`Đã áp dụng bảng giá mới từ ${srcLabel} (${config.pricingModels.length} model).\n`);
  } else {
    process.stdout.write('Chưa ghi đè đơn giá. Chạy "quota-meme sync --apply" để xác nhận cập nhật.\n');
  }
}

async function handleReplay(args: string[]): Promise<void> {
  const transcriptPath = args[0];
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    process.stderr.write('Vui lòng truyền đường dẫn file transcript.jsonl hợp lệ.\n');
    process.exitCode = 1;
    return;
  }
  const res = await processHookEvent(
    {
      hookEventName: 'PostInvocation',
      conversationId: path.basename(path.dirname(path.dirname(path.dirname(transcriptPath)))) || 'replay',
      transcriptPath: path.resolve(transcriptPath),
    },
    { pluginRoot: resolvePluginRoot() },
  );
  const md = res.injectSteps?.[0]?.systemMessage?.metadata?.user_markdown;
  if (md) {
    process.stdout.write(`${md}\n`);
  } else {
    await handleStatus([]);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const rest = args.slice(1);
  const dataDir = getDataDir();

  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp(loadPluginConfig(dataDir).language);
    return;
  }

  switch (cmd) {
    case 'status':
      await handleStatus(rest);
      return;
    case 'apps':
      await handleApps(rest);
      return;
    case 'item':
      await handleItem(rest);
      return;
    case 'audio':
      await handleAudio(rest);
      return;
    case 'mute':
    case 'unmute':
      await handleAudio([cmd]);
      return;
    case 'fall':
      await handleFall(rest);
      return;
    case 'position':
      await handlePosition(rest);
      return;
    case 'inline':
    case 'badge':
    case 'reduced-fx':
    case 'always-show':
    case 'offline': {
      const flag = parseOnOff(rest[0]);
      if (flag === null) {
        process.stderr.write(`Usage: quota-meme ${cmd} on|off\n`);
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      if (cmd === 'inline') cfg.inlineCardEnabled = flag;
      if (cmd === 'badge') {
        cfg.showCountBadge = flag;
        cfg.components.showCountBadge = flag;
      }
      if (cmd === 'reduced-fx') cfg.reducedFx = flag;
      if (cmd === 'always-show') cfg.alwaysShowIcon = flag;
      if (cmd === 'offline') cfg.offlineManualPricing = flag;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(
        cfg.language === 'en'
          ? `Set ${cmd} = ${flag ? 'on' : 'off'}.\n`
          : `Đã ${flag ? 'bật' : 'tắt'} ${cmd}.\n`,
      );
      return;
    }
    case 'lang':
    case 'language': {
      const next = (rest[0] || '').toLowerCase();
      if (next !== 'vi' && next !== 'en') {
        process.stderr.write('Usage: quota-meme lang <vi|en>\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.language = next as LanguageCode;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(
        next === 'en' ? 'Language switched to English.\n' : 'Đã chuyển ngôn ngữ sang Tiếng Việt.\n',
      );
      return;
    }
    case 'icon': {
      const sub = (rest[0] || 'list').toLowerCase();
      const cfg = loadPluginConfig(dataDir);
      const hidden = { ...(cfg.hiddenIcons ?? {}) };
      if (sub === 'list') {
        const entries = Object.entries(hidden);
        if (entries.length === 0) {
          process.stdout.write(
            cfg.language === 'en'
              ? 'No icons are currently hidden.\n'
              : 'Hiện không có icon nào bị ẩn.\n',
          );
        } else {
          for (const [k, label] of entries) {
            process.stdout.write(`  - ${k} (${label})\n`);
          }
        }
        return;
      }
      if (sub === 'hide') {
        const key = rest[1];
        if (!key) {
          process.stderr.write('Usage: quota-meme icon hide <sessionKey|windowAddress> [label]\n');
          process.exitCode = 1;
          return;
        }
        const label = rest.slice(2).join(' ').trim() || key;
        hidden[key] = label;
        cfg.hiddenIcons = hidden;
        savePluginConfig(cfg, dataDir);
        await notifyConfigChanged();
        process.stdout.write(
          cfg.language === 'en'
            ? `Hidden icon: ${label} (${key}).\n`
            : `Đã ẩn riêng icon: ${label} (${key}).\n`,
        );
        return;
      }
      if (sub === 'show' || sub === 'restore' || sub === 'unhide') {
        const target = rest[1] || 'all';
        if (target === 'all') {
          cfg.hiddenIcons = {};
        } else {
          delete hidden[target];
          cfg.hiddenIcons = hidden;
        }
        savePluginConfig(cfg, dataDir);
        await notifyConfigChanged();
        process.stdout.write(
          target === 'all'
            ? cfg.language === 'en'
              ? 'Restored all hidden icons.\n'
              : 'Đã hiện lại toàn bộ icon bị ẩn.\n'
            : cfg.language === 'en'
              ? `Restored icon: ${target}.\n`
              : `Đã hiện lại icon: ${target}.\n`,
        );
        return;
      }
      process.stderr.write('Usage: quota-meme icon <list|hide <key> [label]|show <key|all>>\n');
      process.exitCode = 1;
      return;
    }
    case 'icon-size': {
      const px = Number.parseInt(rest[0] ?? '', 10);
      if (!Number.isFinite(px) || px < 44 || px > 112) {
        process.stderr.write('Usage: quota-meme icon-size <44-112>\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.components.iconSizePx = px;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`iconSizePx = ${px}px\n`);
      return;
    }
    case 'icon-opacity': {
      const pct = Number.parseInt(rest[0] ?? '', 10);
      if (!Number.isFinite(pct) || pct < 35 || pct > 100) {
        process.stderr.write('Usage: quota-meme icon-opacity <35-100>\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.components.iconOpacity = pct;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`iconOpacity = ${pct}%\n`);
      return;
    }
    case 'component': {
      const key = rest[0] as keyof ComponentVisibilityConfig | undefined;
      const flag = parseOnOff(rest[1]);
      const validBoolKeys: Array<keyof ComponentVisibilityConfig> = [
        'showCountBadge',
        'showHoverRing',
        'showFadedBase',
        'showRainEffect',
        'showQuickPopupAudio',
        'showQuickPopupFall',
        'showQuickPopupItems',
        'showStudioActiveBar',
        'showStudioQuotaCard',
      ];
      if (!key || !validBoolKeys.includes(key) || flag === null) {
        process.stderr.write(`Usage: quota-meme component <${validBoolKeys.join('|')}> <on|off>\n`);
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      (cfg.components as unknown as Record<string, boolean | number>)[key] = flag;
      if (key === 'showCountBadge') cfg.showCountBadge = flag;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`component.${key} = ${flag ? 'on' : 'off'}\n`);
      return;
    }
    case 'theme': {
      const next = (rest[0] || '').toLowerCase();
      if (next !== 'light' && next !== 'dark') {
        process.stderr.write('Giao diện phải là "light" hoặc "dark".\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.theme = next as ThemeMode;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã đổi giao diện sang ${next}.\n`);
      return;
    }
    case 'currency': {
      const next = (rest[0] || '').toUpperCase();
      if (next !== 'USD' && next !== 'VND') {
        process.stderr.write('Đơn vị tiền tệ phải là "usd" hoặc "vnd".\n');
        process.exitCode = 1;
        return;
      }
      const cfg = loadPluginConfig(dataDir);
      cfg.currency = next as CurrencyCode;
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(`Đã đổi đơn vị tiền tệ sang ${next}.\n`);
      return;
    }
    case 'lock':
    case 'unlock': {
      const cfg = loadPluginConfig(dataDir);
      cfg.pricingLocked = cmd === 'lock';
      savePluginConfig(cfg, dataDir);
      await notifyConfigChanged();
      process.stdout.write(cfg.pricingLocked ? 'Đã khóa bảng giá.\n' : 'Đã mở khóa bảng giá.\n');
      return;
    }
    case 'reset': {
      const asJson = rest.includes('--json');
      const target = rest.find((a) => !a.startsWith('--'));
      const cfg = loadPluginConfig(dataDir);
      const item = getActiveCatalogItem(cfg, dataDir);
      const state =
        target && target !== 'all'
          ? resetSingleSessionState(target, dataDir)
          : resetSessionState(dataDir);
      await sendOverlayEvent({
        type: 'state_reset',
        sessionKey: target && target !== 'all' ? target : undefined,
        item,
        state,
      });
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ state }, null, 2)}\n`);
      } else {
        process.stdout.write(
          target && target !== 'all'
            ? `Đã đặt lại bộ đếm cho phiên ${target}.\n`
            : 'Đã đặt lại bộ đếm tất cả các phiên Xưởng Quota.\n',
        );
      }
      return;
    }
    case 'sync':
      await handleSync(rest);
      return;
    case 'overlay':
      await handleOverlay(rest);
      return;
    case 'studio':
      await handleStudio();
      return;
    case 'watch':
      await runMultiAppWatcher();
      return;
    case 'replay':
      await handleReplay(rest);
      return;
    default:
      process.stderr.write(`Không nhận diện được lệnh "${cmd}". Chạy "quota-meme --help".\n`);
      process.exitCode = 1;
  }
}

void main();

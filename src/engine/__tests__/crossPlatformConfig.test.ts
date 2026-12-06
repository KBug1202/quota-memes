import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ITEMS } from '../../data/defaultItems';
import { SNAPSHOT_MODELS } from '../../data/pricingSnapshot';
import {
  buildAiCustomizePrompt,
  getLocalizedItemName,
  STUDIO_STRINGS,
} from '../../i18n/translations';
import { sendOverlayEvent } from '../cliAdapters/hookProcessor';
import {
  createDefaultPluginConfig,
  getDataDir,
  loadPluginConfig,
  savePluginConfig,
} from '../cliAdapters/pluginState';
import { applyManualPriceOverride, syncModelPrices } from '../priceRegistry';

describe('Cross-platform IPC, Offline Pricing, i18n & Component Config', () => {
  it('blocks all OpenRouter fetch calls when offlineOnly is true and supports 4-column manual override', async () => {
    const fetchSpy = vi.fn();
    const res = await syncModelPrices(SNAPSHOT_MODELS, {
      locked: false,
      offlineOnly: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(res.status).toBe('locked');
    expect(res.errorMessage).toBe('offline-manual-mode');
    expect(fetchSpy).not.toHaveBeenCalled();

    const updated = applyManualPriceOverride(SNAPSHOT_MODELS[0], {
      priceIn: 1.11,
      priceCacheWrite: 2.22,
      priceCacheRead: 0.33,
      priceOut: 4.44,
    });
    expect(updated.priceIn).toBe(1.11);
    expect(updated.priceCacheWrite).toBe(2.22);
    expect(updated.priceCacheRead).toBe(0.33);
    expect(updated.priceOut).toBe(4.44);
    expect(updated.isCustomOverride).toBe(true);
    expect(updated.source).toBe('custom');
  });

  it('delivers NDJSON overlay events over loopback TCP 127.0.0.1 (Windows IPC transport)', async () => {
    const received: string[] = [];
    const server = net.createServer((sock) => {
      let buf = '';
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
      });
      sock.on('end', () => {
        received.push(buf.trim());
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    expect(port).toBeGreaterThan(0);

    try {
      const ok = await sendOverlayEvent(
        { type: 'ping' },
        { kind: 'tcp', host: '127.0.0.1', port },
        1000,
      );
      expect(ok).toBe(true);
      await new Promise((r) => setTimeout(r, 30));
      expect(received).toHaveLength(1);
      expect(JSON.parse(received[0])).toEqual({ type: 'ping' });
    } finally {
      server.close();
    }
  });

  it('provides full VI & EN translations for all 12 items and AI prompt builder', () => {
    expect(STUDIO_STRINGS.vi.tabItems).toBe('Vật phẩm');
    expect(STUDIO_STRINGS.en.tabItems).toBe('Items');

    for (const item of DEFAULT_ITEMS) {
      const viName = getLocalizedItemName(item, 'vi');
      const enName = getLocalizedItemName(item, 'en');
      expect(viName.length).toBeGreaterThan(0);
      expect(enName.length).toBeGreaterThan(0);
    }

    const cfg = createDefaultPluginConfig();
    expect(cfg.audio.timbre).toBe('water');
    expect(cfg.language).toBe('vi');
    expect(cfg.alwaysShowIcon).toBe(false);
    expect(cfg.offlineManualPricing).toBe(false);
    expect(cfg.components.iconSizePx).toBe(64);
    expect(buildAiCustomizePrompt('vi', cfg)).toContain('quota-meme');
    expect(buildAiCustomizePrompt('en', cfg)).toContain('quota-meme');
  });

  it('persists language, alwaysShowIcon, offlineManualPricing, and components config', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qm-cfg-'));
    try {
      const cfg = createDefaultPluginConfig();
      cfg.language = 'en';
      cfg.alwaysShowIcon = true;
      cfg.offlineManualPricing = true;
      cfg.components.iconSizePx = 88;
      cfg.components.showHoverRing = false;
      cfg.hiddenIcons = { 'agy:session-1': 'kitty · agy' };
      savePluginConfig(cfg, tmpDir);

      const loaded = loadPluginConfig(tmpDir);
      expect(loaded.language).toBe('en');
      expect(loaded.alwaysShowIcon).toBe(true);
      expect(loaded.offlineManualPricing).toBe(true);
      expect(loaded.components.iconSizePx).toBe(88);
      expect(loaded.components.showHoverRing).toBe(false);
      expect(loaded.hiddenIcons).toEqual({ 'agy:session-1': 'kitty · agy' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('ignores PLUGIN_DATA to prevent split-brain config between hooks and Studio/CLI', () => {
    const prevHome = process.env.QUOTA_MEMES_HOME;
    const prevPluginData = process.env.PLUGIN_DATA;
    try {
      delete process.env.QUOTA_MEMES_HOME;
      const legacyDir = path.join(os.tmpdir(), 'legacy-agy-plugin-data-should-be-ignored');
      process.env.PLUGIN_DATA = legacyDir;
      const resolved = getDataDir();
      expect(resolved).not.toBe(legacyDir);
      expect(resolved).toContain('quota-memes');

      const explicitDir = path.join(os.tmpdir(), 'explicit-quota-memes-home');
      process.env.QUOTA_MEMES_HOME = explicitDir;
      expect(getDataDir()).toBe(explicitDir);
    } finally {
      if (prevHome === undefined) delete process.env.QUOTA_MEMES_HOME;
      else process.env.QUOTA_MEMES_HOME = prevHome;
      if (prevPluginData === undefined) delete process.env.PLUGIN_DATA;
      else process.env.PLUGIN_DATA = prevPluginData;
    }
  });
});

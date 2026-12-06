import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { processHookEvent } from '../cliAdapters/hookProcessor';
import {
  loadPluginConfig,
  loadPluginState,
  savePluginConfig,
} from '../cliAdapters/pluginState';
import type { OverlayEvent, UsageQuotaSnapshot } from '../cliAdapters/types';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-memes-hook-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('hookProcessor', () => {
  it('stays silent inline by default, emits user_markdown only when inlineCardEnabled is true, and tracks multiple CLI windows independently', async () => {
    const dataDir = makeTempDir();
    // Explicitly enable inline card for this assertion
    const cfg = loadPluginConfig(dataDir);
    expect(cfg.inlineCardEnabled).toBe(false);
    cfg.inlineCardEnabled = true;
    savePluginConfig(cfg, dataDir);

    const convId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    const logDir = path.join(dataDir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const transcriptPath = path.join(logDir, 'transcript.jsonl');

    const sentEvents: OverlayEvent[] = [];
    const mockQuota: UsageQuotaSnapshot = {
      fetchedAt: '2026-12-06T00:00:00Z',
      buckets: [
        {
          id: 'gemini-5h',
          groupName: 'Gemini Models',
          name: '5h',
          window: '5h',
          remainingFraction: 0.98,
          resetTime: '2026-12-06T05:00:00Z',
        },
      ],
    };

    // Step 1: intermediate tool call (non-terminal)
    fs.writeFileSync(
      transcriptPath,
      `${JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        status: 'DONE',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 100_000,
        cache_read_tokens: 200_000,
        output_tokens: 20_000,
        tool_calls: [{ name: 'run_command' }],
      })}\n`,
      'utf8',
    );

    const out1 = await processHookEvent(
      {
        hookEventName: 'PostInvocation',
        conversationId: convId,
        transcriptPath,
      },
      {
        dataDir,
        skipOverlaySpawn: true,
        quotaFetcher: async () => mockQuota,
        overlaySender: async (ev) => {
          sentEvents.push(ev);
          return true;
        },
      },
    );

    expect(out1.injectSteps).toBeUndefined();
    expect(sentEvents).toHaveLength(1);
    expect(sentEvents[0].type).toBe('turn_delta');

    // Step 2: terminal model turn (no tool_calls)
    fs.appendFileSync(
      transcriptPath,
      `${JSON.stringify({
        step_index: 3,
        source: 'MODEL',
        status: 'DONE',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 50_000,
        cache_read_tokens: 300_000,
        output_tokens: 180_000,
      })}\n`,
      'utf8',
    );

    const out2 = await processHookEvent(
      {
        hookEventName: 'PostInvocation',
        conversationId: convId,
        transcriptPath,
      },
      {
        dataDir,
        skipOverlaySpawn: true,
        quotaFetcher: async () => mockQuota,
        overlaySender: async (ev) => {
          sentEvents.push(ev);
          return true;
        },
      },
    );

    expect(out2.injectSteps).toHaveLength(1);
    const sysMsg = out2.injectSteps![0].systemMessage;
    // Zero extra model tokens
    expect(sysMsg.systemMessage).toBe('');
    const md = sysMsg.metadata?.user_markdown ?? '';
    expect(md).toContain('XƯỞNG QUOTA');
    expect(md).toContain('Bát Phở Việt Nam');
    expect(md).toContain('Gemini 5h 98%');
    expect(sentEvents).toHaveLength(2);

    const persisted = loadPluginState(dataDir);
    expect(persisted.totalInputTokens).toBe(150_000);
    expect(persisted.totalCacheReadTokens).toBe(500_000);
    expect(persisted.totalOutputTokens).toBe(200_000);
    expect(persisted.sessionCount).toBeGreaterThanOrEqual(1);
    expect(persisted.sessions[`agy:${convId}`]?.sessionCount).toBeGreaterThanOrEqual(1);

    // Second independent CLI window/session starts from 0% without sharing session 1's cup
    const convId2 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    const logDir2 = path.join(dataDir, 'brain', convId2, '.system_generated', 'logs');
    fs.mkdirSync(logDir2, { recursive: true });
    const transcriptPath2 = path.join(logDir2, 'transcript.jsonl');
    fs.writeFileSync(
      transcriptPath2,
      `${JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        status: 'DONE',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 10_000,
        cache_read_tokens: 0,
        output_tokens: 1_000,
      })}\n`,
      'utf8',
    );
    await processHookEvent(
      { hookEventName: 'PostInvocation', conversationId: convId2, transcriptPath: transcriptPath2 },
      {
        dataDir,
        skipOverlaySpawn: true,
        skipQuotaFetch: true,
        windowResolver: () => ({
          address: '0xwin2',
          pid: 9999,
          workspaceId: 2,
          monitorId: 1,
          x: 0,
          y: 0,
          width: 900,
          height: 600,
          className: 'kitty',
          title: 'agy',
        }),
        overlaySender: async (ev) => {
          sentEvents.push(ev);
          return true;
        },
      },
    );
    const persisted2 = loadPluginState(dataDir);
    expect(persisted2.sessions[`agy:${convId2}`]?.sessionCount).toBe(0);
    expect(persisted2.windowToSession['0xwin2']).toBe(`agy:${convId2}`);
  });

  it('fails open and returns {} when transcriptPath is missing', async () => {
    const dataDir = makeTempDir();
    const out = await processHookEvent(
      { hookEventName: 'PostInvocation', transcriptPath: '' },
      { dataDir, skipOverlaySpawn: true, skipQuotaFetch: true },
    );
    expect(out).toEqual({});
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { antigravityAdapter } from '../cliAdapters/antigravityAdapter';
import { claudeCodeAdapter } from '../cliAdapters/claudeCodeAdapter';
import { codexAdapter } from '../cliAdapters/codexAdapter';
import { geminiCliAdapter } from '../cliAdapters/geminiCliAdapter';
import { ideExtAdapter } from '../cliAdapters/ideExtAdapter';
import { parseAgyUsageJson } from '../cliAdapters/usageQuota';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-memes-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('antigravityAdapter', () => {
  it('reads uncached input_tokens and cache_read_tokens separately, includes CANCELED steps, deduplicates cursors, and detects terminal turn', () => {
    const root = makeTempDir();
    const convId = '11111111-1111-1111-1111-111111111111';
    const logDir = path.join(root, convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const transcriptPath = path.join(logDir, 'transcript.jsonl');

    const lines = [
      JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'hi' }),
      JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'CANCELED', model: 'gemini-4-neon-xhigh', input_tokens: 2000, cache_read_tokens: 10000, output_tokens: 300 }),
      JSON.stringify({ step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'tool output' }),
      JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-4-neon-xhigh', input_tokens: 2500, cache_read_tokens: 22000, output_tokens: 800, tool_calls: [{ name: 'run_command' }] }),
    ];
    fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf8');

    const first = antigravityAdapter.readTurnDeltas(
      { conversationId: convId, transcriptPath, includeSubagents: true },
      {},
    );
    expect(first.deltas).toHaveLength(2);
    expect(first.deltas[0].uncachedInputTokens).toBe(2000);
    expect(first.deltas[0].cacheReadTokens).toBe(10000);
    expect(first.deltas[1].uncachedInputTokens).toBe(2500);
    expect(first.deltas[1].cacheReadTokens).toBe(22000);
    expect(first.isTerminalTurn).toBe(false); // step 3 has tool_calls

    // Append final DONE response without tool_calls
    fs.appendFileSync(
      transcriptPath,
      `${JSON.stringify({ step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-4-neon-xhigh', input_tokens: 1000, cache_read_tokens: 25000, output_tokens: 400 })}\n`,
      'utf8',
    );

    const second = antigravityAdapter.readTurnDeltas(
      { conversationId: convId, transcriptPath, includeSubagents: true },
      first.updatedCursors,
    );
    expect(second.deltas).toHaveLength(1);
    expect(second.deltas[0].stepIndex).toBe(5);
    expect(second.isTerminalTurn).toBe(true);
  });

  it('recursively rolls up child subagent transcripts without double counting', () => {
    const root = makeTempDir();
    const mainId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const subId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const mainPath = path.join(root, mainId, '.system_generated', 'logs', 'transcript.jsonl');
    const subPath = path.join(root, subId, '.system_generated', 'logs', 'transcript.jsonl');
    fs.mkdirSync(path.dirname(mainPath), { recursive: true });
    fs.mkdirSync(path.dirname(subPath), { recursive: true });

    fs.writeFileSync(
      mainPath,
      [
        JSON.stringify({ step_index: 1, source: 'MODEL', status: 'DONE', model: 'gemini-4-neon-xhigh', input_tokens: 3000, cache_read_tokens: 0, output_tokens: 500, tool_calls: [{ name: 'invoke_subagent' }] }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          content: `Created the following subagent:\n{\n  "conversationId": "${subId}",\n  "logAbsoluteUri": "file://${subPath}"\n}`,
        }),
      ].join('\n') + '\n',
      'utf8',
    );

    fs.writeFileSync(
      subPath,
      `${JSON.stringify({ step_index: 1, source: 'MODEL', status: 'DONE', model: 'gemini-4-carbon-medium', input_tokens: 4000, cache_read_tokens: 1000, output_tokens: 600 })}\n`,
      'utf8',
    );

    const res = antigravityAdapter.readTurnDeltas(
      { conversationId: mainId, transcriptPath: mainPath, includeSubagents: true },
      {},
    );
    expect(res.subagentIds).toEqual([subId]);
    expect(res.deltas).toHaveLength(2);
    expect(res.deltas.filter((d) => d.isSubagent)).toHaveLength(1);
    expect(res.deltas.find((d) => d.isSubagent)?.uncachedInputTokens).toBe(4000);
  });
});

describe('claudeCodeAdapter', () => {
  it('parses Claude Code JSONL message.usage entries', () => {
    const root = makeTempDir();
    const claudeDir = path.join(root, '.claude', 'projects', 'demo');
    fs.mkdirSync(claudeDir, { recursive: true });
    const file = path.join(claudeDir, 'session.jsonl');
    fs.writeFileSync(
      file,
      `${JSON.stringify({
        type: 'assistant',
        timestamp: '2026-12-06T00:00:00Z',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4',
          stop_reason: 'end_turn',
          usage: {
            input_tokens: 1200,
            cache_creation_input_tokens: 5000,
            cache_read_input_tokens: 30000,
            output_tokens: 900,
          },
        },
      })}\n`,
      'utf8',
    );

    expect(claudeCodeAdapter.canHandle({ conversationId: 'c1', transcriptPath: file })).toBe(true);
    const res = claudeCodeAdapter.readTurnDeltas({ conversationId: 'c1', transcriptPath: file }, {});
    expect(res.deltas).toHaveLength(1);
    expect(res.deltas[0].cacheWriteTokens).toBe(5000);
    expect(res.deltas[0].cacheReadTokens).toBe(30000);
    expect(res.isTerminalTurn).toBe(true);
  });
});

describe('parseAgyUsageJson', () => {
  it('parses exact agy usage --json buckets', () => {
    const sample = JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                { id: 'gemini-weekly', name: 'Weekly', window: 'weekly', remaining_fraction: 0.99, reset_time: '2026-12-12T21:52:52Z' },
                { id: 'gemini-5h', name: '5h', window: '5h', remaining_fraction: 0.97, reset_time: '2026-12-06T02:52:52Z' },
              ],
            },
          ],
        },
      },
    });
    const parsed = parseAgyUsageJson(sample);
    expect(parsed).not.toBeNull();
    expect(parsed!.buckets).toHaveLength(2);
    expect(parsed!.buckets[0].id).toBe('gemini-weekly');
    expect(parsed!.buckets[1].remainingFraction).toBeCloseTo(0.97, 4);
  });
});

describe('codexAdapter, geminiCliAdapter, and ideExtAdapter', () => {
  it('parses Codex CLI session JSONL token_count entries and deduplicates', () => {
    const root = makeTempDir();
    const dir = path.join(root, '.codex', 'sessions');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'rollout-1.jsonl');
    fs.writeFileSync(
      file,
      [
        JSON.stringify({ type: 'session_meta', payload: { model: 'gpt-4.1' } }),
        JSON.stringify({
          type: 'event_msg',
          timestamp: '2026-12-06T00:00:00Z',
          payload: {
            type: 'token_count',
            info: {
              last_token_usage: {
                input_tokens: 10_000,
                cached_input_tokens: 6_000,
                output_tokens: 500,
                reasoning_output_tokens: 200,
              },
            },
          },
        }),
      ].join('\n') + '\n',
      'utf8',
    );
    expect(codexAdapter.canHandle({ conversationId: 'cx1', transcriptPath: file })).toBe(true);
    const first = codexAdapter.readTurnDeltas({ conversationId: 'cx1', transcriptPath: file }, {});
    expect(first.deltas).toHaveLength(1);
    expect(first.deltas[0].uncachedInputTokens).toBe(4_000);
    expect(first.deltas[0].cacheReadTokens).toBe(6_000);
    expect(first.deltas[0].thinkingTokens).toBe(200);
    const second = codexAdapter.readTurnDeltas(
      { conversationId: 'cx1', transcriptPath: file },
      first.updatedCursors,
    );
    expect(second.deltas).toHaveLength(0);
  });

  it('parses Gemini CLI chat JSON tokens', () => {
    const root = makeTempDir();
    const dir = path.join(root, '.gemini', 'tmp', 'proj', 'chats');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'session-1.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        sessionId: 'g1',
        messages: [
          { type: 'user', text: 'hello' },
          {
            type: 'gemini',
            model: 'gemini-2.5-pro',
            tokens: { input: 8000, cached: 3000, output: 450, thoughts: 150 },
          },
        ],
      }),
      'utf8',
    );
    expect(geminiCliAdapter.canHandle({ conversationId: 'g1', transcriptPath: file })).toBe(true);
    const res = geminiCliAdapter.readTurnDeltas({ conversationId: 'g1', transcriptPath: file }, {});
    expect(res.deltas).toHaveLength(1);
    expect(res.deltas[0].uncachedInputTokens).toBe(5000);
    expect(res.deltas[0].cacheReadTokens).toBe(3000);
    expect(res.deltas[0].thinkingTokens).toBe(150);
  });

  it('parses VS Code / Cursor Cline & Roo Code ui_messages.json api_req_started entries', () => {
    const root = makeTempDir();
    const dir = path.join(root, 'saoudrizwan.claude-dev', 'tasks', 't1');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'ui_messages.json');
    fs.writeFileSync(
      file,
      JSON.stringify([
        {
          ts: 1733443200000,
          type: 'say',
          say: 'api_req_started',
          text: JSON.stringify({
            tokensIn: 2400,
            tokensOut: 600,
            cacheWrites: 1200,
            cacheReads: 9000,
            model: 'claude-sonnet-4',
          }),
        },
      ]),
      'utf8',
    );
    expect(ideExtAdapter.canHandle({ conversationId: 't1', transcriptPath: file })).toBe(true);
    const res = ideExtAdapter.readTurnDeltas({ conversationId: 't1', transcriptPath: file }, {});
    expect(res.deltas).toHaveLength(1);
    expect(res.deltas[0].uncachedInputTokens).toBe(2400);
    expect(res.deltas[0].cacheWriteTokens).toBe(1200);
    expect(res.deltas[0].cacheReadTokens).toBe(9000);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import type {
  CliAdapterContext,
  CliReadResult,
  CliTranscriptAdapter,
  CliUsageDelta,
} from './types';

interface RawAgyEntry {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  created_at?: string;
  model?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  content?: string;
  tool_calls?: unknown[];
}

interface DiscoveredSubagent {
  conversationId: string;
  transcriptPath: string;
}

const SUBAGENT_BLOCK_REGEX =
  /Created the following subagent:\s*\{[\s\S]*?"conversationId"\s*:\s*"([0-9a-f-]{36})"[\s\S]*?\}/gi;
const LOG_URI_REGEX = /"logAbsoluteUri"\s*:\s*"file:\/\/([^"]+)"/i;
const MAX_SUBAGENT_DEPTH = 6;

function safeNonNeg(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

function deriveBrainDir(transcriptPath: string): string | null {
  // Expected: <brainDir>/<conversationId>/.system_generated/logs/transcript.jsonl
  const normalized = transcriptPath.replace(/\\/g, '/');
  const marker = '/.system_generated/logs/';
  const idx = normalized.indexOf(marker);
  if (idx === -1) return null;
  const convDir = normalized.slice(0, idx);
  return path.dirname(convDir);
}

function discoverSubagentsInContent(
  content: string,
  brainDir: string | null,
): DiscoveredSubagent[] {
  if (!content.includes('Created the following subagent:')) return [];
  const results: DiscoveredSubagent[] = [];
  SUBAGENT_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SUBAGENT_BLOCK_REGEX.exec(content)) !== null) {
    const convId = match[1];
    const block = match[0];
    const uriMatch = LOG_URI_REGEX.exec(block);
    let childPath = uriMatch?.[1] ?? '';
    if (!childPath && brainDir) {
      childPath = path.join(
        brainDir,
        convId,
        '.system_generated',
        'logs',
        'transcript.jsonl',
      );
    }
    if (convId && childPath) {
      results.push({ conversationId: convId, transcriptPath: childPath });
    }
  }
  return results;
}

export interface ParsedTranscriptFile {
  deltas: CliUsageDelta[];
  newSeenSteps: number[];
  isTerminalTurn: boolean;
  latestModel: string | null;
  subagents: DiscoveredSubagent[];
}

export function parseAntigravityTranscriptFile(
  filePath: string,
  conversationId: string,
  seenSteps: Iterable<number>,
  isSubagent: boolean,
  fallbackModel = 'unknown-model',
): ParsedTranscriptFile {
  const seenSet = new Set<number>(seenSteps);
  const deltas: CliUsageDelta[] = [];
  const subagents: DiscoveredSubagent[] = [];
  let isTerminalTurn = false;
  let latestModel: string | null = null;

  if (!filePath || !fs.existsSync(filePath)) {
    return {
      deltas,
      newSeenSteps: Array.from(seenSet),
      isTerminalTurn,
      latestModel,
      subagents,
    };
  }

  const brainDir = deriveBrainDir(filePath);
  const rawText = fs.readFileSync(filePath, 'utf8');
  const lines = rawText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line) continue;
    let entry: RawAgyEntry;
    try {
      entry = JSON.parse(line) as RawAgyEntry;
    } catch {
      // Ignore partial/truncated JSONL lines safely
      continue;
    }

    if (typeof entry.content === 'string') {
      const found = discoverSubagentsInContent(entry.content, brainDir);
      if (found.length > 0) {
        subagents.push(...found);
      }
    }

    const hasTokenNumbers =
      typeof entry.input_tokens === 'number' ||
      typeof entry.output_tokens === 'number' ||
      typeof entry.cache_read_tokens === 'number' ||
      typeof entry.cache_write_tokens === 'number';

    if (entry.source !== 'MODEL' || !hasTokenNumbers) {
      continue;
    }

    const stepIdx = typeof entry.step_index === 'number' ? entry.step_index : i;
    const model =
      typeof entry.model === 'string' && entry.model.trim()
        ? entry.model.trim()
        : fallbackModel;
    latestModel = model;

    // Terminal turn check on the latest model response entry
    const hasToolCalls =
      Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0;
    isTerminalTurn = entry.status === 'DONE' && !hasToolCalls;

    if (seenSet.has(stepIdx)) {
      continue;
    }

    const uncachedInputTokens = safeNonNeg(entry.input_tokens);
    const cacheReadTokens = safeNonNeg(entry.cache_read_tokens);
    const cacheWriteTokens = safeNonNeg(entry.cache_write_tokens);
    const outputTokens = safeNonNeg(entry.output_tokens);
    const thinkingTokens = safeNonNeg(entry.thinking_tokens);

    const totalTokens =
      uncachedInputTokens +
      cacheReadTokens +
      cacheWriteTokens +
      outputTokens +
      thinkingTokens;

    seenSet.add(stepIdx);
    if (totalTokens === 0) {
      continue;
    }

    deltas.push({
      adapterId: 'antigravity-cli',
      conversationId,
      stepIndex: stepIdx,
      model,
      uncachedInputTokens,
      cacheWriteTokens,
      cacheReadTokens,
      outputTokens,
      thinkingTokens,
      status: entry.status ?? 'DONE',
      createdAt: entry.created_at ?? new Date().toISOString(),
      isSubagent,
    });
  }

  return {
    deltas,
    newSeenSteps: Array.from(seenSet).sort((a, b) => a - b),
    isTerminalTurn,
    latestModel,
    subagents,
  };
}

export const antigravityAdapter: CliTranscriptAdapter = {
  id: 'antigravity-cli',
  name: 'Antigravity CLI (agy)',

  canHandle(context: CliAdapterContext): boolean {
    if (!context.transcriptPath) return false;
    return (
      context.transcriptPath.includes('antigravity') ||
      context.transcriptPath.endsWith('transcript.jsonl')
    );
  },

  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult {
    const updatedCursors: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }

    const allDeltas: CliUsageDelta[] = [];
    const visited = new Set<string>();
    const discoveredSubagentIds = new Set<string>();
    const includeSubagents = context.includeSubagents !== false;

    const queue: Array<{
      conversationId: string;
      transcriptPath: string;
      isSubagent: boolean;
      depth: number;
    }> = [
      {
        conversationId: context.conversationId || 'main',
        transcriptPath: context.transcriptPath,
        isSubagent: false,
        depth: 0,
      },
    ];

    let isTerminalTurn = false;
    let latestMainModel: string | null = null;

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current.conversationId) || current.depth > MAX_SUBAGENT_DEPTH) {
        continue;
      }
      visited.add(current.conversationId);

      const prevSeen = updatedCursors[current.conversationId] ?? [];
      const parsed = parseAntigravityTranscriptFile(
        current.transcriptPath,
        current.conversationId,
        prevSeen,
        current.isSubagent,
        context.modelName ?? 'unknown-model',
      );

      updatedCursors[current.conversationId] = parsed.newSeenSteps;
      allDeltas.push(...parsed.deltas);

      if (!current.isSubagent) {
        isTerminalTurn = parsed.isTerminalTurn;
        latestMainModel = parsed.latestModel;
      }

      if (includeSubagents && current.depth < MAX_SUBAGENT_DEPTH) {
        for (const sub of parsed.subagents) {
          if (!visited.has(sub.conversationId)) {
            discoveredSubagentIds.add(sub.conversationId);
            queue.push({
              conversationId: sub.conversationId,
              transcriptPath: sub.transcriptPath,
              isSubagent: true,
              depth: current.depth + 1,
            });
          }
        }
      }
    }

    return {
      deltas: allDeltas,
      updatedCursors,
      isTerminalTurn,
      latestMainModel,
      subagentIds: Array.from(discoveredSubagentIds),
    };
  },
};

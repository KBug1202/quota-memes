import fs from 'node:fs';
import type {
  CliAdapterContext,
  CliReadResult,
  CliTranscriptAdapter,
  CliUsageDelta,
} from './types';

interface ClaudeCodeUsage {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
}

interface RawClaudeCodeLine {
  type?: string;
  timestamp?: string;
  isSidechain?: boolean;
  message?: {
    role?: string;
    model?: string;
    stop_reason?: string | null;
    usage?: ClaudeCodeUsage;
  };
}

function safeNonNeg(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

export const claudeCodeAdapter: CliTranscriptAdapter = {
  id: 'claude-code-cli',
  name: 'Claude Code CLI',

  canHandle(context: CliAdapterContext): boolean {
    if (!context.transcriptPath) return false;
    return (
      context.transcriptPath.includes('.claude') &&
      context.transcriptPath.endsWith('.jsonl')
    );
  },

  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult {
    const convId = context.conversationId || 'claude-main';
    const updatedCursors: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }

    const seenSet = new Set<number>(updatedCursors[convId] ?? []);
    const deltas: CliUsageDelta[] = [];
    let isTerminalTurn = false;
    let latestMainModel: string | null = null;

    if (!context.transcriptPath || !fs.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn,
        latestMainModel,
        subagentIds: [],
      };
    }

    const lines = fs.readFileSync(context.transcriptPath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed: RawClaudeCodeLine;
      try {
        parsed = JSON.parse(line) as RawClaudeCodeLine;
      } catch {
        continue;
      }

      const usage = parsed.message?.usage;
      if (!usage) continue;

      const model = parsed.message?.model ?? context.modelName ?? 'claude-sonnet-4';
      latestMainModel = model;
      isTerminalTurn = parsed.message?.stop_reason === 'end_turn';

      if (seenSet.has(i)) continue;
      seenSet.add(i);

      const uncachedInputTokens = safeNonNeg(usage.input_tokens);
      const cacheWriteTokens = safeNonNeg(usage.cache_creation_input_tokens);
      const cacheReadTokens = safeNonNeg(usage.cache_read_input_tokens);
      const outputTokens = safeNonNeg(usage.output_tokens);

      if (
        uncachedInputTokens + cacheWriteTokens + cacheReadTokens + outputTokens ===
        0
      ) {
        continue;
      }

      deltas.push({
        adapterId: 'claude-code-cli',
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens,
        cacheReadTokens,
        outputTokens,
        thinkingTokens: 0,
        status: 'DONE',
        createdAt: parsed.timestamp ?? new Date().toISOString(),
        isSubagent: Boolean(parsed.isSidechain),
      });
    }

    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);

    return {
      deltas,
      updatedCursors,
      isTerminalTurn,
      latestMainModel,
      subagentIds: [],
    };
  },
};

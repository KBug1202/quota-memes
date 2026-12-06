import fs from 'node:fs';
import type {
  CliAdapterContext,
  CliReadResult,
  CliTranscriptAdapter,
  CliUsageDelta,
} from './types';

interface CodexTokenUsage {
  input_tokens?: number;
  cached_input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
}

interface RawCodexLine {
  timestamp?: string;
  type?: string;
  payload?: {
    type?: string;
    model?: string;
    info?: {
      last_token_usage?: CodexTokenUsage;
      total_token_usage?: CodexTokenUsage;
    };
    usage?: CodexTokenUsage;
  };
  model?: string;
}

function safeNonNeg(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

export const codexAdapter: CliTranscriptAdapter = {
  id: 'codex-cli',
  name: 'OpenAI Codex CLI',

  canHandle(context: CliAdapterContext): boolean {
    if (!context.transcriptPath) return false;
    return (
      context.transcriptPath.includes('.codex') &&
      context.transcriptPath.endsWith('.jsonl')
    );
  },

  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult {
    const convId = context.conversationId || 'codex-main';
    const updatedCursors: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(cursors)) {
      updatedCursors[k] = [...v];
    }

    const seenSet = new Set<number>(updatedCursors[convId] ?? []);
    const deltas: CliUsageDelta[] = [];
    let latestMainModel: string | null = null;

    if (!context.transcriptPath || !fs.existsSync(context.transcriptPath)) {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: [],
      };
    }

    const lines = fs.readFileSync(context.transcriptPath, 'utf8').split(/\r?\n/);
    let currentModel = context.modelName ?? 'gpt-4.1';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      let parsed: RawCodexLine;
      try {
        parsed = JSON.parse(line) as RawCodexLine;
      } catch {
        continue;
      }

      if (typeof parsed.payload?.model === 'string' && parsed.payload.model.trim()) {
        currentModel = parsed.payload.model.trim();
        latestMainModel = currentModel;
      } else if (typeof parsed.model === 'string' && parsed.model.trim()) {
        currentModel = parsed.model.trim();
        latestMainModel = currentModel;
      }

      const usage =
        parsed.payload?.type === 'token_count'
          ? parsed.payload.info?.last_token_usage ?? parsed.payload.usage
          : parsed.payload?.usage;

      if (!usage) continue;
      latestMainModel = currentModel;

      if (seenSet.has(i)) continue;
      seenSet.add(i);

      const totalIn = safeNonNeg(usage.input_tokens);
      const cachedIn = safeNonNeg(usage.cached_input_tokens);
      // Codex input_tokens typically includes cached_input_tokens
      const uncachedInputTokens = Math.max(0, totalIn - cachedIn);
      const outputTokens = safeNonNeg(usage.output_tokens);
      const thinkingTokens = safeNonNeg(usage.reasoning_output_tokens);

      if (uncachedInputTokens + cachedIn + outputTokens + thinkingTokens === 0) {
        continue;
      }

      deltas.push({
        adapterId: 'codex-cli',
        conversationId: convId,
        stepIndex: i,
        model: currentModel,
        uncachedInputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: cachedIn,
        outputTokens,
        thinkingTokens,
        status: 'DONE',
        createdAt: parsed.timestamp ?? new Date().toISOString(),
        isSubagent: false,
      });
    }

    updatedCursors[convId] = Array.from(seenSet).sort((a, b) => a - b);

    return {
      deltas,
      updatedCursors,
      isTerminalTurn: deltas.length > 0,
      latestMainModel,
      subagentIds: [],
    };
  },
};

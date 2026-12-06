import fs from 'node:fs';
import type {
  CliAdapterContext,
  CliReadResult,
  CliTranscriptAdapter,
  CliUsageDelta,
} from './types';

interface GeminiCliMessage {
  type?: string;
  timestamp?: string;
  model?: string;
  tokens?: {
    input?: number;
    output?: number;
    cached?: number;
    thoughts?: number;
  };
}

interface RawGeminiCliChat {
  sessionId?: string;
  messages?: GeminiCliMessage[];
}

function safeNonNeg(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

export const geminiCliAdapter: CliTranscriptAdapter = {
  id: 'gemini-cli',
  name: 'Gemini CLI',

  canHandle(context: CliAdapterContext): boolean {
    if (!context.transcriptPath) return false;
    return (
      context.transcriptPath.includes('.gemini/tmp') &&
      context.transcriptPath.endsWith('.json')
    );
  },

  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult {
    const convId = context.conversationId || 'gemini-cli-main';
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

    let chat: RawGeminiCliChat;
    try {
      chat = JSON.parse(fs.readFileSync(context.transcriptPath, 'utf8')) as RawGeminiCliChat;
    } catch {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: [],
      };
    }

    const messages = Array.isArray(chat.messages) ? chat.messages : [];
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg || !msg.tokens) continue;
      const model = msg.model?.trim() || context.modelName || 'gemini-2.5-pro';
      latestMainModel = model;

      if (seenSet.has(i)) continue;
      seenSet.add(i);

      const totalIn = safeNonNeg(msg.tokens.input);
      const cached = safeNonNeg(msg.tokens.cached);
      const uncachedInputTokens = Math.max(0, totalIn - cached);
      const outputTokens = safeNonNeg(msg.tokens.output);
      const thinkingTokens = safeNonNeg(msg.tokens.thoughts);

      if (uncachedInputTokens + cached + outputTokens + thinkingTokens === 0) {
        continue;
      }

      deltas.push({
        adapterId: 'gemini-cli',
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens: 0,
        cacheReadTokens: cached,
        outputTokens,
        thinkingTokens,
        status: 'DONE',
        createdAt: msg.timestamp ?? new Date().toISOString(),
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

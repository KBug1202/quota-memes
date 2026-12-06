import fs from 'node:fs';
import type {
  CliAdapterContext,
  CliReadResult,
  CliTranscriptAdapter,
  CliUsageDelta,
} from './types';

interface RawClineUiMessage {
  ts?: number;
  type?: string;
  say?: string;
  text?: string;
}

interface ClineApiReqPayload {
  tokensIn?: number;
  tokensOut?: number;
  cacheWrites?: number;
  cacheReads?: number;
  model?: string;
}

function safeNonNeg(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

export const ideExtAdapter: CliTranscriptAdapter = {
  id: 'ide-ext',
  name: 'VS Code / Cursor (Cline & Roo Code)',

  canHandle(context: CliAdapterContext): boolean {
    if (!context.transcriptPath) return false;
    return (
      context.transcriptPath.endsWith('ui_messages.json') &&
      (context.transcriptPath.includes('saoudrizwan.claude-dev') ||
        context.transcriptPath.includes('rooveterinaryinc.roo-cline'))
    );
  },

  readTurnDeltas(
    context: CliAdapterContext,
    cursors: Record<string, number[]>,
  ): CliReadResult {
    const convId = context.conversationId || 'ide-task';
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

    let messages: RawClineUiMessage[];
    try {
      const parsed = JSON.parse(
        fs.readFileSync(context.transcriptPath, 'utf8'),
      ) as unknown;
      if (!Array.isArray(parsed)) {
        return {
          deltas,
          updatedCursors,
          isTerminalTurn: false,
          latestMainModel,
          subagentIds: [],
        };
      }
      messages = parsed as RawClineUiMessage[];
    } catch {
      return {
        deltas,
        updatedCursors,
        isTerminalTurn: false,
        latestMainModel,
        subagentIds: [],
      };
    }

    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg || msg.say !== 'api_req_started' || typeof msg.text !== 'string') {
        continue;
      }

      let payload: ClineApiReqPayload;
      try {
        payload = JSON.parse(msg.text) as ClineApiReqPayload;
      } catch {
        continue;
      }

      const uncachedInputTokens = safeNonNeg(payload.tokensIn);
      const outputTokens = safeNonNeg(payload.tokensOut);
      const cacheWriteTokens = safeNonNeg(payload.cacheWrites);
      const cacheReadTokens = safeNonNeg(payload.cacheReads);

      if (
        uncachedInputTokens + outputTokens + cacheWriteTokens + cacheReadTokens ===
        0
      ) {
        continue;
      }

      const model = payload.model?.trim() || context.modelName || 'claude-sonnet-4';
      latestMainModel = model;

      if (seenSet.has(i)) continue;
      seenSet.add(i);

      deltas.push({
        adapterId: 'ide-ext',
        conversationId: convId,
        stepIndex: i,
        model,
        uncachedInputTokens,
        cacheWriteTokens,
        cacheReadTokens,
        outputTokens,
        thinkingTokens: 0,
        status: 'DONE',
        createdAt:
          typeof msg.ts === 'number'
            ? new Date(msg.ts).toISOString()
            : new Date().toISOString(),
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

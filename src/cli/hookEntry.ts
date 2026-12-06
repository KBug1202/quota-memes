import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { processHookEvent } from '../engine/cliAdapters/hookProcessor';
import type { AgyHookPayload } from '../engine/cliAdapters/types';

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  try {
    const raw = (await readStdin()).trim();
    if (!raw) {
      process.stdout.write('{}\n');
      return;
    }
    const payload = JSON.parse(raw) as AgyHookPayload;
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const pluginRoot = process.env.PLUGIN_ROOT || path.resolve(scriptDir, '..');

    const result = await processHookEvent(payload, { pluginRoot });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch {
    // Fail open: never block agy CLI execution
    process.stdout.write('{}\n');
  }
}

void main();

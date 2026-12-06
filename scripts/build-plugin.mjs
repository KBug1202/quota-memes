import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT_DIR = process.cwd();
const PLUGIN_DIR = path.join(ROOT_DIR, 'plugin');
const BIN_DIR = path.join(PLUGIN_DIR, 'bin');
const UI_DIR = path.join(PLUGIN_DIR, 'ui');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const NATIVE_DIR = path.join(PLUGIN_DIR, 'native');

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Run "npm run build" before "npm run build:plugin".');
  }

  fs.mkdirSync(BIN_DIR, { recursive: true });

  await build({
    entryPoints: [path.join(ROOT_DIR, 'src', 'cli', 'hookEntry.ts')],
    outfile: path.join(BIN_DIR, 'hook.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: { js: '#!/usr/bin/env node' },
  });

  await build({
    entryPoints: [path.join(ROOT_DIR, 'src', 'cli', 'cliEntry.ts')],
    outfile: path.join(BIN_DIR, 'quota-meme.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: { js: '#!/usr/bin/env node' },
  });

  // Refresh plugin/ui from dist/ (includes dist/items/*.png; removes legacy svgs/)
  fs.rmSync(UI_DIR, { recursive: true, force: true });
  copyDirSync(DIST_DIR, UI_DIR);

  const itemsDir = path.join(UI_DIR, 'items');
  const pngCount = fs.existsSync(itemsDir)
    ? fs.readdirSync(itemsDir).filter((f) => f.endsWith('.png')).length
    : 0;

  // Ensure executables have +x permission
  for (const file of ['hook.mjs', 'quota-meme.mjs']) {
    fs.chmodSync(path.join(BIN_DIR, file), 0o755);
  }
  if (fs.existsSync(NATIVE_DIR)) {
    for (const entry of fs.readdirSync(NATIVE_DIR)) {
      if (entry.endsWith('.py')) {
        fs.chmodSync(path.join(NATIVE_DIR, entry), 0o755);
      }
    }
  }

  console.log(
    `[build-plugin] Built plugin/bin/hook.mjs, plugin/bin/quota-meme.mjs, copied dist/ -> plugin/ui/ (${pngCount} cutout PNG items).`,
  );
}

main().catch((err) => {
  console.error('[build-plugin] Failed:', err);
  process.exit(1);
});

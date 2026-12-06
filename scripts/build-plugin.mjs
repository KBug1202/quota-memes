import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const PLUGIN_DIR = path.join(ROOT_DIR, 'plugin');
const BIN_DIR = path.join(PLUGIN_DIR, 'bin');
const UI_DIR = path.join(PLUGIN_DIR, 'ui');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const TARGET_RELEASE_DIR = path.join(ROOT_DIR, 'target', 'release');

const RUST_BINARIES = ['QuotaMemes', 'quota-meme', 'quota-meme-overlay', 'quota-meme-studio'];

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

  if (process.env.SKIP_CARGO !== '1') {
    execFileSync('cargo', ['build', '--release', '--workspace'], {
      stdio: 'inherit',
      cwd: ROOT_DIR,
    });
  }

  fs.mkdirSync(BIN_DIR, { recursive: true });

  const exeExt = process.platform === 'win32' ? '.exe' : '';
  const copiedBins = [];
  for (const binName of RUST_BINARIES) {
    const fileName = `${binName}${exeExt}`;
    const srcBin = path.join(TARGET_RELEASE_DIR, fileName);
    const destBin = path.join(BIN_DIR, fileName);

    if (!fs.existsSync(srcBin)) {
      if (process.env.SKIP_CARGO === '1') {
        console.warn(`[build-plugin] Skipping missing binary (SKIP_CARGO=1): ${srcBin}`);
        continue;
      }
      throw new Error(`Compiled Rust binary not found: ${srcBin}`);
    }

    fs.copyFileSync(srcBin, destBin);
    if (process.platform !== 'win32') {
      fs.chmodSync(destBin, 0o755);
    }
    copiedBins.push(fileName);
  }

  // Refresh plugin/ui from dist/ (preserves 16 cutout PNGs in dist/items/)
  fs.rmSync(UI_DIR, { recursive: true, force: true });
  copyDirSync(DIST_DIR, UI_DIR);

  const itemsDir = path.join(UI_DIR, 'items');
  const pngCount = fs.existsSync(itemsDir)
    ? fs.readdirSync(itemsDir).filter((f) => f.endsWith('.png')).length
    : 0;

  console.log(
    `[build-plugin] Copied Rust binaries (${copiedBins.join(', ') || 'none'}) -> plugin/bin/, copied dist/ -> plugin/ui/ (${pngCount} cutout PNG items).`,
  );
}

main().catch((err) => {
  console.error('[build-plugin] Failed:', err);
  process.exit(1);
});

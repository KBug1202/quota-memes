import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const SRC_DIR = path.join(ROOT_DIR, 'src');
const STUDIO_HTML = path.join(ROOT_DIR, 'studio.html');

const TARGET_EXTENSIONS = new Set(['.ts', '.tsx', '.css', '.html']);

const BANNED_TOKEN_RULES = [
  {
    name: 'Banned cool-gray Tailwind palette (slate-* / zinc-*)',
    regex: /\b(slate|zinc)-\d{2,3}\b/g,
  },
  {
    name: 'Banned backdrop-blur utility/property',
    regex: /backdrop-blur/g,
  },
  {
    name: 'Banned SVG feTurbulence filter',
    regex: /feTurbulence/g,
  },
  {
    name: 'Banned blurry Tailwind shadow/drop-shadow class',
    regex: /(?<![a-zA-Z0-9-])(shadow-(2xs|xs|sm|md|lg|xl|2xl)|drop-shadow-(xs|sm|md|lg|xl|2xl))(?![a-zA-Z0-9-])/g,
  },
];

const EMOJI_REGEX = /\p{Extended_Pictographic}/gu;
const ALLOWED_SYMBOLS = new Set(['©', '®', '™']);

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (TARGET_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function getLineNumber(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function splitShadowLayers(value) {
  const layers = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    if (ch === ',' && depth === 0) {
      layers.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) layers.push(current.trim());
  return layers;
}

function hasNonZeroBlurInBoxShadow(rawValue) {
  const layers = splitShadowLayers(rawValue);
  for (const layer of layers) {
    const trimmed = layer.trim();
    if (!trimmed) continue;
    if (/^(none|inherit|initial|unset)$/i.test(trimmed)) continue;
    if (/^var\(\s*--paper-shadow-[a-z0-9-]+\s*\)$/i.test(trimmed)) continue;

    // Strip leading/trailing 'inset' keyword and color functions/tokens
    const withoutFunctions = trimmed.replace(/\([^)]*\)/g, ' ');
    const tokens = withoutFunctions.split(/\s+/).filter(Boolean);
    const lengthTokens = [];
    for (const token of tokens) {
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|pt|%)?$/i.test(token)) {
        lengthTokens.push(token);
      }
    }
    // CSS box-shadow grammar: offset-x offset-y [blur-radius [spread-radius]]
    if (lengthTokens.length >= 3) {
      const blurValue = Number.parseFloat(lengthTokens[2]);
      if (Number.isFinite(blurValue) && blurValue !== 0) {
        return true;
      }
    }
  }
  return false;
}

function checkCssBoxShadows(content, relPath, violations) {
  // Mask CSS comments while keeping line offsets intact
  const masked = content.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, ' ')
  );
  const boxShadowRegex = /(^|[;{\s])box-shadow\s*:\s*([^;{}]+)/gim;
  let match;
  while ((match = boxShadowRegex.exec(masked)) !== null) {
    const value = match[2].trim();
    if (hasNonZeroBlurInBoxShadow(value)) {
      const line = getLineNumber(masked, match.index);
      violations.push({
        file: relPath,
        line,
        rule: 'Blurry CSS box-shadow with non-zero blur radius',
        snippet: `box-shadow: ${value}`,
      });
    }
  }
}

function shouldCheckEmoji(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  return (
    normalized === 'studio.html' ||
    normalized.startsWith('src/components/') ||
    normalized.startsWith('src/data/')
  );
}

function main() {
  const files = [];
  if (fs.existsSync(STUDIO_HTML)) {
    files.push(STUDIO_HTML);
  }
  files.push(...walkFiles(SRC_DIR));

  const violations = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(ROOT_DIR, filePath);

    for (const rule of BANNED_TOKEN_RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(content)) !== null) {
        violations.push({
          file: relPath,
          line: getLineNumber(content, match.index),
          rule: rule.name,
          snippet: match[0],
        });
      }
    }

    if (path.extname(filePath) === '.css') {
      checkCssBoxShadows(content, relPath, violations);
    }

    if (shouldCheckEmoji(relPath)) {
      EMOJI_REGEX.lastIndex = 0;
      let match;
      while ((match = EMOJI_REGEX.exec(content)) !== null) {
        if (!ALLOWED_SYMBOLS.has(match[0])) {
          violations.push({
            file: relPath,
            line: getLineNumber(content, match.index),
            rule: 'Banned OS Emoji codepoint in UI/data/HTML',
            snippet: match[0],
          });
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(`[audit-antipatterns] Found ${violations.length} violation(s):`);
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}] -> ${v.snippet}`);
    }
    process.exit(1);
  }

  console.log(`[audit-antipatterns] PASS — scanned ${files.length} file(s), 0 violations.`);
}

main();

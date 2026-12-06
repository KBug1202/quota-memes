import { PRICE_DICTIONARY } from '../data/priceDictionary';
import {
  DEFAULT_VND_RATE,
  type AutofillResult,
  type PriceChipSuggestion,
} from '../types/models';

function foldVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractUrlSlug(rawUrl?: string): string {
  if (!rawUrl || !rawUrl.trim()) return '';
  const decoded = safeDecode(rawUrl.trim());
  try {
    const parsed = new URL(decoded);
    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const lastSegment = segments[segments.length - 1] ?? '';
    const cleaned = lastSegment
      .replace(/\.(html?|php|aspx?|png|jpe?g|webp|gif|svg|avif)$/i, '')
      .replace(/[-_+]+/g, ' ')
      .trim();
    if (cleaned) return cleaned;
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return decoded.replace(/[-_+]+/g, ' ').trim();
  }
}

function cleanFileName(fileName?: string): string {
  if (!fileName || !fileName.trim()) return '';
  return safeDecode(fileName.trim())
    .replace(/^.*[/\\]/, '')
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
}

function parseUsdNumeric(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/,/g, '');
  } else if (/^\d+,\d{1,2}$/.test(normalized)) {
    normalized = normalized.replace(',', '.');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number(n.toFixed(2));
}

function parseVndGroupedNumeric(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (/^\d{1,3}([.,]\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/[.,]/g, '');
  } else {
    normalized = normalized.replace(/,/g, '.');
  }
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function parseDecimalFlexible(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function vndToUsdRounded(vnd: number, vndRate: number): number {
  const usd = vnd / vndRate;
  return Math.max(0.01, Number(usd.toFixed(2)));
}

const NON_WORD_END = '(?![a-zA-Z0-9_\\u00C0-\\u024F\\u1E00-\\u1EFF])';

function stripMatchedTokensForName(raw: string): string {
  return raw
    .replace(/\$\s*\d[\d,]*(?:\.\d+)?/gi, ' ')
    .replace(
      new RegExp(`\\b\\d[\\d,]*(?:[.,]\\d+)?\\s*(?:usd|đô|\\$)${NON_WORD_END}`, 'gi'),
      ' ',
    )
    .replace(
      new RegExp(`\\b\\d[\\d.,]*\\s*(?:vnđ|vnd|đ|d)${NON_WORD_END}`, 'gi'),
      ' ',
    )
    .replace(
      new RegExp(`\\b\\d+(?:[.,]\\d+)?\\s*(?:triệu|trieu|tr|k)${NON_WORD_END}`, 'gi'),
      ' ',
    )
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatSuggestedName(candidate: string): string {
  const cleaned = stripMatchedTokensForName(candidate);
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function extractPriceAutofill(input: {
  text?: string;
  fileName?: string;
  url?: string;
  vndRate?: number;
}): AutofillResult {
  const vndRate =
    Number.isFinite(input.vndRate) && (input.vndRate as number) > 0
      ? (input.vndRate as number)
      : DEFAULT_VND_RATE;

  const textPart = input.text?.trim() ?? '';
  const filePart = cleanFileName(input.fileName);
  const urlPart = extractUrlSlug(input.url);

  const combinedRaw = [textPart, filePart, urlPart].filter(Boolean).join(' ');
  const combinedDecoded = safeDecode(combinedRaw);
  const combinedSearchable = combinedDecoded.replace(/[-_/]+/g, ' ');

  const chips: PriceChipSuggestion[] = [];
  const seenPrices = new Set<number>();

  const pushChip = (chip: PriceChipSuggestion): void => {
    if (!Number.isFinite(chip.priceUSD) || chip.priceUSD <= 0) return;
    const rounded = Number(chip.priceUSD.toFixed(2));
    if (seenPrices.has(rounded)) return;
    seenPrices.add(rounded);
    chips.push({ ...chip, priceUSD: rounded });
  };

  // Tier 1: Regex currency extraction
  let firstRegexPrice: number | null = null;

  // 1a. Prefix $: $19.99, $ 25, $1,250.50
  const prefixDollarRegex = /\$\s*(\d[\d,]*(?:\.\d+)?)/g;
  for (const match of combinedSearchable.matchAll(prefixDollarRegex)) {
    const usd = parseUsdNumeric(match[1]);
    if (usd !== null) {
      if (firstRegexPrice === null) firstRegexPrice = usd;
      pushChip({
        label: `$${usd.toFixed(2)}`,
        priceUSD: usd,
        source: 'regex',
        rawMatch: match[0].trim(),
      });
    }
  }

  // 1b. Suffix USD / $: 15usd, 15.5 USD, 20$
  const suffixUsdRegex = new RegExp(
    `(\\d[\\d,]*(?:[.,]\\d+)?)\\s*(?:usd|\\$|đô)${NON_WORD_END}`,
    'gi',
  );
  for (const match of combinedSearchable.matchAll(suffixUsdRegex)) {
    const usd = parseUsdNumeric(match[1]);
    if (usd !== null) {
      if (firstRegexPrice === null) firstRegexPrice = usd;
      pushChip({
        label: `$${usd.toFixed(2)}`,
        priceUSD: usd,
        source: 'regex',
        rawMatch: match[0].trim(),
      });
    }
  }

  // 1c. Millions VND: 1.8tr, 1,5 triệu, 2trieu
  const millionVndRegex = new RegExp(
    `(\\d+(?:[.,]\\d+)?)\\s*(?:triệu|trieu|tr)${NON_WORD_END}`,
    'gi',
  );
  for (const match of combinedSearchable.matchAll(millionVndRegex)) {
    const millions = parseDecimalFlexible(match[1]);
    if (millions !== null) {
      const usd = vndToUsdRounded(millions * 1_000_000, vndRate);
      if (firstRegexPrice === null) firstRegexPrice = usd;
      pushChip({
        label: `${match[0].trim()} (~$${usd.toFixed(2)})`,
        priceUSD: usd,
        source: 'regex',
        rawMatch: match[0].trim(),
      });
    }
  }

  // 1d. Explicit VND: 450.000đ, 450,000đ, 450000d, 450.000 vnd
  const explicitVndRegex = new RegExp(
    `(\\d+(?:[.,]\\d{3})+|\\d+)\\s*(?:vnđ|vnd|đ|d)${NON_WORD_END}`,
    'gi',
  );
  for (const match of combinedSearchable.matchAll(explicitVndRegex)) {
    const vnd = parseVndGroupedNumeric(match[1]);
    if (vnd !== null) {
      const usd = vndToUsdRounded(vnd, vndRate);
      if (firstRegexPrice === null) firstRegexPrice = usd;
      pushChip({
        label: `${match[0].trim()} (~$${usd.toFixed(2)})`,
        priceUSD: usd,
        source: 'regex',
        rawMatch: match[0].trim(),
      });
    }
  }

  // 1e. Thousands VND suffix k/K: 250k, 35K, 12.5k
  const kVndRegex = new RegExp(
    `(\\d+(?:[.,]\\d{1,2})?)\\s*k${NON_WORD_END}`,
    'gi',
  );
  for (const match of combinedSearchable.matchAll(kVndRegex)) {
    const thousands = parseDecimalFlexible(match[1]);
    if (thousands !== null) {
      const usd = vndToUsdRounded(thousands * 1_000, vndRate);
      if (firstRegexPrice === null) firstRegexPrice = usd;
      pushChip({
        label: `${match[0].trim()} (~$${usd.toFixed(2)})`,
        priceUSD: usd,
        source: 'regex',
        rawMatch: match[0].trim(),
      });
    }
  }

  // Tier 2: Local market dictionary matching
  let firstDictionaryPrice: number | null = null;
  const loweredSearchable = combinedSearchable.toLowerCase();
  const foldedSearchable = foldVietnamese(combinedSearchable);

  for (const entry of PRICE_DICTIONARY) {
    const matched = entry.keywords.some((kw) => {
      const kwLower = kw.toLowerCase();
      const kwFolded = foldVietnamese(kw);
      return (
        loweredSearchable.includes(kwLower) ||
        foldedSearchable.includes(kwFolded)
      );
    });

    if (matched) {
      const usd =
        entry.priceUSD !== undefined
          ? Number(entry.priceUSD.toFixed(2))
          : vndToUsdRounded(entry.priceVND ?? 0, vndRate);
      if (firstDictionaryPrice === null) firstDictionaryPrice = usd;
      pushChip({
        label: `${entry.label} (~$${usd.toFixed(2)})`,
        priceUSD: usd,
        source: 'dictionary',
        rawMatch: entry.label,
      });
    }
  }

  // Tier 3: Multi-number quick-pick extraction (after stripping Tier 1 currency spans)
  const remainingForTier3 = stripMatchedTokensForName(combinedSearchable);
  let firstMultiNumberPrice: number | null = null;
  const numberTokens = remainingForTier3.matchAll(
    /\b(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\b/g,
  );
  for (const match of numberTokens) {
    const rawNum = match[1];
    const groupedVnd = /^\d{1,3}([.,]\d{3})+$/.test(rawNum)
      ? parseVndGroupedNumeric(rawNum)
      : null;

    let candidateUsd: number | null = null;
    if (groupedVnd !== null && groupedVnd >= 1_000) {
      candidateUsd = vndToUsdRounded(groupedVnd, vndRate);
    } else {
      const n = parseDecimalFlexible(rawNum);
      if (n !== null) {
        candidateUsd =
          n >= 10_000
            ? vndToUsdRounded(n, vndRate)
            : Number(n.toFixed(2));
      }
    }

    if (candidateUsd !== null && candidateUsd > 0) {
      if (firstMultiNumberPrice === null) firstMultiNumberPrice = candidateUsd;
      pushChip({
        label: `$${candidateUsd.toFixed(2)}`,
        priceUSD: candidateUsd,
        source: 'multi-number',
        rawMatch: rawNum,
      });
    }
  }

  const nameSource = textPart || filePart || urlPart;
  const suggestedName = formatSuggestedName(nameSource);
  const primaryPriceUSD =
    firstRegexPrice ?? firstDictionaryPrice ?? firstMultiNumberPrice ?? null;

  return {
    suggestedName,
    primaryPriceUSD,
    chips,
  };
}

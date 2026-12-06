import { execFile } from 'node:child_process';
import type { QuotaBucketSnapshot, UsageQuotaSnapshot } from './types';

interface RawAgyBucket {
  id?: string;
  name?: string;
  window?: string;
  remaining_fraction?: number;
  reset_time?: string;
}

interface RawAgyGroup {
  name?: string;
  buckets?: RawAgyBucket[];
}

interface RawAgyUsageOutput {
  status?: string;
  command?: {
    name?: string;
    data?: {
      groups?: RawAgyGroup[];
    };
  };
}

export function parseAgyUsageJson(
  rawJson: string,
  fetchedAt: string = new Date().toISOString(),
): UsageQuotaSnapshot | null {
  try {
    const parsed = JSON.parse(rawJson) as RawAgyUsageOutput;
    const groups = parsed?.command?.data?.groups;
    if (!Array.isArray(groups)) return null;

    const buckets: QuotaBucketSnapshot[] = [];
    for (const group of groups) {
      const groupName = group.name ?? 'Models';
      if (!Array.isArray(group.buckets)) continue;
      for (const b of group.buckets) {
        if (typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction)) {
          continue;
        }
        buckets.push({
          id: b.id ?? `${groupName}-${b.window ?? 'window'}`,
          groupName,
          name: b.name ?? b.window ?? 'Quota',
          window: b.window ?? 'unknown',
          remainingFraction: Math.max(0, Math.min(1, b.remaining_fraction)),
          resetTime: b.reset_time ?? '',
        });
      }
    }

    if (buckets.length === 0) return null;
    return { fetchedAt, buckets };
  } catch {
    return null;
  }
}

export interface FetchQuotaOptions {
  forceRefresh?: boolean;
  cacheTtlMs?: number;
  timeoutMs?: number;
  agyBin?: string;
}

export function fetchAgyUsageQuota(
  cachedSnapshot: UsageQuotaSnapshot | null = null,
  options: FetchQuotaOptions = {},
): Promise<UsageQuotaSnapshot | null> {
  const ttl = options.cacheTtlMs ?? 60_000;
  if (!options.forceRefresh && cachedSnapshot?.fetchedAt) {
    const ageMs = Date.now() - Date.parse(cachedSnapshot.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttl) {
      return Promise.resolve(cachedSnapshot);
    }
  }

  const agyBin = options.agyBin ?? 'agy';
  const timeout = options.timeoutMs ?? 8_000;

  return new Promise((resolve) => {
    try {
      execFile(
        agyBin,
        ['usage', '--json'],
        { timeout, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(cachedSnapshot);
            return;
          }
          const parsed = parseAgyUsageJson(stdout);
          resolve(parsed ?? cachedSnapshot);
        },
      );
    } catch {
      resolve(cachedSnapshot);
    }
  });
}

export function formatQuotaSummaryLine(quota: UsageQuotaSnapshot | null): string {
  if (!quota || quota.buckets.length === 0) return '';
  const gem5h = quota.buckets.find((b) => b.id === 'gemini-5h');
  const gemWk = quota.buckets.find((b) => b.id === 'gemini-weekly');
  const tp5h = quota.buckets.find((b) => b.id === '3p-5h');
  const tpWk = quota.buckets.find((b) => b.id === '3p-weekly');

  const parts: string[] = [];
  if (gem5h || gemWk) {
    const sub: string[] = [];
    if (gem5h) sub.push(`5h ${Math.round(gem5h.remainingFraction * 100)}%`);
    if (gemWk) sub.push(`Tuần ${Math.round(gemWk.remainingFraction * 100)}%`);
    parts.push(`Gemini ${sub.join(' · ')}`);
  }
  if (tp5h || tpWk) {
    const sub: string[] = [];
    if (tp5h) sub.push(`5h ${Math.round(tp5h.remainingFraction * 100)}%`);
    if (tpWk) sub.push(`Tuần ${Math.round(tpWk.remainingFraction * 100)}%`);
    parts.push(`Claude/GPT ${sub.join(' · ')}`);
  }
  return parts.join(' | ');
}

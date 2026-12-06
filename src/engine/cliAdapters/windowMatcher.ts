import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { HyprlandWindowInfo, TrackedAppId } from './types';

interface RawHyprClient {
  address?: string;
  pid?: number;
  workspace?: { id?: number };
  monitor?: number;
  at?: [number, number];
  size?: [number, number];
  class?: string;
  title?: string;
}

export function walkAncestorPids(startPid: number = process.pid): number[] {
  if (process.platform === 'win32') return [startPid];
  const pids: number[] = [];
  const visited = new Set<number>();
  let current = startPid;

  while (current > 1 && !visited.has(current) && pids.length < 32) {
    visited.add(current);
    pids.push(current);
    try {
      const stat = fs.readFileSync(`/proc/${current}/stat`, 'utf8');
      // Format: pid (comm) state ppid ...
      const closeParen = stat.lastIndexOf(')');
      if (closeParen === -1) break;
      const fields = stat.slice(closeParen + 2).trim().split(/\s+/);
      const ppid = Number.parseInt(fields[1] ?? '', 10);
      if (!Number.isFinite(ppid) || ppid <= 1) break;
      current = ppid;
    } catch {
      break;
    }
  }
  return pids;
}

function getWindowsAiClients(): HyprlandWindowInfo[] {
  try {
    const ps =
      'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress';
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      timeout: 1200,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(out) as unknown;
    const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    const results: HyprlandWindowInfo[] = [];
    for (const r of rows as Array<{ Id?: number; ProcessName?: string; MainWindowTitle?: string }>) {
      const pname = String(r.ProcessName ?? '').toLowerCase();
      const title = String(r.MainWindowTitle ?? '');
      const ltitle = title.toLowerCase();
      let appId: TrackedAppId | undefined;
      if (pname.includes('antigravity') || ltitle.includes('antigravity')) appId = 'antigravity-desktop';
      else if (pname.includes('cursor')) appId = 'cursor-ext';
      else if (pname === 'code' || pname.includes('code')) appId = 'vscode-ext';
      else if (pname.includes('claude')) appId = 'claude-code-cli';
      else if (['windowsterminal', 'pwsh', 'powershell', 'cmd', 'alacritty', 'wezterm-gui'].includes(pname)) {
        appId = 'antigravity-cli';
      }
      if (!appId || typeof r.Id !== 'number') continue;
      results.push({
        address: `win:${r.Id}`,
        pid: r.Id,
        workspaceId: 1,
        monitorId: 0,
        x: 0,
        y: 0,
        width: 1280,
        height: 800,
        className: pname,
        title,
        appId,
      });
    }
    return results;
  } catch {
    return [];
  }
}

function getHyprlandClients(): RawHyprClient[] {
  if (process.platform === 'win32') return [];
  try {
    const out = execFileSync('hyprctl', ['clients', '-j'], {
      encoding: 'utf8',
      timeout: 600,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(out) as unknown;
    return Array.isArray(parsed) ? (parsed as RawHyprClient[]) : [];
  } catch {
    return [];
  }
}

function toWindowInfo(raw: RawHyprClient, appId?: TrackedAppId): HyprlandWindowInfo | null {
  if (!raw.address || typeof raw.pid !== 'number') return null;
  const [x, y] = Array.isArray(raw.at) ? raw.at : [0, 0];
  const [width, height] = Array.isArray(raw.size) ? raw.size : [0, 0];
  return {
    address: raw.address,
    pid: raw.pid,
    workspaceId: raw.workspace?.id ?? 0,
    monitorId: typeof raw.monitor === 'number' ? raw.monitor : 0,
    x,
    y,
    width,
    height,
    className: raw.class ?? '',
    title: raw.title ?? '',
    appId,
  };
}

export function resolveHyprlandWindowForPid(
  startPid: number = process.pid,
): HyprlandWindowInfo | null {
  const ancestors = new Set(walkAncestorPids(startPid));
  if (ancestors.size === 0) return null;

  const clients = getHyprlandClients();
  for (const c of clients) {
    if (typeof c.pid === 'number' && ancestors.has(c.pid)) {
      return toWindowInfo(c);
    }
  }
  return null;
}

function readProcChildrenMap(): {
  childrenByPpid: Map<number, number[]>;
  commByPid: Map<number, string>;
} {
  const childrenByPpid = new Map<number, number[]>();
  const commByPid = new Map<number, string>();
  try {
    const entries = fs.readdirSync('/proc');
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number.parseInt(entry, 10);
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const openP = stat.indexOf('(');
        const closeP = stat.lastIndexOf(')');
        if (openP === -1 || closeP === -1) continue;
        const comm = stat.slice(openP + 1, closeP).toLowerCase();
        const fields = stat.slice(closeP + 2).trim().split(/\s+/);
        const ppid = Number.parseInt(fields[1] ?? '', 10);
        commByPid.set(pid, comm);
        if (Number.isFinite(ppid)) {
          const arr = childrenByPpid.get(ppid) ?? [];
          arr.push(pid);
          childrenByPpid.set(ppid, arr);
        }
      } catch {
        // Process exited
      }
    }
  } catch {
    // /proc unavailable
  }
  return { childrenByPpid, commByPid };
}

function detectAppFromTree(
  rootPid: number,
  className: string,
  title: string,
  childrenByPpid: Map<number, number[]>,
  commByPid: Map<number, string>,
): TrackedAppId | null {
  const cls = className.toLowerCase();
  const ttl = title.toLowerCase();

  if (cls.includes('antigravity') || ttl.includes('antigravity')) {
    return 'antigravity-desktop';
  }
  if (cls === 'cursor' || cls.includes('cursor')) return 'cursor-ext';
  if (cls === 'code' || cls === 'code-oss' || cls.includes('visual studio code')) {
    return 'vscode-ext';
  }

  // BFS descendants of terminal window PID
  const queue = [rootPid];
  const seen = new Set<number>([rootPid]);
  while (queue.length > 0) {
    const pid = queue.shift()!;
    const comm = commByPid.get(pid) ?? '';
    if (comm === 'agy' || comm.startsWith('antigravity')) return 'antigravity-cli';
    if (comm === 'claude') return 'claude-code-cli';
    if (comm === 'codex') return 'codex-cli';
    if (comm === 'gemini') return 'gemini-cli';

    // Also inspect cmdline for node-wrapped CLIs (claude/codex/gemini)
    if (comm === 'node' || comm === 'bun' || comm === 'python3') {
      try {
        const cmdline = fs
          .readFileSync(`/proc/${pid}/cmdline`, 'utf8')
          .replace(/\0/g, ' ')
          .toLowerCase();
        if (/\bclaude\b/.test(cmdline) && !cmdline.includes('quota-meme')) {
          return 'claude-code-cli';
        }
        if (/\bcodex\b/.test(cmdline)) return 'codex-cli';
        if (/\bgemini\b/.test(cmdline) && !cmdline.includes('antigravity')) {
          return 'gemini-cli';
        }
      } catch {
        // ignore
      }
    }

    for (const child of childrenByPpid.get(pid) ?? []) {
      if (!seen.has(child)) {
        seen.add(child);
        queue.push(child);
      }
    }
  }

  if (ttl === 'agy' || ttl.startsWith('agy ')) return 'antigravity-cli';
  return null;
}

export function scanActiveAiWindows(): HyprlandWindowInfo[] {
  if (process.platform === 'win32') {
    return getWindowsAiClients();
  }
  const clients = getHyprlandClients();
  if (clients.length === 0) return [];
  const { childrenByPpid, commByPid } = readProcChildrenMap();
  const out: HyprlandWindowInfo[] = [];

  for (const c of clients) {
    if (typeof c.pid !== 'number') continue;
    const appId = detectAppFromTree(
      c.pid,
      c.class ?? '',
      c.title ?? '',
      childrenByPpid,
      commByPid,
    );
    if (!appId) continue;
    const info = toWindowInfo(c, appId);
    if (info) out.push(info);
  }
  return out;
}

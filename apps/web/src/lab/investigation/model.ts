import type { Issue, SessionView, Turn } from '@debrief/core';
import { basename } from '@debrief/core';

export interface WriteEvent {
  id: string;
  ms: number;
  at: string;
  sessionId: string;
  project: string;
  title: string;
  path: string;
  parts: string[];
  added: number;
  removed: number;
  turnId?: string;
}

export interface FailureEvent {
  id: string;
  ms: number;
  at: string;
  sessionId: string;
  project: string;
  title: string;
  detail?: string;
  kind: 'test' | 'command' | 'api' | 'tool' | 'activity';
  resolved: boolean;
  /** Paths touched in the same turn / nearby window. */
  relatedPaths: string[];
  turnId?: string;
}

export interface FolderNode {
  /** Path prefix, '' for root. */
  key: string;
  name: string;
  writes: number;
  churn: number;
  files: number;
  failures: number;
  agents: Set<string>;
  children: Map<string, FolderNode>;
  /** Leaf paths directly under this folder (not in subfolders). */
  leafPaths: Set<string>;
}

export interface MosaicItem {
  id: string;
  label: string;
  kind: 'folder' | 'file' | 'other';
  weight: number;
  writes: number;
  churn: number;
  files: number;
  failures: number;
  agents: number;
  /** Drill target for folders; path for files. */
  target: string;
}

export interface TimeBucket {
  index: number;
  start: number;
  end: number;
  writes: number;
  failures: number;
}

export interface InvestigationIndex {
  views: SessionView[];
  writes: WriteEvent[];
  failures: FailureEvent[];
  tMin: number;
  tMax: number;
  projects: string[];
  fileStats: Map<string, { writes: number; churn: number; agents: Set<string>; failures: number }>;
}

const BUCKETS = 64;

export function buildIndex(views: SessionView[], projectFilter?: string): InvestigationIndex {
  const scoped = projectFilter ? views.filter((view) => view.meta.project === projectFilter) : views;
  const writes: WriteEvent[] = [];
  const failures: FailureEvent[] = [];
  const fileStats = new Map<
    string,
    { writes: number; churn: number; agents: Set<string>; failures: number }
  >();

  for (const view of scoped) {
    const turnByActivity = new Map<string, Turn>();
    for (const turn of view.turns) {
      for (const activity of turn.activities) turnByActivity.set(activity.id, turn);
    }

    for (const activity of view.activities) {
      const turn = turnByActivity.get(activity.id);
      for (const event of activity.events) {
        if (event.type === 'WRITE' && event.meta?.filePath) {
          const path = event.meta.filePath;
          const ms = Date.parse(event.timestamp);
          if (!Number.isFinite(ms)) continue;
          const added = event.meta.added ?? 0;
          const removed = event.meta.removed ?? 0;
          writes.push({
            id: event.id,
            ms,
            at: event.timestamp,
            sessionId: view.meta.id,
            project: view.meta.project,
            title: view.meta.title,
            path,
            parts: path.split('/').filter(Boolean),
            added,
            removed,
            turnId: turn?.id,
          });
          const stat = fileStats.get(path) ?? {
            writes: 0,
            churn: 0,
            agents: new Set<string>(),
            failures: 0,
          };
          stat.writes += 1;
          stat.churn += added + removed;
          stat.agents.add(view.meta.id);
          fileStats.set(path, stat);
        }

        if (event.status === 'error' || event.type === 'ERROR') {
          const ms = Date.parse(event.timestamp);
          if (!Number.isFinite(ms)) continue;
          const related = turn?.files.map((file) => file.path) ?? activity.files;
          failures.push({
            id: `ev-${event.id}`,
            ms,
            at: event.timestamp,
            sessionId: view.meta.id,
            project: view.meta.project,
            title: event.title,
            detail: event.detail || event.meta?.errorText,
            kind: event.type === 'TEST' ? 'test' : event.type === 'COMMAND' ? 'command' : 'activity',
            resolved: false,
            relatedPaths: related.slice(0, 40),
            turnId: turn?.id,
          });
          for (const path of related) {
            const stat = fileStats.get(path) ?? {
              writes: 0,
              churn: 0,
              agents: new Set<string>(),
              failures: 0,
            };
            stat.failures += 1;
            fileStats.set(path, stat);
          }
        }
      }
    }

    for (const issue of view.issues) {
      const ms = Date.parse(issue.at);
      if (!Number.isFinite(ms)) continue;
      const turn = nearestTurn(view.turns, ms);
      failures.push({
        id: `issue-${issue.id}`,
        ms,
        at: issue.at,
        sessionId: view.meta.id,
        project: view.meta.project,
        title: issue.title,
        detail: issue.detail,
        kind: issue.kind,
        resolved: issue.resolved,
        relatedPaths: turn?.files.map((file) => file.path).slice(0, 40) ?? [],
        turnId: turn?.id,
      });
    }
  }

  writes.sort((a, b) => a.ms - b.ms);
  failures.sort((a, b) => a.ms - b.ms);

  const times = [
    ...writes.map((w) => w.ms),
    ...failures.map((f) => f.ms),
    ...scoped.map((view) => Date.parse(view.meta.startedAt)),
    ...scoped.map((view) => Date.parse(view.meta.updatedAt)),
  ].filter((t) => Number.isFinite(t));

  const tMin = times.length ? Math.min(...times) : Date.now() - 3_600_000;
  const tMax = times.length ? Math.max(...times) : Date.now();

  const projects = [...new Set(scoped.map((view) => view.meta.project))].sort();

  return { views: scoped, writes, failures, tMin, tMax: Math.max(tMax, tMin + 60_000), projects, fileStats };
}

export function filterWrites(
  index: InvestigationIndex,
  brush: [number, number] | null,
  folderPrefix: string,
): WriteEvent[] {
  return index.writes.filter((write) => {
    if (brush && (write.ms < brush[0] || write.ms > brush[1])) return false;
    if (folderPrefix) {
      const under = write.path === folderPrefix || write.path.startsWith(`${folderPrefix}/`);
      if (!under) return false;
    }
    return true;
  });
}

export function filterFailures(
  index: InvestigationIndex,
  brush: [number, number] | null,
  folderPrefix: string,
): FailureEvent[] {
  return index.failures.filter((failure) => {
    if (brush && (failure.ms < brush[0] || failure.ms > brush[1])) return false;
    if (folderPrefix) {
      const hit = failure.relatedPaths.some(
        (path) => path === folderPrefix || path.startsWith(`${folderPrefix}/`),
      );
      // Keep failures with no related paths visible at root only
      if (failure.relatedPaths.length && !hit) return false;
      if (!failure.relatedPaths.length && folderPrefix) return false;
    }
    return true;
  });
}

export function buildTimeBuckets(index: InvestigationIndex): TimeBucket[] {
  const min = index.tMin;
  const max = index.tMax;
  const span = Math.max(max - min, 1);
  const buckets: TimeBucket[] = Array.from({ length: BUCKETS }, (_, index_) => {
    const start = min + (span * index_) / BUCKETS;
    const end = min + (span * (index_ + 1)) / BUCKETS;
    return { index: index_, start, end, writes: 0, failures: 0 };
  });

  for (const write of index.writes) {
    if (write.ms < min || write.ms > max) continue;
    const i = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((write.ms - min) / span) * BUCKETS)));
    buckets[i]!.writes += 1;
  }
  for (const failure of index.failures) {
    if (failure.ms < min || failure.ms > max) continue;
    const i = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((failure.ms - min) / span) * BUCKETS)));
    buckets[i]!.failures += 1;
  }
  return buckets;
}

/** Children mosaic at `folderPrefix` ('' = project root of filtered writes). */
export function mosaicAt(
  writes: WriteEvent[],
  failures: FailureEvent[],
  folderPrefix: string,
  limit = 36,
): MosaicItem[] {
  const depth = folderPrefix ? folderPrefix.split('/').filter(Boolean).length : 0;
  const folders = new Map<
    string,
    { writes: number; churn: number; files: Set<string>; failures: number; agents: Set<string> }
  >();
  const leaves = new Map<
    string,
    { writes: number; churn: number; failures: number; agents: Set<string> }
  >();

  for (const write of writes) {
    if (folderPrefix) {
      if (write.path !== folderPrefix && !write.path.startsWith(`${folderPrefix}/`)) continue;
    }
    const parts = write.parts;
    if (parts.length > depth + 1) {
      const childKey = parts.slice(0, depth + 1).join('/');
      const row = folders.get(childKey) ?? {
        writes: 0,
        churn: 0,
        files: new Set<string>(),
        failures: 0,
        agents: new Set<string>(),
      };
      row.writes += 1;
      row.churn += write.added + write.removed;
      row.files.add(write.path);
      row.agents.add(write.sessionId);
      folders.set(childKey, row);
    } else if (parts.length === depth + 1 || (folderPrefix && write.path === folderPrefix)) {
      // file at this level
      const path = write.path;
      const row = leaves.get(path) ?? {
        writes: 0,
        churn: 0,
        failures: 0,
        agents: new Set<string>(),
      };
      row.writes += 1;
      row.churn += write.added + write.removed;
      row.agents.add(write.sessionId);
      leaves.set(path, row);
    }
  }

  for (const failure of failures) {
    for (const path of failure.relatedPaths) {
      if (folderPrefix && path !== folderPrefix && !path.startsWith(`${folderPrefix}/`)) continue;
      const parts = path.split('/').filter(Boolean);
      if (parts.length > depth + 1) {
        const childKey = parts.slice(0, depth + 1).join('/');
        const row = folders.get(childKey);
        if (row) row.failures += 1;
      } else {
        const row = leaves.get(path);
        if (row) row.failures += 1;
      }
    }
  }

  const items: MosaicItem[] = [];

  for (const [key, row] of folders) {
    items.push({
      id: `dir:${key}`,
      label: key.split('/').pop() || key,
      kind: 'folder',
      weight: Math.max(row.churn + row.writes * 3 + row.files.size * 2 + row.failures * 20, 1),
      writes: row.writes,
      churn: row.churn,
      files: row.files.size,
      failures: row.failures,
      agents: row.agents.size,
      target: key,
    });
  }

  for (const [path, row] of leaves) {
    items.push({
      id: `file:${path}`,
      label: basename(path),
      kind: 'file',
      weight: Math.max(row.churn + row.writes * 4 + row.failures * 25, 1),
      writes: row.writes,
      churn: row.churn,
      files: 1,
      failures: row.failures,
      agents: row.agents.size,
      target: path,
    });
  }

  items.sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));

  if (items.length <= limit) return items;

  const head = items.slice(0, limit - 1);
  const rest = items.slice(limit - 1);
  head.push({
    id: 'other',
    label: `+${rest.length} more`,
    kind: 'other',
    weight: rest.reduce((sum, item) => sum + item.weight, 0),
    writes: rest.reduce((sum, item) => sum + item.writes, 0),
    churn: rest.reduce((sum, item) => sum + item.churn, 0),
    files: rest.reduce((sum, item) => sum + item.files, 0),
    failures: rest.reduce((sum, item) => sum + item.failures, 0),
    agents: 0,
    target: folderPrefix,
  });
  return head;
}

export function icicleLevels(
  writes: WriteEvent[],
  folderPrefix: string,
  maxDepth = 4,
): { depth: number; segments: { key: string; label: string; weight: number; failures: number }[] }[] {
  const depth0 = folderPrefix ? folderPrefix.split('/').filter(Boolean).length : 0;
  const levels: {
    depth: number;
    segments: { key: string; label: string; weight: number; failures: number }[];
  }[] = [];

  for (let d = 0; d < maxDepth; d += 1) {
    const targetDepth = depth0 + d + 1;
    const counts = new Map<string, { weight: number; failures: number }>();
    for (const write of writes) {
      if (folderPrefix && write.path !== folderPrefix && !write.path.startsWith(`${folderPrefix}/`)) {
        continue;
      }
      if (write.parts.length < targetDepth) continue;
      const key = write.parts.slice(0, targetDepth).join('/');
      const row = counts.get(key) ?? { weight: 0, failures: 0 };
      row.weight += 1 + write.added + write.removed;
      counts.set(key, row);
    }
    const segments = [...counts.entries()]
      .map(([key, row]) => ({
        key,
        label: key.split('/').pop() || key,
        weight: row.weight,
        failures: row.failures,
      }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 20);
    if (!segments.length) break;
    levels.push({ depth: targetDepth, segments });
  }
  return levels;
}

export function zoomAround(ms: number, tMin: number, tMax: number, windowMs = 8 * 60_000): [number, number] {
  const half = windowMs / 2;
  let a = ms - half;
  let b = ms + half;
  if (a < tMin) {
    b += tMin - a;
    a = tMin;
  }
  if (b > tMax) {
    a -= b - tMax;
    b = tMax;
  }
  return [Math.max(a, tMin), Math.min(b, tMax)];
}

function nearestTurn(turns: Turn[], ms: number): Turn | undefined {
  let best: Turn | undefined;
  let bestDist = Infinity;
  for (const turn of turns) {
    const start = Date.parse(turn.startedAt);
    const end = Date.parse(turn.endedAt);
    if (ms >= start && ms <= end) return turn;
    const dist = Math.min(Math.abs(ms - start), Math.abs(ms - end));
    if (dist < bestDist) {
      bestDist = dist;
      best = turn;
    }
  }
  return best;
}

export function summarizeScope(
  writes: WriteEvent[],
  failures: FailureEvent[],
): { files: number; writes: number; churn: number; agents: number; openFailures: number } {
  const files = new Set(writes.map((w) => w.path));
  const agents = new Set(writes.map((w) => w.sessionId));
  let churn = 0;
  for (const write of writes) churn += write.added + write.removed;
  return {
    files: files.size,
    writes: writes.length,
    churn,
    agents: agents.size,
    openFailures: failures.filter((f) => !f.resolved).length,
  };
}

export type { Issue };

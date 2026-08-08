import type { SessionMeta, SessionView } from '@debrief/core';
import { basename, dirname } from '@debrief/core';
import { fetchSession } from '../api.js';

const cache = new Map<string, SessionView>();

/** Load full views for many sessions; caches so experiment switches stay snappy. */
export async function loadFleetViews(
  metas: SessionMeta[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<SessionView[]> {
  const total = metas.length;
  let loaded = 0;
  const views = await Promise.all(
    metas.map(async (meta) => {
      const cached = cache.get(meta.id);
      if (cached) {
        loaded += 1;
        onProgress?.(loaded, total);
        return cached;
      }
      try {
        const view = await fetchSession(meta.id);
        cache.set(meta.id, view);
        loaded += 1;
        onProgress?.(loaded, total);
        return view;
      } catch {
        loaded += 1;
        onProgress?.(loaded, total);
        return undefined;
      }
    }),
  );
  return views.filter((view): view is SessionView => Boolean(view));
}

export function invalidateLabCache(id?: string) {
  if (id) cache.delete(id);
  else cache.clear();
}

export interface WriteHit {
  at: string;
  ms: number;
  sessionId: string;
  project: string;
  title: string;
  path: string;
  name: string;
  folder: string;
  added: number;
  removed: number;
}

/** Flatten WRITE events across views for stream / density / collision. */
export function collectWrites(views: SessionView[]): WriteHit[] {
  const hits: WriteHit[] = [];
  for (const view of views) {
    for (const activity of view.activities) {
      for (const event of activity.events) {
        if (event.type !== 'WRITE') continue;
        const path = event.meta?.filePath;
        if (!path) continue;
        const ms = Date.parse(event.timestamp);
        if (!Number.isFinite(ms)) continue;
        hits.push({
          at: event.timestamp,
          ms,
          sessionId: view.meta.id,
          project: view.meta.project,
          title: view.meta.title,
          path,
          name: basename(path),
          folder: clusterKey(path),
          added: event.meta?.added ?? 0,
          removed: event.meta?.removed ?? 0,
        });
      }
    }
  }
  return hits.sort((a, b) => a.ms - b.ms);
}

export function clusterKey(path: string): string {
  const dir = dirname(path);
  if (!dir || dir === '.') return '';
  const parts = dir.split('/').filter(Boolean);
  if (parts.length <= 2) return dir;
  return parts.slice(0, 2).join('/');
}

export function shortAgent(meta: SessionMeta): string {
  const title = meta.title.trim() || 'untitled';
  return title.length > 36 ? `${title.slice(0, 34)}…` : title;
}

export function sessionColor(index: number): string {
  const palette = [
    'var(--color-mark)',
    '#0ea5e9',
    '#8b5cf6',
    '#f59e0b',
    '#ef4444',
    '#14b8a6',
    '#64748b',
    '#ec4899',
  ];
  return palette[index % palette.length]!;
}

export type Phase = 'explore' | 'edit' | 'test';

export function phaseOfKind(kind: string): Phase {
  if (kind === 'TEST') return 'test';
  if (kind === 'EDIT' || kind === 'COMMAND') return 'edit';
  return 'explore';
}

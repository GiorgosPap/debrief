import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { plural } from '@debrief/core';
import { clusterKey, collectWrites } from '../data.js';
import { layoutTreemap } from '../../components/map/treemap.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

const W = 720;
const H = 360;

interface Tile {
  id: string;
  path: string;
  weight: number;
  agents: number;
  writes: number;
}

export function ProjectBlast({ views }: { views: SessionView[] }) {
  const projects = useMemo(() => {
    const set = new Map<string, SessionView[]>();
    for (const view of views) {
      const list = set.get(view.meta.project) ?? [];
      list.push(view);
      set.set(view.meta.project, list);
    }
    return [...set.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [views]);

  const [project, setProject] = useState(projects[0]?.[0] ?? '');

  const tiles = useMemo(() => {
    const scoped = views.filter((view) => view.meta.project === project);
    const writes = collectWrites(scoped);
    const byPath = new Map<string, { writes: number; agents: Set<string>; churn: number }>();
    for (const hit of writes) {
      const row = byPath.get(hit.path) ?? { writes: 0, agents: new Set(), churn: 0 };
      row.writes += 1;
      row.agents.add(hit.sessionId);
      row.churn += hit.added + hit.removed;
      byPath.set(hit.path, row);
    }
    const items: Tile[] = [...byPath.entries()]
      .map(([path, row]) => ({
        id: path,
        path,
        weight: Math.max(row.churn + row.writes * 4 + row.agents.size * 6, 1),
        agents: row.agents.size,
        writes: row.writes,
      }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 60);
    return layoutTreemap(items, W, H);
  }, [views, project]);

  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tile of tiles) {
      const key = clusterKey(tile.item.path) || '(root)';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [tiles]);

  if (!projects.length) {
    return <p className="text-sm text-ink-faint">No projects.</p>;
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {projects.map(([name, list]) => (
          <button
            key={name}
            type="button"
            onClick={() => setProject(name)}
            className={cx(
              'border px-3 py-1.5 text-[12px] transition-colors',
              project === name
                ? 'border-[color-mix(in_srgb,var(--color-mark)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mark)_10%,var(--color-panel))] text-ink'
                : 'border-line bg-panel text-ink-mid hover:bg-hover',
            )}
          >
            {name}
            <span className="ml-1.5 text-ink-faint">{list.length}</span>
          </button>
        ))}
      </div>

      <p className="mb-2 text-[12.5px] text-ink-mid">
        {plural(tiles.length, 'file')} in treemap · folders:{' '}
        {folders.map(([name, n]) => `${name} (${n})`).join(' · ') || '—'}
      </p>

      {tiles.length === 0 ? (
        <p className="text-sm text-ink-faint">No writes recorded for this project.</p>
      ) : (
        <div className="border border-line bg-panel p-2">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Project blast treemap">
            {tiles.map((tile) => {
              const gap = 1.5;
              const x = tile.x + gap;
              const y = tile.y + gap;
              const w = Math.max(tile.w - gap * 2, 0);
              const h = Math.max(tile.h - gap * 2, 0);
              const multi = tile.item.agents > 1;
              return (
                <g key={tile.item.id}>
                  <title>
                    {tile.item.path} · {tile.item.writes} writes · {tile.item.agents} agents
                  </title>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    className={multi ? 'fill-rose-500 dark:fill-rose-400' : 'fill-[var(--color-mark)]'}
                    opacity={0.55 + Math.min(tile.item.agents, 4) * 0.1}
                  />
                  {w > 64 && h > 26 ? (
                    <text
                      x={x + 5}
                      y={y + 15}
                      className="fill-white text-[10px]"
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {tile.item.path.split('/').pop()}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      <p className="mt-2 text-[11px] text-ink-faint">
        <span className={cx('mr-1 inline-block h-2 w-2', TONE.change.fill)} /> one agent
        <span className={cx('ml-3 mr-1 inline-block h-2 w-2', TONE.alert.fill)} /> multi-agent
      </p>
    </div>
  );
}

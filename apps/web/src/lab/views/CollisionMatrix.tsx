import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { plural } from '@debrief/core';
import { collectWrites, shortAgent } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

export function CollisionMatrix({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const writes = collectWrites(views);
    const byPath = new Map<string, Set<string>>();
    for (const hit of writes) {
      const set = byPath.get(hit.path) ?? new Set();
      set.add(hit.sessionId);
      byPath.set(hit.path, set);
    }

    const collisions = [...byPath.entries()]
      .filter(([, agents]) => agents.size > 1)
      .map(([path, agents]) => ({
        path,
        agents: [...agents],
        count: agents.size,
      }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));

    const agentIds = views.map((view) => view.meta.id);
    const labels = new Map(views.map((view) => [view.meta.id, shortAgent(view.meta)]));

    // Matrix: top colliding paths × agents
    const paths = collisions.slice(0, 24).map((row) => row.path);
    const cells = new Map<string, number>();
    for (const hit of writes) {
      if (!paths.includes(hit.path)) continue;
      const key = `${hit.path}\0${hit.sessionId}`;
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }

    return { collisions, paths, agentIds, labels, cells, totalTouched: byPath.size };
  }, [views]);

  if (!model.collisions.length) {
    return (
      <p className="text-[13px] text-ink-mid">
        No multi-agent file collisions in the loaded sessions
        <span className="text-ink-faint">
          {' '}
          ({model.totalTouched} distinct paths touched).
        </span>
      </p>
    );
  }

  const max = Math.max(1, ...model.cells.values());

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">
        <span className={TONE.alert.text}>{plural(model.collisions.length, 'path')}</span>
        {' '}touched by 2+ agents · showing top {model.paths.length}
      </p>

      <div className="overflow-x-auto border border-line bg-panel">
        <table className="w-full min-w-[480px] border-collapse text-left">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-panel px-2.5 py-2 font-mono text-[10px] uppercase text-ink-faint">
                Path
              </th>
              {model.agentIds.map((id) => (
                <th
                  key={id}
                  className="max-w-[4.5rem] truncate px-1 py-2 text-center font-mono text-[9.5px] font-normal text-ink-faint"
                  title={model.labels.get(id)}
                >
                  {model.labels.get(id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.paths.map((path) => (
              <tr key={path} className="border-t border-line/80">
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-[16rem] truncate bg-panel px-2.5 py-1 font-mono text-[11px] font-normal text-ink-mid"
                  title={path}
                >
                  {path}
                </th>
                {model.agentIds.map((id) => {
                  const value = model.cells.get(`${path}\0${id}`) ?? 0;
                  return (
                    <td key={id} className="p-1">
                      <div
                        className={cx(
                          'mx-auto h-6 w-full min-w-[1.25rem] max-w-[2rem]',
                          value > 0 ? TONE.alert.fill : 'bg-hover',
                        )}
                        style={value > 0 ? { opacity: 0.25 + (value / max) * 0.75 } : undefined}
                        title={value ? `${value} writes` : undefined}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

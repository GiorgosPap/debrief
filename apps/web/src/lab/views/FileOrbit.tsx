import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { basename, plural } from '@debrief/core';
import { clusterKey, collectWrites } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

export function FileOrbit({ view }: { view: SessionView }) {
  const [selected, setSelected] = useState<string>();
  const rows = useMemo(() => {
    const churn = new Map<string, { added: number; removed: number }>();
    for (const hit of collectWrites([view])) {
      const row = churn.get(hit.path) ?? { added: 0, removed: 0 };
      row.added += hit.added;
      row.removed += hit.removed;
      churn.set(hit.path, row);
    }
    return [...view.files]
      .map((file) => {
        const lines = churn.get(file.path) ?? { added: 0, removed: 0 };
        const score = file.edits * 10 + file.reads + lines.added + lines.removed;
        return {
          path: file.path,
          name: basename(file.path),
          folder: clusterKey(file.path) || '(root)',
          edits: file.edits,
          reads: file.reads,
          score,
          ...lines,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 40);
  }, [view]);

  const max = Math.max(1, ...rows.map((row) => row.score));
  const active = rows.find((row) => row.path === selected);

  if (!rows.length) {
    return <p className="text-sm text-ink-faint">No files touched.</p>;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
      <div className="relative mx-auto aspect-square w-full max-w-[420px]">
        <div className="absolute inset-[18%] rounded-full border border-line" />
        <div className="absolute inset-[36%] rounded-full border border-line/70" />
        <div className="absolute inset-[54%] rounded-full border border-line/50" />
        {rows.map((row, index) => {
          const ring = row.edits > 0 ? 0.22 : 0.42;
          const angle = (index / rows.length) * Math.PI * 2 - Math.PI / 2;
          const x = 50 + Math.cos(angle) * ring * 100;
          const y = 50 + Math.sin(angle) * ring * 100;
          const size = 6 + (row.score / max) * 14;
          return (
            <button
              key={row.path}
              type="button"
              title={row.path}
              onClick={() => setSelected(row.path === selected ? undefined : row.path)}
              className={cx(
                'absolute -translate-x-1/2 -translate-y-1/2 rounded-full',
                row.edits > 0 ? TONE.change.fill : 'bg-ink-faint',
                selected === row.path && 'ring-2 ring-ink',
              )}
              style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, opacity: 0.85 }}
            />
          );
        })}
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-center font-mono text-[11px] text-ink-faint">
            inner = edits
            <br />
            outer = reads
          </p>
        </div>
      </div>

      <div>
        <p className="mb-2 text-[12px] text-ink-mid">{plural(rows.length, 'file')} ranked</p>
        <ul className="max-h-[420px] space-y-1 overflow-y-auto text-[12px]">
          {rows.slice(0, 20).map((row) => (
            <li key={row.path}>
              <button
                type="button"
                onClick={() => setSelected(row.path)}
                className={cx(
                  'w-full truncate px-2 py-1 text-left font-mono transition-colors',
                  selected === row.path ? 'bg-hover text-ink' : 'text-ink-mid hover:bg-hover/60',
                )}
              >
                {row.name}
              </button>
            </li>
          ))}
        </ul>
        {active ? (
          <div className="mt-3 border border-line bg-panel px-3 py-2 text-[12px]">
            <p className="font-mono text-ink">{active.path}</p>
            <p className="mt-1 text-ink-mid">
              {active.edits ? `${plural(active.edits, 'edit')} · ` : null}
              {active.reads ? `${plural(active.reads, 'read')} · ` : null}
              <span className="font-mono">
                +{active.added}/−{active.removed}
              </span>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

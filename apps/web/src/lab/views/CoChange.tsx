import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { basename, plural } from '@debrief/core';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

/**
 * Co-change coupling — files that keep appearing in the same turn.
 *
 * Software visualization classic (Zimmermann et al. / evolutionary coupling):
 * if A and B change together, reviewing one means glancing at the other.
 */
export function CoChange({ views }: { views: SessionView[] }) {
  const [selected, setSelected] = useState<string>();
  const pairs = useMemo(() => buildPairs(views), [views]);
  const max = pairs[0]?.count ?? 1;

  const related = selected
    ? pairs
        .filter((pair) => pair.a === selected || pair.b === selected)
        .flatMap((pair) => [
          { path: pair.a === selected ? pair.b : pair.a, count: pair.count },
        ])
        .sort((a, b) => b.count - a.count)
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_14rem]">
      <div>
        <p className="mb-3 max-w-2xl text-[13px] text-ink-mid">
          Edges = files rewritten in the same turn. Thick = strong coupling.
          Use this after a big refactor to find “if you review X, also open Y”.
        </p>
        {pairs.length === 0 ? (
          <p className="text-sm text-ink-faint">Not enough co-changes yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {pairs.slice(0, 40).map((pair) => (
              <li key={`${pair.a}|${pair.b}`}>
                <button
                  type="button"
                  onClick={() => setSelected(pair.a)}
                  className="grid w-full grid-cols-[1fr_4rem_1fr] items-center gap-2 text-left"
                >
                  <span
                    className={cx(
                      'truncate font-mono text-[11.5px]',
                      selected === pair.a ? TONE.change.text : 'text-ink-mid',
                    )}
                    title={pair.a}
                  >
                    {basename(pair.a)}
                  </span>
                  <span className="flex items-center justify-center gap-1">
                    <span
                      className={cx('h-1 rounded-full', TONE.change.fill)}
                      style={{ width: 8 + (pair.count / max) * 28 }}
                    />
                    <span className="font-mono text-[10px] text-ink-faint">{pair.count}</span>
                  </span>
                  <span
                    className={cx(
                      'truncate text-right font-mono text-[11.5px]',
                      selected === pair.b ? TONE.change.text : 'text-ink-mid',
                    )}
                    title={pair.b}
                  >
                    {basename(pair.b)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className="border border-line bg-panel px-3 py-2.5">
        <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.07em] text-ink-faint">
          Coupled to selection
        </h3>
        {selected ? (
          <>
            <p className="mb-2 break-all font-mono text-[11px] text-ink">{selected}</p>
            <ul className="space-y-1">
              {related.slice(0, 12).map((row) => (
                <li key={row.path}>
                  <button
                    type="button"
                    onClick={() => setSelected(row.path)}
                    className="flex w-full items-baseline justify-between gap-2 text-left font-mono text-[11px] text-ink-mid hover:text-ink"
                  >
                    <span className="truncate">{basename(row.path)}</span>
                    <span className="text-ink-faint">{plural(row.count, 'turn')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-[12px] text-ink-faint">Click a pair to pin a file.</p>
        )}
      </aside>
    </div>
  );
}

function buildPairs(views: SessionView[]) {
  const counts = new Map<string, number>();
  for (const view of views) {
    for (const turn of view.turns) {
      const paths = turn.files.filter((file) => file.edits > 0).map((file) => file.path);
      for (let i = 0; i < paths.length; i += 1) {
        for (let j = i + 1; j < paths.length; j += 1) {
          const a = paths[i]!;
          const b = paths[j]!;
          const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
  }
  return [...counts.entries()]
    .map(([key, count]) => {
      const [a, b] = key.split('\0') as [string, string];
      return { a, b, count };
    })
    .filter((pair) => pair.count >= 2)
    .sort((a, b) => b.count - a.count || a.a.localeCompare(b.a));
}

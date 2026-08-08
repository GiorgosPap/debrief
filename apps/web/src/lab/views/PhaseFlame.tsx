import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { phaseOfKind } from '../data.js';
import type { Phase } from '../data.js';
import { cx } from '../../components/ui.js';

const FILL: Record<Phase, string> = {
  explore: 'bg-line-strong',
  edit: 'bg-[var(--color-mark)]',
  test: 'bg-[color-mix(in_srgb,var(--color-ink-mid)_55%,var(--color-line))]',
};

export function PhaseFlame({ view }: { view: SessionView }) {
  const columns = useMemo(() => {
    return view.turns.map((turn) => {
      const totals: Record<Phase, number> = { explore: 0, edit: 0, test: 0 };
      for (const activity of turn.activities) {
        const start = Date.parse(activity.startedAt);
        const end = Date.parse(activity.endedAt);
        const ms = Math.max(Number.isFinite(end - start) ? end - start : 0, 500);
        totals[phaseOfKind(activity.kind)] += ms;
      }
      const sum = totals.explore + totals.edit + totals.test || 1;
      return { turn, totals, sum, failed: turn.status === 'failed' };
    });
  }, [view]);

  if (!columns.length) {
    return <p className="text-sm text-ink-faint">No turns in this session.</p>;
  }

  return (
    <div>
      <div className="mb-3 flex gap-3 text-[11px] text-ink-faint">
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-2 w-3', FILL.explore)} /> explore
        </span>
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-2 w-3', FILL.edit)} /> edit
        </span>
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-2 w-3', FILL.test)} /> test
        </span>
      </div>
      <div className="flex h-56 items-stretch gap-1 border border-line bg-panel p-2">
        {columns.map(({ turn, totals, sum, failed }) => (
          <div
            key={turn.id}
            className={cx(
              'flex min-w-[10px] flex-1 flex-col-reverse gap-px',
              failed && 'ring-1 ring-rose-500/50',
            )}
            title={`Turn ${turn.index + 1}: ${turn.outcome}`}
          >
            {(['explore', 'edit', 'test'] as Phase[]).map((phase) => {
              const pct = (totals[phase] / sum) * 100;
              if (pct < 0.5) return null;
              return (
                <div
                  key={phase}
                  className={cx('w-full', FILL[phase])}
                  style={{ height: `${pct}%` }}
                  title={`${phase} · ${formatDuration(totals[phase])}`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-ink-faint">
        <span>turn 1</span>
        <span>turn {columns.length}</span>
      </div>
    </div>
  );
}

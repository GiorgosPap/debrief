import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration, plural } from '@debrief/core';
import { collectWrites, shortAgent } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

const BUCKETS = 24;

/**
 * Small multiples — Tufte / Cleveland: many tiny aligned charts beat one busy one.
 *
 * One sparkline per agent, shared time axis. Scan for who was bursty, who failed.
 */
export function SmallMultiples({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const writes = collectWrites(views);
    const tMin = Math.min(
      ...views.map((view) => Date.parse(view.meta.startedAt)),
      ...writes.map((hit) => hit.ms),
      Date.now(),
    );
    const tMax = Math.max(
      ...views.map((view) => Date.parse(view.meta.updatedAt)),
      ...writes.map((hit) => hit.ms),
      tMin + 60_000,
    );
    const span = Math.max(tMax - tMin, 1);

    const rows = views.map((view) => {
      const buckets = Array.from({ length: BUCKETS }, () => 0);
      const own = writes.filter((hit) => hit.sessionId === view.meta.id);
      for (const hit of own) {
        const i = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((hit.ms - tMin) / span) * BUCKETS)));
        buckets[i]! += 1;
      }
      return {
        view,
        buckets,
        max: Math.max(1, ...buckets),
        writes: own.length,
        failed: view.summary.status === 'failed' || view.summary.tests.failed > 0,
      };
    });

    return { rows, tMin, tMax, span };
  }, [views]);

  return (
    <div>
      <p className="mb-4 max-w-2xl text-[13px] text-ink-mid">
        Small multiples with a shared clock. Compare burst shapes across agents —
        a spike next to a failure mark is worth a click in Investigation.
      </p>
      <div className="mb-2 flex justify-between font-mono text-[10px] text-ink-faint">
        <span>{new Date(model.tMin).toLocaleString()}</span>
        <span>{formatDuration(model.span)}</span>
        <span>{new Date(model.tMax).toLocaleString()}</span>
      </div>
      <ul className="space-y-2">
        {model.rows.map((row) => (
          <li
            key={row.view.meta.id}
            className="grid grid-cols-[11rem_1fr_5rem] items-center gap-3 border border-line bg-panel px-2.5 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate font-mono text-[11px] text-ink-faint">{row.view.meta.project}</p>
              <p className="truncate text-[12px] text-ink">{shortAgent(row.view.meta)}</p>
            </div>
            <div className="flex h-8 items-end gap-px">
              {row.buckets.map((value, i) => (
                <div
                  key={i}
                  className={cx('min-w-0 flex-1', row.failed ? TONE.alert.fill : TONE.change.fill)}
                  style={{
                    height: `${Math.max((value / row.max) * 100, value ? 8 : 2)}%`,
                    opacity: value ? 0.85 : 0.2,
                  }}
                />
              ))}
            </div>
            <span className="text-right font-mono text-[11px] tabular-nums text-ink-faint">
              {plural(row.writes, 'w')}
              {row.failed ? <span className={cx('ml-1', TONE.alert.text)}>!</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

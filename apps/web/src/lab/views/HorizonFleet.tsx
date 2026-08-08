import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { collectWrites, shortAgent } from '../data.js';

const BUCKETS = 48;
const BANDS = 3;

/**
 * Horizon charts (Heer, Kong, Agrawala) — dense time series without a tall page.
 *
 * Each agent is a thin horizon: positive write density folded into layered bands.
 * Good for scanning dozens of concurrent sessions.
 */
export function HorizonFleet({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const writes = collectWrites(views);
    const tMin = Math.min(
      ...views.map((view) => Date.parse(view.meta.startedAt)),
      Date.now() - 3_600_000,
    );
    const tMax = Math.max(
      ...views.map((view) => Date.parse(view.meta.updatedAt)),
      tMin + 60_000,
    );
    const span = Math.max(tMax - tMin, 1);
    const globalMax = Math.max(
      1,
      ...views.map((view) => {
        const buckets = Array.from({ length: BUCKETS }, () => 0);
        for (const hit of writes) {
          if (hit.sessionId !== view.meta.id) continue;
          const i = Math.min(
            BUCKETS - 1,
            Math.max(0, Math.floor(((hit.ms - tMin) / span) * BUCKETS)),
          );
          buckets[i]! += 1;
        }
        return Math.max(...buckets, 0);
      }),
    );

    const rows = views.map((view) => {
      const buckets = Array.from({ length: BUCKETS }, () => 0);
      for (const hit of writes) {
        if (hit.sessionId !== view.meta.id) continue;
        const i = Math.min(
          BUCKETS - 1,
          Math.max(0, Math.floor(((hit.ms - tMin) / span) * BUCKETS)),
        );
        buckets[i]! += 1;
      }
      return { view, buckets };
    });

    return { rows, tMin, tMax, span, globalMax };
  }, [views]);

  return (
    <div>
      <p className="mb-4 max-w-2xl text-[13px] text-ink-mid">
        Horizon charts pack amplitude into colour bands so many agents fit on one
        screen. Darker / higher bands = denser writes in that slice of time.
      </p>
      <div className="mb-2 flex justify-between font-mono text-[10px] text-ink-faint">
        <span>{new Date(model.tMin).toLocaleString()}</span>
        <span>{formatDuration(model.span)}</span>
        <span>{new Date(model.tMax).toLocaleString()}</span>
      </div>
      <ul className="space-y-1">
        {model.rows.map((row) => (
          <li key={row.view.meta.id} className="grid grid-cols-[10rem_1fr] items-center gap-2">
            <div className="min-w-0">
              <p className="truncate font-mono text-[10px] text-ink-faint">{row.view.meta.project}</p>
              <p className="truncate text-[11px] text-ink-mid">{shortAgent(row.view.meta)}</p>
            </div>
            <div className="flex h-7">
              {row.buckets.map((value, i) => {
                const norm = value / model.globalMax;
                const band = Math.min(BANDS - 1, Math.floor(norm * BANDS));
                const opacity = value === 0 ? 0.08 : 0.35 + band * 0.22;
                return (
                  <div
                    key={i}
                    className="min-w-0 flex-1 bg-[var(--color-mark)]"
                    style={{ opacity }}
                    title={`${value} writes`}
                  />
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

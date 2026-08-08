import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { sessionColor, shortAgent } from '../data.js';
import { cx } from '../../components/ui.js';

export function FleetGantt({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const rows = [...views].sort(
      (a, b) => Date.parse(a.meta.startedAt) - Date.parse(b.meta.startedAt),
    );
    const starts = rows.map((view) => Date.parse(view.meta.startedAt));
    const ends = rows.map((view) => Date.parse(view.meta.updatedAt));
    const min = Math.min(...starts);
    const max = Math.max(...ends, min + 60_000);
    const span = Math.max(max - min, 1);
    return { rows, min, span };
  }, [views]);

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">
        {model.rows.length} agents · window {formatDuration(model.span)}
      </p>
      <div className="space-y-1.5">
        {model.rows.map((view, index) => {
          const start = Date.parse(view.meta.startedAt);
          const end = Date.parse(view.meta.updatedAt);
          const left = ((start - model.min) / model.span) * 100;
          const width = Math.max(((end - start) / model.span) * 100, 0.8);
          return (
            <div key={view.meta.id} className="grid grid-cols-[11rem_1fr] items-center gap-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-[11px] text-ink-mid">{view.meta.project}</p>
                <p className="truncate text-[11px] text-ink-faint">{shortAgent(view.meta)}</p>
              </div>
              <div className="relative h-7 rounded-sm bg-sunken">
                <div
                  className={cx(
                    'absolute top-1 bottom-1 rounded-sm',
                    view.meta.status === 'failed' && 'ring-1 ring-rose-500/60',
                    view.meta.status === 'running' && 'ring-1 ring-amber-500/50',
                  )}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    background: sessionColor(index),
                    opacity: 0.85,
                  }}
                  title={`${view.meta.title} · ${formatDuration(end - start)} · ${view.summary.filesChanged} files`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <Axis min={model.min} span={model.span} />
    </div>
  );
}

function Axis({ min, span }: { min: number; span: number }) {
  const ticks = 5;
  return (
    <div className="mt-3 grid grid-cols-[11rem_1fr] gap-3 text-[10px] tabular-nums text-ink-faint">
      <span />
      <div className="relative flex justify-between">
        {Array.from({ length: ticks }, (_, i) => {
          const t = min + (span * i) / (ticks - 1);
          return <span key={i}>{new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>;
        })}
      </div>
    </div>
  );
}

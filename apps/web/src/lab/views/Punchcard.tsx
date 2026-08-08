import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { collectWrites } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function Punchcard({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const writes = collectWrites(views);
    const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
    for (const hit of writes) {
      const d = new Date(hit.ms);
      grid[d.getDay()]![d.getHours()]! += 1;
    }
    // Also count session activity windows so empty-write sessions still show.
    for (const view of views) {
      const start = Date.parse(view.meta.startedAt);
      const end = Date.parse(view.meta.updatedAt);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      for (let t = start; t <= end; t += 30 * 60_000) {
        const d = new Date(t);
        grid[d.getDay()]![d.getHours()]! += 0.25;
      }
    }
    const max = Math.max(1, ...grid.flat());
    return { grid, max, writes: writes.length };
  }, [views]);

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">
        Density from {model.writes} writes (+ session presence) · darker = busier
      </p>
      <div className="overflow-x-auto">
        <div className="inline-grid grid-cols-[2.5rem_repeat(24,minmax(14px,1fr))] gap-1">
          <span />
          {Array.from({ length: 24 }, (_, hour) => (
            <span
              key={hour}
              className="text-center font-mono text-[9px] text-ink-faint"
            >
              {hour % 3 === 0 ? hour : ''}
            </span>
          ))}
          {DAYS.map((day, dayIndex) => (
            <div key={day} className="contents">
              <span className="pr-1 text-right font-mono text-[10px] text-ink-faint">{day}</span>
              {model.grid[dayIndex]!.map((value, hour) => (
                <div
                  key={hour}
                  title={`${day} ${hour}:00 · score ${value.toFixed(1)}`}
                  className={cx(
                    'aspect-square min-h-[14px] rounded-[2px]',
                    value > 0 ? TONE.change.fill : 'bg-hover',
                  )}
                  style={value > 0 ? { opacity: 0.15 + (value / model.max) * 0.85 } : undefined}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

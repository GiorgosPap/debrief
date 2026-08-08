import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { collectWrites } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

const BUCKETS = 48;

export function EditDensity({ view }: { view: SessionView }) {
  const model = useMemo(() => {
    const writes = collectWrites([view]);
    const start = Date.parse(view.meta.startedAt);
    const end = Date.parse(view.meta.updatedAt);
    const span = Math.max(end - start, 60_000);
    const buckets = Array.from({ length: BUCKETS }, () => 0);
    for (const hit of writes) {
      const i = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((hit.ms - start) / span) * BUCKETS)));
      buckets[i]! += 1;
    }
    const max = Math.max(1, ...buckets);
    return { buckets, max, writes: writes.length, span };
  }, [view]);

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">
        {model.writes} writes over {formatDuration(model.span)} · {BUCKETS} buckets
      </p>
      <div className="flex h-40 items-end gap-px border border-line bg-panel px-2 pb-2 pt-4">
        {model.buckets.map((value, i) => (
          <div
            key={i}
            className={cx('min-w-0 flex-1', value > 0 ? TONE.change.fill : 'bg-hover')}
            style={{ height: `${Math.max((value / model.max) * 100, value > 0 ? 4 : 2)}%` }}
            title={`bucket ${i + 1}: ${value}`}
          />
        ))}
      </div>
    </div>
  );
}

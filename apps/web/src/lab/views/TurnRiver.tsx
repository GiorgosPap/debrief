import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { TONE, turnTone } from '../../kinds.js';
import { cx } from '../../components/ui.js';

export function TurnRiver({ view }: { view: SessionView }) {
  const bands = useMemo(() => {
    return view.turns.map((turn) => {
      const changed = turn.files.filter((file) => file.edits > 0).length;
      return {
        turn,
        weight: Math.max(turn.durationMs, 2_000),
        tone: turnTone(turn.status, changed),
      };
    });
  }, [view]);

  if (!bands.length) {
    return <p className="text-sm text-ink-faint">No turns.</p>;
  }

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">
        Width = duration · colour = failed / waiting / changed
      </p>
      <div className="flex h-24 items-stretch gap-1">
        {bands.map(({ turn, weight, tone }) => (
          <button
            key={turn.id}
            type="button"
            title={`Turn ${turn.index + 1} · ${formatDuration(turn.durationMs)}\n${turn.outcome}`}
            className={cx(
              'relative min-w-[8px] overflow-hidden rounded-sm px-1.5 py-2 text-left transition-opacity hover:opacity-90',
              tone === 'neutral' ? 'bg-line-strong' : TONE[tone].fill,
            )}
            style={{ flexGrow: weight, flexBasis: 0 }}
          >
            <span className="block font-mono text-[10px] text-white/90">{turn.index + 1}</span>
            {weight > 60_000 ? (
              <span className="mt-1 line-clamp-2 text-[10px] leading-tight text-white/80">
                {turn.request || turn.outcome}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

import { useMemo } from 'react';
import type { Activity, Turn } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { TONE } from '../kinds.js';
import { FOCUS_RING, cx, timeOf } from './ui.js';

/** Idle longer than this is folded down, so one long pause cannot eat the strip. */
const GAP_CEILING_MS = 180_000;

type Phase = 'explore' | 'edit' | 'test';

interface PhaseBand {
  phase: Phase;
  weight: number;
}

interface Marker {
  at: number;
  kind: 'alert' | 'wait';
}

interface Band {
  turn: Turn;
  weight: number;
  phases: PhaseBand[];
  markers: Marker[];
}

const PHASE_FILL: Record<Phase, string> = {
  // Greys carry the phase; accents stay on the ticks above.
  explore: 'bg-line-strong',
  edit: 'bg-ink-faint',
  test: 'bg-[color-mix(in_srgb,var(--color-ink-mid)_55%,var(--color-line))]',
};

/**
 * The whole session at a glance, drawn to scale.
 *
 * Each turn is a column. Inside it, three stacked bands answer where the time
 * went — looking around, changing things, checking — without a paragraph.
 * Failure and waiting ticks sit on top; they are the only colour.
 */
export function SessionStrip({
  turns,
  activeId,
  onSelect,
}: {
  turns: Turn[];
  activeId?: string;
  onSelect: (turnId: string) => void;
}) {
  const bands = useMemo(() => turns.map(toBand), [turns]);
  if (!turns.length) return null;

  const first = turns[0]!;
  const last = turns[turns.length - 1]!;

  return (
    <section aria-label="Session timeline" className="select-none">
      <div className="mb-1.5 flex items-center gap-3 text-3xs text-ink-faint">
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-1.5 w-2.5', PHASE_FILL.explore)} /> explore
        </span>
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-1.5 w-2.5', PHASE_FILL.edit)} /> edit
        </span>
        <span className="inline-flex items-center gap-1">
          <span className={cx('h-1.5 w-2.5', PHASE_FILL.test)} /> test
        </span>
      </div>

      <div className="flex items-stretch gap-1">
        {bands.map((band) => (
          <button
            key={band.turn.id}
            type="button"
            onClick={() => onSelect(band.turn.id)}
            title={`${band.turn.request || 'Session start'} — ${band.turn.outcome}`}
            className={cx('group relative flex min-w-[10px] flex-col gap-1.5 rounded-sm pt-2.5', FOCUS_RING)}
            style={{ flexGrow: band.weight, flexBasis: 0 }}
          >
            <span className="relative flex h-3.5 flex-col-reverse gap-px overflow-hidden rounded-[3px]">
              {band.phases.map((phase) =>
                phase.weight > 0 ? (
                  <span
                    key={phase.phase}
                    className={cx('min-h-px w-full', PHASE_FILL[phase.phase])}
                    style={{ flexGrow: phase.weight, flexBasis: 0 }}
                    title={`${phase.phase} · ${formatDuration(phase.weight)}`}
                  />
                ) : null,
              )}
              {band.markers.map((marker, index) => (
                <span
                  key={`${marker.kind}-${index}`}
                  className={cx(
                    'absolute -top-2 h-1.5 w-1.5 -translate-x-1/2 rounded-full',
                    TONE[marker.kind === 'alert' ? 'alert' : 'wait'].fill,
                  )}
                  style={{ left: `${marker.at * 100}%` }}
                />
              ))}
            </span>
            <span
              className={cx(
                'h-px rounded-full transition-colors',
                band.turn.id === activeId ? 'bg-ink-mid' : 'bg-transparent group-hover:bg-line-strong',
              )}
            />
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-3xs tabular-nums text-ink-faint">
        <span>{timeOf(first.startedAt)}</span>
        <span>{formatDuration(Date.parse(last.endedAt) - Date.parse(first.startedAt))}</span>
        <span>{timeOf(last.endedAt)}</span>
      </div>
    </section>
  );
}

function toBand(turn: Turn): Band {
  const totals: Record<Phase, number> = { explore: 0, edit: 0, test: 0 };
  const markers: Marker[] = [];
  const turnStart = Date.parse(turn.startedAt);
  const turnEnd = Date.parse(turn.endedAt);
  const span = Math.max(turnEnd - turnStart, 1);

  for (const activity of turn.activities) {
    const start = Date.parse(activity.startedAt);
    const end = Date.parse(activity.endedAt);
    const duration = Math.max(Number.isFinite(end - start) ? end - start : 0, 1_000);
    totals[phaseOf(activity)] += Math.min(duration, GAP_CEILING_MS);

    if (activity.status === 'failed') {
      markers.push({
        at: Number.isFinite(start) ? clamp((start - turnStart) / span, 0.08, 0.92) : 0.5,
        kind: 'alert',
      });
    } else if (activity.status === 'running' || activity.kind === 'QUESTION') {
      markers.push({
        at: Number.isFinite(start) ? clamp((start - turnStart) / span, 0.08, 0.92) : 0.5,
        kind: 'wait',
      });
    }
  }

  const phases: PhaseBand[] = (['explore', 'edit', 'test'] as Phase[]).map((phase) => ({
    phase,
    weight: totals[phase],
  }));

  if (!phases.some((phase) => phase.weight > 0)) {
    phases[0]!.weight = Math.max(turn.durationMs, 1_000);
  }

  const weight = Math.max(
    phases.reduce((sum, phase) => sum + phase.weight, 0),
    Math.min(turn.durationMs, GAP_CEILING_MS),
    1_000,
  );

  return { turn, weight, phases, markers };
}

function phaseOf(activity: Activity): Phase {
  if (activity.kind === 'TEST') return 'test';
  if (activity.kind === 'EDIT' || activity.kind === 'COMMAND') return 'edit';
  return 'explore';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

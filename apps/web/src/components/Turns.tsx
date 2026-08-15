import { useMemo, useState } from 'react';
import type { SessionView, Turn } from '@debrief/core';
import { basename, formatDuration, plural } from '@debrief/core';
import { DENSITY, useFlow } from '../store.js';
import type { Density } from '../store.js';
import { TONE, turnTone } from '../kinds.js';
import { WorkGlyphs } from './Glyphs.js';
import { ActivityList } from './Timeline.js';
import { SessionStrip } from './SessionStrip.js';
import { Empty, FOCUS_RING, cx } from './ui.js';

/**
 * The session as chapters.
 *
 * Fifty rows of tool calls is a list you process; six chapters of "you asked
 * this, here is what came of it" is something you read. The turn is the only
 * boundary in a transcript where intent actually changes, so it is the one
 * worth drawing.
 */
export function Turns({ view }: { view: SessionView }) {
  const openTurns = useFlow((state) => state.openTurns);
  const toggleTurn = useFlow((state) => state.toggleTurn);
  const openTurn = useFlow((state) => state.openTurn);
  const setAllTurns = useFlow((state) => state.setAllTurns);
  const density = useFlow((state) => state.density);
  const problemsOnly = useFlow((state) => state.problemsOnly);
  const setProblemsOnly = useFlow((state) => state.setProblemsOnly);
  const setDensity = useFlow((state) => state.setDensity);
  const [focused, setFocused] = useState<string>();

  const problems = useMemo(
    () => view.turns.filter((turn) => turn.status !== 'ok' || turn.issues.length > 0).length,
    [view.turns],
  );
  const visible = problemsOnly
    ? view.turns.filter((turn) => turn.status !== 'ok' || turn.issues.length > 0)
    : view.turns;
  const allOpen = visible.length > 0 && visible.every((turn) => openTurns.has(turn.id));

  const focus = (id: string) => {
    setFocused(id);
    openTurn(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <section>
      <SessionStrip turns={view.turns} onSelect={focus} activeId={focused} />

      {/* One quiet control row. Density is the only axis that changes how much
          you read; everything else waits until you open a chapter. */}
      <div className="mt-5 mb-2 flex items-center gap-3 text-2xs">
        <div className="flex items-center gap-0.5">
          {(Object.keys(DENSITY) as Density[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setDensity(option)}
              className={cx(
                'rounded px-2 py-1 transition-colors',
                option === density ? 'text-ink' : 'text-ink-faint hover:text-ink-mid',
                FOCUS_RING,
              )}
            >
              {DENSITY[option].label}
            </button>
          ))}
        </div>

        {problems > 0 ? (
          <button
            type="button"
            onClick={() => setProblemsOnly(!problemsOnly)}
            className={cx(
              'rounded transition-colors',
              problemsOnly ? TONE.alert.text : 'text-ink-faint hover:text-ink-mid',
              FOCUS_RING,
            )}
          >
            Problems only
            <span className="ml-1 tabular-nums opacity-70">{problems}</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setAllTurns(!allOpen)}
          className={cx('ml-auto rounded text-ink-faint transition-colors hover:text-ink-mid', FOCUS_RING)}
        >
          {allOpen ? 'Collapse' : 'Expand all'}
        </button>
      </div>

      {visible.length === 0 ? (
        <Empty title="Nothing went wrong." hint="Turn off the filter to see the whole session." />
      ) : (
        <ol className="space-y-2">
          {visible.map((turn) => (
            <Chapter
              key={turn.id}
              turn={turn}
              open={openTurns.has(turn.id)}
              onToggle={() => {
                setFocused(turn.id);
                toggleTurn(turn.id);
              }}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function Chapter({ turn, open, onToggle }: { turn: Turn; open: boolean; onToggle: () => void }) {
  const density = useFlow((state) => state.density);
  const changed = turn.files.filter((file) => file.edits > 0);
  const tone = turnTone(turn.status, changed.length);
  const steps = turn.activities.length;
  const expandable = steps > 0 || Boolean(turn.reply);

  return (
    <li
      id={turn.id}
      className={cx(
        'scroll-mt-6 overflow-hidden border bg-panel',
        turn.status === 'failed' ? 'border-rose-500/30' : 'border-line',
      )}
    >
      <button
        type="button"
        onClick={expandable ? onToggle : undefined}
        className={cx(
          'flex w-full items-start gap-3 px-3.5 py-2.5 text-left',
          expandable ? 'cursor-pointer' : 'cursor-default',
          FOCUS_RING,
        )}
      >
        <span
          className={cx(
            'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center font-mono text-2xs font-semibold tabular-nums',
            tone === 'neutral' ? 'bg-hover text-ink-soft' : `${TONE[tone].soft} ${TONE[tone].text}`,
          )}
        >
          {turn.index + 1}
        </span>

        <span className="min-w-0 flex-1">
          {/* `block` and `line-clamp-2` both set `display`, so the clamp only
              works if the block class is left off. */}
          <span
            className={cx(
              'text-sm leading-snug text-ink',
              open ? 'block whitespace-pre-wrap' : 'line-clamp-2',
            )}
          >
            {turn.request || 'Before your first message'}
          </span>

          <span
            className={cx(
              'mt-1 block text-xs font-medium',
              tone === 'neutral' ? 'text-ink-mid' : TONE[tone].text,
            )}
          >
            {turn.outcome}
          </span>

          <WorkGlyphs turn={turn} className="mt-1.5" />
        </span>

        <span className="flex shrink-0 items-center gap-2 pt-0.5 text-2xs tabular-nums text-ink-faint">
          {density !== 'summary' && turn.durationMs > 2000 ? (
            <span>{formatDuration(turn.durationMs)}</span>
          ) : null}
          {expandable ? (
            <svg
              viewBox="0 0 16 16"
              className={cx('h-3 w-3 transition-transform', open && 'rotate-90')}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 3 5 5-5 5" />
            </svg>
          ) : null}
        </span>
      </button>

      {open && steps > 0 ? (
        <div className="border-t border-line">
          {changed.length ? <ChangedFiles paths={changed.map((file) => file.path)} /> : null}
          <ActivityList activities={turn.activities} />
        </div>
      ) : null}

      {open && turn.reply ? (
        <p className="border-t border-line px-4 py-2.5 text-xs leading-relaxed text-ink-mid">
          <span className="mr-2 text-3xs uppercase tracking-[0.08em] text-ink-faint">said</span>
          {turn.reply}
        </p>
      ) : null}
    </li>
  );
}

/** What the turn touched, before how it got there. */
function ChangedFiles({ paths }: { paths: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2.5">
      {paths.map((path) => (
        <span
          key={path}
          title={path}
          className="bg-[color-mix(in_srgb,var(--color-mark)_12%,transparent)] px-1.5 py-0.5 font-mono text-2xs text-[var(--color-mark)]"
        >
          {basename(path)}
        </span>
      ))}
    </div>
  );
}


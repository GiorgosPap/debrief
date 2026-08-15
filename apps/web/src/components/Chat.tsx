import { useEffect, useRef, useState } from 'react';
import type { Activity, SessionView, Turn } from '@debrief/core';
import { basename, formatDuration, plural } from '@debrief/core';
import { TONE, kindStyle, turnTone } from '../kinds.js';
import { WorkGlyphs } from './Glyphs.js';
import { FOCUS_RING, cx, timeOf } from './ui.js';

/**
 * The session as a live thread.
 *
 * You on the right, Claude on the left — the same shape as a messenger, so the
 * eye already knows who spoke. Work Claude did between messages sits inside its
 * bubble as a short trace, not as a second page.
 */
export function Chat({ view }: { view: SessionView }) {
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const turnCount = view.turns.length;
  const lastStatus = view.turns[turnCount - 1]?.status;
  const lastEnded = view.turns[turnCount - 1]?.endedAt;

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turnCount, lastStatus, lastEnded, view.summary.status]);

  if (!view.turns.length) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-16 text-sm text-ink-faint">
        No messages in this session yet.
      </div>
    );
  }

  return (
    <div
      ref={scroller}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      style={{
        backgroundImage:
          'radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--color-line) 70%, transparent) 1px, transparent 0)',
        backgroundSize: '18px 18px',
      }}
    >
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-5 py-6">
        {view.turns.map((turn) => (
          <ThreadTurn key={turn.id} turn={turn} />
        ))}
        {view.summary.status === 'running' ? <TypingBubble /> : null}
        <div ref={bottom} />
      </div>
    </div>
  );
}

function ThreadTurn({ turn }: { turn: Turn }) {
  return (
    <div className="flex flex-col gap-2">
      {turn.request ? <YouBubble turn={turn} /> : null}
      <ClaudeBubble turn={turn} />
    </div>
  );
}

function YouBubble({ turn }: { turn: Turn }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--color-accent)] px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-sm">
        <p className="whitespace-pre-wrap break-words">{turn.request}</p>
        <p className="mt-1 text-right text-3xs tabular-nums text-white/70">
          {timeOf(turn.startedAt)}
        </p>
      </div>
    </div>
  );
}

function ClaudeBubble({ turn }: { turn: Turn }) {
  const [open, setOpen] = useState(turn.status === 'failed' || turn.status === 'waiting');
  const changed = turn.files.filter((file) => file.edits > 0);
  const tone = turnTone(turn.status, changed.length);
  const hasWork = turn.activities.length > 0;
  const empty = !turn.reply && !hasWork && turn.status !== 'running';

  return (
    <div className="flex justify-start">
      <div
        className={cx(
          'max-w-[90%] min-w-[12rem] rounded-2xl rounded-bl-md border bg-panel px-3.5 py-2.5 shadow-sm',
          turn.status === 'failed' ? 'border-rose-500/35' : 'border-line',
        )}
      >
        {turn.reply ? (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-body">
            {turn.reply}
          </p>
        ) : empty ? (
          <p className="text-sm text-ink-faint">No response yet</p>
        ) : null}

        <WorkGlyphs turn={turn} className={turn.reply ? 'mt-2' : ''} />

        <p
          className={cx(
            'text-xs font-medium',
            turn.reply || turn.counts.edits || turn.counts.reads ? 'mt-1.5' : '',
            tone === 'neutral' ? 'text-ink-mid' : TONE[tone].text,
          )}
        >
          {turn.outcome}
        </p>

        {changed.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1">
            {changed.slice(0, 4).map((file) => (
              <span
                key={file.path}
                title={file.path}
                className="bg-[color-mix(in_srgb,var(--color-mark)_12%,transparent)] px-1.5 py-0.5 font-mono text-3xs text-[var(--color-mark)]"
              >
                {basename(file.path)}
              </span>
            ))}
            {changed.length > 4 ? (
              <span className="px-1 text-3xs text-ink-faint">+{changed.length - 4}</span>
            ) : null}
          </div>
        ) : null}

        {hasWork ? (
          <div className="mt-2 border-t border-line pt-2">
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              className={cx(
                'flex w-full items-center gap-2 rounded text-left text-2xs text-ink-faint transition-colors hover:text-ink-mid',
                FOCUS_RING,
              )}
            >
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
              {plural(turn.activities.length, 'step')}
              {turn.durationMs > 2000 ? (
                <span className="ml-auto tabular-nums">{formatDuration(turn.durationMs)}</span>
              ) : null}
            </button>

            {open ? (
              <ul className="mt-2 space-y-1.5">
                {turn.activities.map((activity) => (
                  <TraceLine key={activity.id} activity={activity} />
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <p className="mt-1.5 text-3xs tabular-nums text-ink-faint">
          {timeOf(turn.endedAt || turn.startedAt)}
        </p>
      </div>
    </div>
  );
}

function TraceLine({ activity }: { activity: Activity }) {
  const style = kindStyle(activity.kind);
  const failed = activity.status === 'failed';

  return (
    <li className="flex items-start gap-2 text-xs leading-snug">
      <span className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', failed ? TONE.alert.text : 'text-ink-faint')}>
        {style.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={failed ? TONE.alert.text : 'text-ink-body'}>{activity.title}</span>
        {activity.subtitle ? (
          <span className="ml-1.5 text-ink-faint">{activity.subtitle}</span>
        ) : null}
      </span>
    </li>
  );
}

function TypingBubble() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-line bg-panel px-4 py-3 shadow-sm">
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-ink-faint" />
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-ink-faint [animation-delay:0.2s]" />
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-ink-faint [animation-delay:0.4s]" />
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import type { Activity, AgentEvent } from '@debrief/core';
import { activityInterest, elide, elideEvents, formatDuration, plural } from '@debrief/core';
import { DENSITY, useFlow } from '../store.js';
import { TONE, kindStyle, toneOf } from '../kinds.js';
import { cx } from './ui.js';

/**
 * What the agent did inside one chapter — the level below the story.
 *
 * These rows carry no card of their own: they already sit inside a chapter, and
 * repeating the border and background around every one of them was most of
 * what made the old timeline read like an inbox.
 */
export function ActivityList({ activities }: { activities: Activity[] }) {
  const density = useFlow((state) => state.density);
  const openActivities = useFlow((state) => state.openActivities);
  const toggleActivity = useFlow((state) => state.toggleActivity);
  const rule = DENSITY[density];
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(
    () => (rule.hideNarration ? activities.filter((activity) => activity.kind !== 'PLAN') : activities),
    [activities, rule.hideNarration],
  );

  const { shown, hidden } = useMemo(
    () => (showAll ? { shown: rows, hidden: 0 } : elide(rows, activityInterest, rule.activityLimit)),
    [rows, rule.activityLimit, showAll],
  );

  if (!rows.length) return null;

  return (
    <>
      <ul className="divide-y divide-line">
        {shown.map((activity) => (
          <ActivityRow
            key={activity.id}
            activity={activity}
            open={openActivities.has(activity.id)}
            onToggle={() => toggleActivity(activity.id)}
          />
        ))}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="w-full border-t border-line px-4 py-1.5 text-left text-[11px] text-ink-faint transition-colors hover:text-ink-mid"
        >
          {plural(hidden, 'routine step')} hidden
        </button>
      ) : null}
    </>
  );
}

function ActivityRow({
  activity,
  open,
  onToggle,
}: {
  activity: Activity;
  open: boolean;
  onToggle: () => void;
}) {
  const density = useFlow((state) => state.density);
  const rule = DENSITY[density];
  const style = kindStyle(activity.kind);
  const tone = toneOf(activity.kind, activity.status);
  const expandable = activity.events.length > 0;

  return (
    <li className={cx(activity.status === 'failed' && TONE.alert.soft)}>
      <button
        type="button"
        onClick={expandable ? onToggle : undefined}
        className={cx(
          'flex w-full items-start gap-2.5 px-4 py-2 text-left',
          expandable ? 'cursor-pointer hover:bg-hover' : 'cursor-default',
        )}
      >
        <span
          className={cx(
            'mt-[2px] h-3.5 w-3.5 shrink-0',
            tone === 'neutral' ? 'text-ink-faint' : TONE[tone].text,
            activity.status === 'running' && 'live-dot',
          )}
        >
          {style.icon}
        </span>

        <span className="min-w-0 flex-1 truncate text-[12.5px]">
          <span className={tone === 'neutral' ? 'text-ink-body' : TONE[tone].text}>
            {activity.title}
          </span>
          {activity.subtitle ? (
            <span className="ml-2 text-[12px] text-ink-faint">{activity.subtitle}</span>
          ) : null}
        </span>

        <span className="flex shrink-0 items-center gap-2 pt-px text-[11px] tabular-nums text-ink-faint">
          {activity.durationMs > 5000 ? <span>{formatDuration(activity.durationMs)}</span> : null}
          {expandable ? (
            <svg
              viewBox="0 0 16 16"
              className={cx('h-3 w-3 transition-transform', open && 'rotate-90')}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m6 3 5 5-5 5" />
            </svg>
          ) : null}
        </span>
      </button>

      {open && expandable ? (
        <EventList events={activity.events} limit={rule.eventLimit} hideNarration={rule.hideNarration} />
      ) : null}
    </li>
  );
}

/**
 * Folds a long run of events down to its most interesting few. Nothing that
 * failed is ever folded, so shortening the list can never hide the reason you
 * opened it.
 */
function EventList({
  events,
  limit,
  hideNarration,
}: {
  events: AgentEvent[];
  limit: number;
  hideNarration: boolean;
}) {
  const [showAll, setShowAll] = useState(false);

  const source = hideNarration
    ? events.filter((event) => event.type !== 'THINKING' && event.type !== 'MESSAGE')
    : events;
  const { shown, hidden } = showAll
    ? { shown: source, hidden: 0 }
    : elideEvents(source, Math.max(limit, 1));

  if (!source.length) return null;

  return (
    <div className="border-t border-line bg-sunken/60 px-4 py-2.5 pl-[38px]">
      <ul className="space-y-1.5">
        {shown.map((event) => (
          <EventLine key={event.id} event={event} />
        ))}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-1.5 text-[11px] text-ink-faint transition-colors hover:text-ink-mid"
        >
          {hidden} more
        </button>
      ) : null}
    </div>
  );
}

/** One raw event — the bottom of the disclosure stack. */
function EventLine({ event }: { event: AgentEvent }) {
  const narration = event.type === 'THINKING' || event.type === 'MESSAGE';
  const output = event.meta?.output;

  if (narration) {
    const text = event.meta?.text ?? event.detail ?? event.title;
    return (
      <li className="border-l-2 border-line pl-3 text-[12.5px] leading-relaxed text-ink-mid">
        <span className="mr-2 text-[10px] uppercase tracking-wider text-ink-faint">
          {event.type === 'THINKING' ? 'thought' : 'said'}
        </span>
        <span className="whitespace-pre-wrap">{clamp(text, 700)}</span>
      </li>
    );
  }

  return (
    <li className="text-[12.5px] leading-relaxed">
      <div className="flex items-start gap-2">
        <StatusMark status={event.status} />
        <div className="min-w-0 flex-1">
          <span
            className={cx(
              'block break-all text-ink-body',
              event.meta?.command && 'font-mono text-[11.5px]',
            )}
          >
            {event.title}
          </span>
          {event.detail && event.detail !== event.title ? (
            <span className="block truncate font-mono text-[11px] text-ink-faint">
              {event.detail}
            </span>
          ) : null}
          {event.meta?.tests?.total ? (
            <span className="mt-0.5 inline-flex gap-2 text-[11px]">
              <span className="text-ink-soft">{event.meta.tests.passed} passed</span>
              {event.meta.tests.failed ? (
                <span className={TONE.alert.text}>{event.meta.tests.failed} failed</span>
              ) : null}
              {event.meta.tests.skipped ? (
                <span className="text-ink-soft">{event.meta.tests.skipped} skipped</span>
              ) : null}
            </span>
          ) : null}
          {event.meta?.added !== undefined ? (
            <span className="mt-0.5 inline-flex gap-2 font-mono text-[11px]">
              <span className={TONE.change.text}>+{event.meta.added}</span>
              <span className="text-ink-faint">−{event.meta.removed ?? 0}</span>
            </span>
          ) : null}
          {event.meta?.errorText ? (
            <span className={cx('mt-0.5 block text-[11.5px]', TONE.alert.text)}>
              {clamp(event.meta.errorText, 240)}
            </span>
          ) : null}
          {output ? (
            <details className="group mt-1">
              <summary className="cursor-pointer list-none text-[11px] text-ink-faint transition-colors hover:text-ink-mid">
                output
              </summary>
              <pre className="mt-1 max-h-64 overflow-auto border border-line bg-sunken p-2.5 font-mono text-[11px] leading-relaxed text-ink-mid">
                {clamp(output, 4000)}
              </pre>
            </details>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function StatusMark({ status }: { status?: AgentEvent['status'] }) {
  if (status === 'error') {
    return <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', TONE.alert.fill)} />;
  }
  if (status === 'pending') {
    return (
      <span className={cx('live-dot mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', TONE.wait.fill)} />
    );
  }
  return <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" />;
}

function clamp(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

import type { Activity, AgentEvent, EventType } from './types.js';

/**
 * How much each kind of event is worth showing, before anything about the
 * particular event is taken into account.
 *
 * This is the a-priori-importance term of a degree-of-interest function: an
 * expanded activity shows the most interesting few of its events and folds the
 * rest away, which keeps a burst of twenty reads to three lines without ever
 * hiding the one command that failed.
 */
const BASE: Record<EventType, number> = {
  PROMPT: 95,
  QUESTION: 90,
  ERROR: 90,
  WRITE: 70,
  TEST: 60,
  AGENT: 50,
  COMMAND: 40,
  MESSAGE: 30,
  RESULT: 30,
  WEB: 25,
  SEARCH: 20,
  THINKING: 15,
  READ: 10,
};

/** At or above this, an event is never folded away. */
export const ALWAYS_SHOW = 80;

export function eventInterest(event: AgentEvent): number {
  let score = BASE[event.type] ?? 30;

  // Something went wrong is the single most useful thing a line can say.
  if (event.status === 'error') score = Math.max(score, event.meta?.rejected ? 85 : 100);
  if (event.meta?.interrupted) score = Math.max(score, 85);
  if (event.status === 'pending') score = Math.max(score, 85);

  const tests = event.meta?.tests;
  if (tests?.failed) score = Math.max(score, 95);

  // A big diff deserves attention ahead of a one-line tweak, but the bonus is
  // capped so churn can never outrank a failure.
  const churn = (event.meta?.added ?? 0) + (event.meta?.removed ?? 0);
  if (churn) score += Math.min(Math.log2(churn + 1) * 2, 10);

  return score;
}

export function activityInterest(activity: Activity): number {
  if (activity.status === 'failed') return 100;
  if (activity.status === 'running') return 90;
  if (activity.kind === 'QUESTION') return 90;
  // Above the fold-away threshold on purpose: the steps that changed the
  // repository are the ones a summary exists to show.
  if (activity.kind === 'EDIT') return 85;
  if (activity.kind === 'TEST') return activity.tests?.failed ? 95 : 60;
  return activity.events.reduce((best, event) => Math.max(best, eventInterest(event)), 0);
}

export interface Elision<T> {
  shown: T[];
  hidden: number;
}

/**
 * Keeps the `limit` most interesting items plus everything that must never be
 * hidden, in their original order. Order is preserved because these are events
 * in time: re-sorting them by score would destroy the story they tell.
 */
export function elide<T>(items: T[], score: (item: T) => number, limit: number): Elision<T> {
  if (items.length <= limit) return { shown: items, hidden: 0 };

  const ranked = items
    .map((item, index) => ({ index, value: score(item) }))
    .sort((a, b) => b.value - a.value || a.index - b.index);

  const keep = new Set<number>();
  for (const entry of ranked) {
    if (keep.size < limit || entry.value >= ALWAYS_SHOW) keep.add(entry.index);
  }

  return {
    shown: items.filter((_, index) => keep.has(index)),
    hidden: items.length - keep.size,
  };
}

/** The common case: fold an activity's event list down for display. */
export function elideEvents(events: AgentEvent[], limit = 3): Elision<AgentEvent> {
  return elide(events, eventInterest, limit);
}

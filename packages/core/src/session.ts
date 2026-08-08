import type { Activity, InboxBucket, RiskLevel, SessionMeta, SessionStatus, SessionView } from './types.js';
import type { AggregateOptions } from './aggregate.js';
import type { ParsedSession } from './parse.js';
import { aggregate } from './aggregate.js';
import { buildHeatmap } from './files.js';
import { buildIssues, buildSummary } from './summary.js';
import { buildTurns } from './turns.js';
import { basename, firstSentence, truncate } from './text.js';

export interface BuildSessionInput {
  parsed: ParsedSession;
  filePath: string;
  sizeBytes: number;
  updatedAt: string;
  /** Set when the session file changed within the liveness window. */
  isLive?: boolean;
  aggregate?: AggregateOptions;
}

/** Assembles the single object the UI renders a session from. */
export function buildSessionView(input: BuildSessionInput): SessionView {
  const { parsed, filePath, sizeBytes, updatedAt, isLive } = input;
  const events = parsed.events;
  const activities = aggregate(events, input.aggregate);
  const files = buildHeatmap(events);
  const issues = buildIssues(events);

  const goal = parsed.goal ?? parsed.title ?? 'Untitled session';
  const summary = buildSummary({
    goal,
    events,
    activities,
    files,
    issues,
    hasPendingWork: parsed.hasPendingWork,
    isLive,
  });

  // Turns are built before the sign-off marker is appended: a chapter already
  // carries the agent's closing words in `reply`, so a second "Complete" row
  // inside it would say the same thing twice.
  const turns = buildTurns(activities);
  const withEnding = summary.status === 'completed' ? withCompletion(activities) : activities;

  const openIssues = issues.filter((issue) => !issue.resolved).length;
  const meta: SessionMeta = {
    id: parsed.sessionId || basename(filePath).replace(/\.jsonl$/, ''),
    filePath,
    project: parsed.cwd ? basename(parsed.cwd) : 'unknown',
    projectPath: parsed.cwd,
    title: parsed.title ?? truncate(goal, 80),
    goal,
    gitBranch: parsed.gitBranch,
    startedAt: parsed.startedAt ?? updatedAt,
    updatedAt,
    sizeBytes,
    eventCount: events.length,
    activityCount: withEnding.length,
    turnCount: turns.length,
    status: summary.status,
    filesChanged: summary.filesChanged,
    openIssues,
    risk: summary.risk,
    inbox: inboxOf(summary.status, summary.filesChanged, openIssues, summary.risk),
  };

  return { meta, summary, turns, activities: withEnding, files, issues };
}

/**
 * Primary is the tab you open first: anything broken, still running, or
 * waiting on you. Important is finished work that actually touched the
 * repository. Everything else — idle probes, unanswered prompts, read-only
 * chats — lands in Other so it stops competing for attention.
 */
export function inboxOf(
  status: SessionStatus,
  filesChanged: number,
  openIssues: number,
  risk: RiskLevel,
): InboxBucket {
  if (status === 'failed' || status === 'running' || openIssues > 0) return 'primary';
  if (filesChanged > 0 || risk !== 'low') return 'important';
  return 'other';
}

/**
 * Closes the timeline with an explicit "Complete" marker so the eye has
 * somewhere to stop, using Claude's parting message as the sign-off.
 *
 * A session usually ends with Claude explaining what it did. That trailing
 * message becomes the marker itself rather than being followed by a second row
 * repeating the same sentence.
 */
function withCompletion(activities: Activity[]): Activity[] {
  const last = activities[activities.length - 1];
  if (!last) return activities;

  const closing = [...last.events].reverse().find((event) => event.type === 'MESSAGE');
  // A session that ends on an unanswered prompt has no sign-off to show.
  if (!closing) return activities;
  const subtitle = firstSentence(closing.meta?.text ?? closing.title, 160);

  const complete: Activity = {
    id: `complete-${last.id}`,
    kind: 'COMPLETE',
    title: 'Complete',
    subtitle,
    startedAt: last.endedAt,
    endedAt: last.endedAt,
    durationMs: 0,
    status: 'ok',
    events: [],
    files: [],
    errorCount: 0,
  };

  if (last.kind === 'PLAN') {
    return [...activities.slice(0, -1), { ...complete, events: last.events, startedAt: last.startedAt }];
  }
  return [...activities, complete];
}

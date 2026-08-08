import type { Activity, AgentEvent, FileStat, Issue, TestOutcome, Turn, TurnCounts, TurnStatus } from './types.js';
import { buildHeatmap } from './files.js';
import { buildIssues } from './summary.js';
import { emptyOutcome } from './tests.js';
import { firstSentence, plural, truncate } from './text.js';

/**
 * Groups activities into the turns of the conversation.
 *
 * A session is not a flat list of things that happened; it is a handful of
 * exchanges — you asked for something, the agent went away and did work, and
 * something came of it. Fifty-odd activity rows are unreadable, six chapters
 * are not, and the user's own prompt is the natural place to cut because it is
 * the only point where intent changes.
 */
export function buildTurns(activities: Activity[]): Turn[] {
  const groups: { prompt?: Activity; body: Activity[] }[] = [];
  let current: { prompt?: Activity; body: Activity[] } | undefined;

  for (const activity of activities) {
    if (activity.kind === 'PROMPT') {
      current = { prompt: activity, body: [] };
      groups.push(current);
      continue;
    }
    if (!current) {
      // Work that precedes any prompt: a resumed session, or a hook that ran
      // before the first message. It still belongs to a chapter.
      current = { body: [] };
      groups.push(current);
    }
    current.body.push(activity);
  }

  return groups.map((group, index) => describe(group, index, index === groups.length - 1));
}

function describe(group: { prompt?: Activity; body: Activity[] }, index: number, isLast: boolean): Turn {
  const { prompt, body } = group;
  const spine = prompt ? [prompt, ...body] : body;
  const events = spine.flatMap((activity) => activity.events);

  const startedAt = spine[0]?.startedAt ?? '';
  const endedAt = spine[spine.length - 1]?.endedAt ?? startedAt;
  const durationMs = Math.max(Date.parse(endedAt) - Date.parse(startedAt), 0);

  const files = buildHeatmap(events);
  const issues = buildIssues(events);
  const counts = tally(events);
  const tests = latestTests(body);
  const { added, removed } = churn(events);

  const status = statusOf(body, issues, events, isLast);
  const promptEvent = prompt?.events.find((event) => event.type === 'PROMPT');
  const reply = closingReply(events);
  const steps = withoutTrailingReply(body);

  return {
    id: prompt ? `turn-${prompt.id}` : `turn-${index}-start`,
    index,
    request: promptEvent?.meta?.text ?? prompt?.subtitle ?? '',
    outcome: outcomeOf({ status, issues, counts, files, tests, added, removed, reply, empty: body.length === 0 }),

    reply,
    startedAt,
    endedAt,
    durationMs,
    status,
    activities: steps,
    files,
    issues,
    tests: tests.total > 0 ? tests : undefined,
    counts,
    added,
    removed,
  };
}

function tally(events: AgentEvent[]): TurnCounts {
  const counts: TurnCounts = { edits: 0, reads: 0, searches: 0, commands: 0, tests: 0 };
  for (const event of events) {
    switch (event.type) {
      case 'WRITE':
        counts.edits += 1;
        break;
      case 'READ':
        counts.reads += 1;
        break;
      case 'SEARCH':
      case 'WEB':
        counts.searches += 1;
        break;
      case 'COMMAND':
        counts.commands += 1;
        break;
      case 'TEST':
        counts.tests += 1;
        break;
      default:
        break;
    }
  }
  return counts;
}

function churn(events: AgentEvent[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const event of events) {
    if (event.type !== 'WRITE') continue;
    added += event.meta?.added ?? 0;
    removed += event.meta?.removed ?? 0;
  }
  return { added, removed };
}

/** The last suite that ran, so a re-run replaces its predecessor's numbers. */
function latestTests(activities: Activity[]): TestOutcome {
  const last = [...activities].reverse().find((activity) => activity.tests);
  return last?.tests ?? emptyOutcome();
}

function statusOf(
  body: Activity[],
  issues: Issue[],
  events: AgentEvent[],
  isLast: boolean,
): TurnStatus {
  if (body.some((activity) => activity.status === 'running')) return 'running';
  if (isLast && isStillAsking(events)) return 'waiting';
  return issues.some((issue) => !issue.resolved) ? 'failed' : 'ok';
}

/**
 * A question only means "waiting" if the session stopped there.
 *
 * Answers are not always recorded in the transcript, so an unanswered-looking
 * question mid-session is a gap in the log, not a blocked agent — the work that
 * came after it is proof enough that somebody replied.
 */
function isStillAsking(events: AgentEvent[]): boolean {
  let lastQuestion = -1;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index]!.type === 'QUESTION') {
      lastQuestion = index;
      break;
    }
  }
  if (lastQuestion === -1) return false;
  if (events[lastQuestion]!.meta?.answers?.length) return false;
  return !events.slice(lastQuestion + 1).some((event) => event.type !== 'MESSAGE');
}

/**
 * A chapter ends with the agent's reply, shown once as the chapter's own
 * sign-off. If the last thing it did was speak — no thinking, no tools — then
 * listing that as a step too would print the same sentence twice.
 */
function withoutTrailingReply(body: Activity[]): Activity[] {
  const last = body[body.length - 1];
  if (!last || last.kind !== 'PLAN') return body;
  return last.events.every((event) => event.type === 'MESSAGE') ? body.slice(0, -1) : body;
}

/** The agent's parting words, which say more than any generated sentence. */
function closingReply(events: AgentEvent[]): string | undefined {
  const last = [...events].reverse().find((event) => event.type === 'MESSAGE');
  if (!last) return undefined;
  const text = firstSentence(last.meta?.text ?? last.title, 200);
  return text || undefined;
}

/**
 * One line answering "what came of it", ordered by what a reviewer needs to
 * know first: anything still broken, then anything that changed, and only then
 * the work that left no trace.
 */
function outcomeOf(input: {
  status: TurnStatus;
  issues: Issue[];
  counts: TurnCounts;
  files: FileStat[];
  tests: TestOutcome;
  added: number;
  removed: number;
  reply?: string;
  /** The agent did nothing at all: usually a prompt the session ended on. */
  empty: boolean;
}): string {
  const { status, issues, counts, files, tests, added, removed, reply, empty } = input;

  if (status === 'running') return 'Still working';
  if (empty) return 'No response yet';
  if (status === 'waiting') return 'Waiting on your answer';

  const open = issues.filter((issue) => !issue.resolved);
  if (open.length) {
    if (tests.failed > 0) {
      return `${plural(tests.failed, 'test')} still failing`;
    }
    return open.length === 1
      ? truncate(open[0]!.title, 90)
      : `${open.length} problems left open: ${truncate(open[0]!.title, 60)}`;
  }

  const changed = files.filter((file) => file.edits > 0).length;
  if (changed > 0) {
    const diff = added || removed ? ` (+${added}/−${removed})` : '';
    const verified = tests.total > 0 ? `, ${plural(tests.passed, 'test')} passing` : '';
    return `Changed ${plural(changed, 'file')}${diff}${verified}`;
  }

  if (tests.total > 0) return `Ran tests: ${plural(tests.passed, 'test')} passing`;

  const looked = files.length;
  if (counts.reads || counts.searches) {
    return looked
      ? `Read ${plural(looked, 'file')}, changed nothing`
      : 'Looked around, changed nothing';
  }

  if (counts.commands) return `Ran ${plural(counts.commands, 'command')}, changed nothing`;
  if (reply) return 'Answered';
  return 'Nothing happened';
}

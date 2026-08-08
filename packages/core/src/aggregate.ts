import type { Activity, ActivityKind, ActivityStatus, AgentEvent, EventType } from './types.js';
import { emptyOutcome, mergeOutcomes } from './tests.js';
import { basename, dirname, firstSentence, plural, shortCommand, truncate } from './text.js';

export interface AggregateOptions {
  /**
   * Events of the same phase closer together than this collapse into one
   * activity. Two minutes rather than the obvious thirty seconds: a model
   * streaming a long reasoning block routinely leaves a minute between two
   * halves of what is plainly one burst of reading, and splitting those apart
   * puts identical rows next to each other.
   */
  windowMs?: number;
  /** Hard cap so a thousand reads never become one unreadable block. */
  maxEvents?: number;
  /** Subagent chatter is hidden by default; the main thread is the story. */
  includeSidechain?: boolean;
}

const DEFAULTS = { windowMs: 120_000, maxEvents: 60, includeSidechain: false };

const KIND_BY_TYPE: Record<EventType, ActivityKind> = {
  PROMPT: 'PROMPT',
  MESSAGE: 'PLAN',
  THINKING: 'PLAN',
  RESULT: 'PLAN',
  READ: 'READ',
  WRITE: 'EDIT',
  SEARCH: 'SEARCH',
  WEB: 'SEARCH',
  COMMAND: 'COMMAND',
  TEST: 'TEST',
  AGENT: 'AGENT',
  QUESTION: 'QUESTION',
  ERROR: 'ERROR',
};

/** Turns that always deserve their own row rather than being merged. */
const STANDALONE: ReadonlySet<ActivityKind> = new Set<ActivityKind>(['PROMPT']);

/**
 * Grouping happens by phase, not by exact kind.
 *
 * Left to itself an agent investigates by ping-ponging between `Read`, `Grep`
 * and `ls`, so keeping those kinds apart produces dozens of one-line rows that
 * all mean "it was looking around". Reading and searching are one phase; making
 * changes, running things and testing stay distinct because the difference
 * matters to the reader.
 */
const PHASE: Record<ActivityKind, string> = {
  PROMPT: 'prompt',
  PLAN: 'plan',
  READ: 'explore',
  SEARCH: 'explore',
  EDIT: 'edit',
  TEST: 'test',
  COMMAND: 'command',
  AGENT: 'agent',
  QUESTION: 'question',
  ERROR: 'error',
  COMPLETE: 'complete',
};

export function kindOf(type: EventType): ActivityKind {
  return KIND_BY_TYPE[type] ?? 'COMMAND';
}

function phaseOf(kind: ActivityKind): string {
  return PHASE[kind] ?? kind;
}

/**
 * Collapses the raw event stream into the handful of activities a human
 * actually wants to read.
 *
 * The hard part is that Claude narrates: almost every tool call is preceded by
 * a thinking block, so a naive "group consecutive events of the same kind" pass
 * finds no runs at all — twenty reads arrive as read/think/read/think. Thinking
 * is therefore held aside and attached to the action it introduces, which is
 * both what the reader expects and what makes the runs visible.
 */
export function aggregate(events: AgentEvent[], options: AggregateOptions = {}): Activity[] {
  const { windowMs, maxEvents, includeSidechain } = { ...DEFAULTS, ...options };
  const source = includeSidechain ? events : events.filter((event) => !event.isSidechain);

  const groups: AgentEvent[][] = [];
  let current: AgentEvent[] = [];
  let currentPhase: string | undefined;
  let narration: AgentEvent[] = [];
  let lastAt = 0;

  const flush = () => {
    if (current.length) groups.push(current);
    current = [];
    currentPhase = undefined;
  };

  for (const event of source) {
    const kind = kindOf(event.type);
    const at = Date.parse(event.timestamp);
    const gap = Number.isFinite(at) && lastAt ? at - lastAt : 0;
    if (Number.isFinite(at)) lastAt = at;

    if (kind === 'PLAN') {
      narration.push(event);
      continue;
    }

    // Reasoning that trails a turn belongs to that turn, not to the next one.
    if (kind === 'PROMPT' && narration.length) {
      flush();
      groups.push(narration);
      narration = [];
    }

    const phase = phaseOf(kind);
    const breaks =
      currentPhase === undefined ||
      phase !== currentPhase ||
      STANDALONE.has(kind) ||
      gap > windowMs ||
      current.length >= maxEvents;

    if (breaks) flush();
    current.push(...narration, event);
    narration = [];
    currentPhase = phase;
  }

  flush();
  if (narration.length) groups.push(narration);

  return groups.map((group, index) => describe(group, index));
}

function describe(events: AgentEvent[], index: number): Activity {
  // Narration sits at the front of a group, so the kind comes from the action.
  const lead = events.find((event) => kindOf(event.type) !== 'PLAN') ?? events[0]!;
  const kind = dominantKind(events, kindOf(lead.type));
  const startedAt = events[0]!.timestamp;
  const endedAt = events[events.length - 1]!.timestamp;
  const durationMs = Math.max(Date.parse(endedAt) - Date.parse(startedAt), 0);

  // Only real file paths count: a shell event's target is a command line.
  const files = distinct(events.map((event) => event.meta?.filePath));

  let tests = emptyOutcome();
  let hasTests = false;
  for (const event of events) {
    if (event.meta?.tests) {
      tests = mergeOutcomes(tests, event.meta.tests);
      hasTests = true;
    }
  }

  const errorCount = events.filter(isFailure).length;
  const status: ActivityStatus = events.some((event) => event.status === 'pending')
    ? 'running'
    : errorCount > 0 || tests.failed > 0
      ? 'failed'
      : 'ok';

  // Labels describe what was done, so they count actions and ignore narration.
  const phase = phaseOf(kind);
  const actions =
    kind === 'PLAN' ? events : events.filter((event) => phaseOf(kindOf(event.type)) === phase);
  const { title, subtitle } = label(kind, actions, files, hasTests ? tests : undefined);

  return {
    id: `${index}-${events[0]!.id}`,
    kind,
    title,
    subtitle,
    startedAt,
    endedAt,
    durationMs,
    status,
    events,
    files,
    tests: hasTests ? tests : undefined,
    errorCount,
  };
}

/**
 * Within a phase, the headline goes to whatever the agent actually did most:
 * a burst of eight reads and one grep is "Reading codebase", not "Searching".
 */
function dominantKind(events: AgentEvent[], fallback: ActivityKind): ActivityKind {
  const tally = new Map<ActivityKind, number>();
  for (const event of events) {
    const kind = kindOf(event.type);
    if (kind === 'PLAN') continue;
    tally.set(kind, (tally.get(kind) ?? 0) + 1);
  }
  let best = fallback;
  let bestCount = 0;
  for (const [kind, count] of tally) {
    if (count > bestCount) {
      best = kind;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Not every red mark is a problem worth surfacing.
 *
 * An error the user declined is a decision, and a probe that came back empty —
 * `ls` on a path that turned out not to exist, `grep` with no matches — is how
 * agents look around. Counting those as failures fills the issue list with
 * noise and paints half the timeline red.
 */
export function isFailure(event: AgentEvent): boolean {
  if (event.status !== 'error') return false;
  if (event.meta?.rejected === true) return false;
  return event.type !== 'READ' && event.type !== 'SEARCH';
}

function label(
  kind: ActivityKind,
  events: AgentEvent[],
  files: string[],
  tests: ReturnType<typeof emptyOutcome> | undefined,
): { title: string; subtitle: string } {
  const count = events.length;

  switch (kind) {
    case 'PROMPT':
      return { title: 'You asked', subtitle: truncate(events[0]!.title, 120) };

    case 'PLAN': {
      const spoken = [...events].reverse().find((event) => event.type === 'MESSAGE');
      const thought = [...events].reverse().find((event) => event.type === 'THINKING');
      const source = spoken?.meta?.text ?? thought?.detail ?? thought?.meta?.text ?? '';
      return { title: 'Planning', subtitle: firstSentence(source, 140) || plural(count, 'note') };
    }

    case 'READ': {
      const searches = events.filter((event) => kindOf(event.type) === 'SEARCH').length;
      const aside = searches ? ` · ${plural(searches, 'search', 'searches')}` : '';

      if (files.length === 1 && !searches) {
        return { title: `Reading ${basename(files[0]!)}`, subtitle: files[0]! };
      }
      if (files.length > 0) {
        return {
          title: 'Reading codebase',
          subtitle: `${plural(files.length, 'file')} inspected${aside}`,
        };
      }
      // A read burst with no file paths is shell poking: ls, cat, git diff.
      return {
        title: 'Inspecting the project',
        subtitle:
          count === 1
            ? shortCommand(events[0]!.meta?.command ?? events[0]!.title, 110)
            : plural(count, 'lookup'),
      };
    }

    case 'EDIT': {
      const added = sum(events, (event) => event.meta?.added ?? 0);
      const removed = sum(events, (event) => event.meta?.removed ?? 0);
      const churn = added || removed ? ` · +${added}/−${removed}` : '';
      return {
        title: editTitle(files),
        subtitle: `${plural(files.length || count, 'file')} modified${churn}`,
      };
    }

    case 'SEARCH': {
      const web = events.filter((event) => event.type === 'WEB').length;
      const reads = files.length ? ` · ${plural(files.length, 'file')} read` : '';
      return {
        title: web === count ? 'Researching' : 'Searching',
        subtitle:
          count === 1
            ? truncate(events[0]!.title, 120)
            : `${plural(count, web ? 'lookup' : 'search', web ? 'lookups' : 'searches')}${reads}`,
      };
    }

    case 'COMMAND':
      return {
        title: count === 1 ? 'Running a command' : 'Running commands',
        subtitle:
          count === 1
            ? shortCommand(events[0]!.meta?.command ?? events[0]!.title, 110)
            : plural(count, 'command'),
      };

    case 'TEST': {
      if (tests && tests.total > 0) {
        const parts = [`${tests.passed} passed`];
        if (tests.failed) parts.push(`${tests.failed} failed`);
        if (tests.skipped) parts.push(`${tests.skipped} skipped`);
        return { title: 'Testing', subtitle: parts.join(', ') };
      }
      return { title: 'Testing', subtitle: plural(count, 'test run') };
    }

    case 'AGENT': {
      const names = distinct(events.map((event) => event.meta?.agent));
      const title = count === 1 ? events[0]!.title : 'Delegating work';
      const subtitle = names.length ? names.join(', ') : plural(count, 'subtask');
      // A single delegation names the subagent in its own title already.
      return { title, subtitle: title.includes(subtitle) ? '' : subtitle };
    }

    // Whether the agent is still blocked is a property of the session, not of
    // the row: by the time you are reading a chapter from yesterday, every
    // question in it was answered.
    case 'QUESTION':
      return {
        title: count === 1 ? 'Asked you' : `Asked you ${count} questions`,
        subtitle: events[0]!.meta?.questions?.[0] ?? 'A question was asked',
      };

    case 'ERROR':
      return {
        title: count === 1 ? 'Error' : `${count} errors`,
        subtitle: events[0]!.detail ?? 'Something failed',
      };

    case 'COMPLETE':
      return { title: 'Complete', subtitle: '' };

    default:
      return { title: 'Activity', subtitle: plural(count, 'event') };
  }
}

/**
 * Names an edit burst after what it touched, so the timeline reads
 * "Auth changes" rather than "7 edits".
 */
function editTitle(files: string[]): string {
  if (files.length === 0) return 'Editing';
  if (files.length === 1) return `Editing ${basename(files[0]!)}`;

  const dirs = files.map(dirname).filter(Boolean);
  const shared = dirs.length && dirs.every((dir) => dir === dirs[0]) ? dirs[0]! : undefined;
  const folder = shared ? basename(shared) : undefined;
  if (folder && folder !== '.' && folder !== '~') {
    return `${folder.charAt(0).toUpperCase()}${folder.slice(1)} changes`;
  }
  return 'Editing files';
}

function distinct(values: (string | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

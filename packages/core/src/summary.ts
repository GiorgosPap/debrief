import type {
  Activity,
  AgentEvent,
  FileStat,
  Issue,
  RiskLevel,
  SessionStatus,
  SessionSummary,
  TestOutcome,
} from './types.js';
import { isFailure } from './aggregate.js';
import { emptyOutcome, mergeOutcomes } from './tests.js';
import { isSensitive } from './files.js';
import { truncate } from './text.js';

/**
 * Collects everything that went wrong, and decides whether it was later put
 * right — "1 test failure (fixed)" is a very different message from
 * "1 test failure".
 */
export function buildIssues(events: AgentEvent[]): Issue[] {
  const issues: Issue[] = [];

  events.forEach((event, index) => {
    const later = events.slice(index + 1);
    const tests = event.meta?.tests;

    if (event.type === 'TEST' && tests && tests.failed > 0) {
      issues.push({
        id: `${event.id}:test`,
        at: event.timestamp,
        kind: 'test',
        title: `${tests.failed} test ${tests.failed === 1 ? 'failure' : 'failures'}`,
        detail: event.title,
        resolved: later.some(
          (next) =>
            next.type === 'TEST' &&
            next.status === 'ok' &&
            (next.meta?.tests?.total ?? 0) > 0 &&
            (next.meta?.tests?.failed ?? 0) === 0,
        ),
      });
      return;
    }

    if (event.type === 'ERROR') {
      issues.push({
        id: `${event.id}:api`,
        at: event.timestamp,
        kind: 'api',
        title: event.title,
        detail: event.detail,
        // The session carrying on successfully is the signal the retry worked.
        resolved: later.some((next) => next.status === 'ok'),
      });
      return;
    }

    if (!isFailure(event)) return;

    issues.push({
      id: `${event.id}:tool`,
      at: event.timestamp,
      kind: event.type === 'COMMAND' || event.type === 'TEST' ? 'command' : 'tool',
      title: failureTitle(event),
      detail: event.meta?.errorText ?? event.detail,
      resolved: later.some((next) => next.status === 'ok' && sameSubject(event, next)),
    });
  });

  return issues;
}

function failureTitle(event: AgentEvent): string {
  if (event.meta?.interrupted) return `Interrupted: ${truncate(event.title, 80)}`;
  return `Failed: ${truncate(event.title, 80)}`;
}

/** Two events are about the same thing if they hit the same file or binary. */
function sameSubject(a: AgentEvent, b: AgentEvent): boolean {
  if (a.tool !== b.tool) return false;
  if (a.meta?.filePath && a.meta.filePath === b.meta?.filePath) return true;
  const familyA = commandFamily(a.meta?.command);
  const familyB = commandFamily(b.meta?.command);
  return Boolean(familyA && familyA === familyB);
}

function commandFamily(command?: string): string | undefined {
  if (!command) return undefined;
  const token = command.trim().split(/\s+/)[0];
  return token ? token.split('/').pop() : undefined;
}

export interface SummaryInput {
  goal: string;
  events: AgentEvent[];
  activities: Activity[];
  files: FileStat[];
  issues: Issue[];
  hasPendingWork: boolean;
  /** The file is still being appended to right now. */
  isLive?: boolean;
}

export function buildSummary(input: SummaryInput): SessionSummary {
  const { goal, events, activities, files, issues, hasPendingWork, isLive } = input;

  const filesChanged = files.filter((file) => file.edits > 0).length;
  const filesRead = files.filter((file) => file.reads > 0).length;
  const commands = events.filter(
    (event) => event.type === 'COMMAND' || event.type === 'TEST',
  ).length;

  const unresolved = issues.filter((issue) => !issue.resolved).length;
  const status = resolveStatus({ events, hasPendingWork, isLive, unresolved });
  const risk = assessRisk({ files, unresolved, filesChanged });

  return {
    goal,
    filesChanged,
    filesRead,
    commands,
    tests: latestTestOutcome(activities),
    issues: { total: issues.length, resolved: issues.length - unresolved },
    risk: risk.level,
    riskReason: risk.reason,
    status,
    progress: estimateProgress(activities, status),
    durationMs: spanOf(events),
  };
}

/**
 * Test counts are reported for the most recent test burst, not summed across
 * the session — otherwise re-running a suite inflates the numbers.
 */
function latestTestOutcome(activities: Activity[]): TestOutcome {
  const last = [...activities].reverse().find((activity) => activity.kind === 'TEST' && activity.tests);
  return last?.tests ?? emptyOutcome();
}

function resolveStatus(input: {
  events: AgentEvent[];
  hasPendingWork: boolean;
  isLive?: boolean;
  unresolved: number;
}): SessionStatus {
  if (!input.events.length) return 'idle';
  if (input.isLive || input.hasPendingWork) return 'running';
  return input.unresolved > 0 ? 'failed' : 'completed';
}

function assessRisk(input: {
  files: FileStat[];
  unresolved: number;
  filesChanged: number;
}): { level: RiskLevel; reason: string } {
  const sensitive = input.files.filter((file) => file.edits > 0 && isSensitive(file.path));
  const wide = input.filesChanged > 15;

  if (sensitive.length && input.unresolved > 0) {
    return {
      level: 'high',
      reason: `Sensitive code changed (${sensitive[0]!.path}) and ${input.unresolved} issue${
        input.unresolved === 1 ? '' : 's'
      } left unresolved`,
    };
  }
  if (input.unresolved > 0 && wide) {
    return { level: 'high', reason: `${input.filesChanged} files changed with unresolved failures` };
  }
  if (sensitive.length) {
    return { level: 'medium', reason: `Sensitive code changed: ${sensitive[0]!.path}` };
  }
  if (input.unresolved > 0) {
    return { level: 'medium', reason: `${input.unresolved} unresolved issue${input.unresolved === 1 ? '' : 's'}` };
  }
  if (wide) {
    return { level: 'medium', reason: `Broad change surface (${input.filesChanged} files)` };
  }
  if (input.filesChanged === 0) {
    return { level: 'low', reason: 'No files were modified' };
  }
  return { level: 'low', reason: `${input.filesChanged} file${input.filesChanged === 1 ? '' : 's'} changed, no open issues` };
}

/**
 * Progress is a phase heuristic, not a promise: it answers "how far through the
 * usual read → edit → test arc is this?" and is only meaningful while running.
 */
const PHASE_WEIGHTS: { kinds: Activity['kind'][]; weight: number }[] = [
  { kinds: ['PROMPT'], weight: 0.1 },
  { kinds: ['PLAN'], weight: 0.1 },
  { kinds: ['READ', 'SEARCH'], weight: 0.2 },
  { kinds: ['EDIT'], weight: 0.3 },
  { kinds: ['TEST'], weight: 0.2 },
];

export function estimateProgress(activities: Activity[], status: SessionStatus): number {
  if (status === 'completed') return 1;
  if (!activities.length) return 0;

  let progress = 0;
  for (const phase of PHASE_WEIGHTS) {
    if (activities.some((activity) => phase.kinds.includes(activity.kind))) {
      progress += phase.weight;
    }
  }
  if (status === 'failed') return Math.min(progress, 0.9);
  return Math.min(progress, 0.95);
}

function spanOf(events: AgentEvent[]): number {
  if (events.length < 2) return 0;
  const start = Date.parse(events[0]!.timestamp);
  const end = Date.parse(events[events.length - 1]!.timestamp);
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(end - start, 0) : 0;
}

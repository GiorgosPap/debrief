/**
 * Normalized vocabulary for agent sessions.
 *
 * Nothing below is Claude-specific on purpose: a future Codex/Gemini/Aider
 * adapter only has to emit `AgentEvent`s, and every downstream layer
 * (aggregation, heatmap, summary, UI) keeps working unchanged.
 */

export type EventType =
  | 'PROMPT'
  | 'MESSAGE'
  | 'THINKING'
  | 'READ'
  | 'WRITE'
  | 'SEARCH'
  | 'COMMAND'
  | 'TEST'
  | 'WEB'
  | 'AGENT'
  | 'QUESTION'
  | 'ERROR'
  | 'RESULT';

export type EventStatus = 'ok' | 'error' | 'pending';

export interface TestOutcome {
  framework: string;
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

export interface EventMeta {
  command?: string;
  filePath?: string;
  lines?: number;
  added?: number;
  removed?: number;
  tests?: TestOutcome;
  url?: string;
  agent?: string;
  questions?: string[];
  answers?: string[];
  errorText?: string;
  output?: string;
  text?: string;
  /** The tool call was declined by the user rather than failing on its own. */
  rejected?: boolean;
  interrupted?: boolean;
}

export interface AgentEvent {
  /** Stable id: the source record uuid, or `${uuid}:${blockIndex}`. */
  id: string;
  /** Position in the raw file, used for deterministic ordering. */
  seq: number;
  /** ISO-8601. Wire format is a string so events survive JSON transport. */
  timestamp: string;
  type: EventType;
  /** One-line human label, already fit for display. */
  title: string;
  /** Optional second line: a path, a command, a sentence of reasoning. */
  detail?: string;
  /** Primary object of the event: file path (repo-relative) or command. */
  target?: string;
  /** Original tool name, kept for drill-down and debugging. */
  tool?: string;
  status?: EventStatus;
  /** True when the event came from a subagent rather than the main loop. */
  isSidechain?: boolean;
  durationMs?: number;
  meta?: EventMeta;
}

/** Kept as an alias so Claude-flavoured call sites read naturally. */
export type ClaudeEvent = AgentEvent;

export type ActivityKind =
  | 'PROMPT'
  | 'PLAN'
  | 'READ'
  | 'EDIT'
  | 'SEARCH'
  | 'COMMAND'
  | 'TEST'
  | 'AGENT'
  | 'QUESTION'
  | 'ERROR'
  | 'COMPLETE';

export type ActivityStatus = 'ok' | 'failed' | 'running';

export interface Activity {
  id: string;
  kind: ActivityKind;
  /** Collapsed headline, e.g. "Reading codebase". */
  title: string;
  /** Collapsed sub-headline, e.g. "18 files inspected". */
  subtitle: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  status: ActivityStatus;
  events: AgentEvent[];
  /** Distinct repo-relative paths touched by this activity. */
  files: string[];
  tests?: TestOutcome;
  errorCount: number;
}

export type TurnStatus = 'ok' | 'failed' | 'waiting' | 'running';

export interface TurnCounts {
  edits: number;
  reads: number;
  searches: number;
  commands: number;
  tests: number;
}

/**
 * One exchange: what was asked, what the agent did about it, what came of it.
 * This is the unit a reader actually thinks in, and the level the UI opens at.
 */
export interface Turn {
  id: string;
  index: number;
  /** The user's request. Empty for work that ran before any prompt. */
  request: string;
  /** One line answering "what came of it". */
  outcome: string;
  /** The agent's own closing sentence, when it signed off. */
  reply?: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  status: TurnStatus;
  /** Everything the agent did in response, minus the prompt itself. */
  activities: Activity[];
  files: FileStat[];
  issues: Issue[];
  tests?: TestOutcome;
  counts: TurnCounts;
  added: number;
  removed: number;
}

export interface FileStat {
  path: string;
  reads: number;
  edits: number;
  /** Times the path appeared inside a shell command. */
  mentions: number;
  importance: number;
}

export interface Issue {
  id: string;
  at: string;
  kind: 'test' | 'command' | 'api' | 'tool';
  title: string;
  detail?: string;
  resolved: boolean;
}

export type RiskLevel = 'low' | 'medium' | 'high';

export type SessionStatus = 'running' | 'completed' | 'failed' | 'idle';

export interface SessionSummary {
  goal: string;
  filesChanged: number;
  filesRead: number;
  commands: number;
  tests: TestOutcome;
  issues: { total: number; resolved: number };
  risk: RiskLevel;
  riskReason: string;
  status: SessionStatus;
  /** 0..1 */
  progress: number;
  durationMs: number;
}

/**
 * Where a session lands in the inbox.
 *
 * Primary is anything that needs you now; Important is finished work that
 * changed the repo; Other is everything you can safely skim past.
 */
export type InboxBucket = 'primary' | 'important' | 'other';

export interface SessionMeta {
  id: string;
  filePath: string;
  /** Human label for the project, e.g. "compute-engine". */
  project: string;
  /** Absolute path the session ran in. */
  projectPath: string;
  title: string;
  goal: string;
  gitBranch?: string;
  startedAt: string;
  updatedAt: string;
  sizeBytes: number;
  eventCount: number;
  activityCount: number;
  turnCount: number;
  status: SessionStatus;
  /** Files the agent actually wrote — used to rank the inbox. */
  filesChanged: number;
  /** Issues still open when the session was last read. */
  openIssues: number;
  risk: RiskLevel;
  /** Inbox tab this session belongs in. */
  inbox: InboxBucket;
}

export interface SessionView {
  meta: SessionMeta;
  summary: SessionSummary;
  /** The primary structure the UI renders: chapters of the conversation. */
  turns: Turn[];
  /** The flat activity list, kept for the CLI and for whole-session views. */
  activities: Activity[];
  files: FileStat[];
  issues: Issue[];
}

import type { AgentEvent, EventMeta, EventType } from './types.js';
import { detectTestCommand, parseTestOutput } from './tests.js';
import { classifyCommand } from './commands.js';
import type { CommandIntent } from './commands.js';
import {
  basename,
  cleanPrompt,
  collapse,
  firstSentence,
  relativize,
  shortCommand,
  truncate,
} from './text.js';

/** Raw JSONL records are schema-loose, so everything is read defensively. */
type Raw = Record<string, any>;

const MAX_STORED_OUTPUT = 4000;

const INTENT_TYPE: Record<CommandIntent, EventType> = {
  test: 'TEST',
  inspect: 'READ',
  search: 'SEARCH',
  run: 'COMMAND',
};

export interface ParsedSession {
  sessionId: string;
  cwd: string;
  gitBranch?: string;
  version?: string;
  /** Claude's own generated title for the session, when it exists. */
  title?: string;
  /** The first real user request — the mission. */
  goal?: string;
  events: AgentEvent[];
  startedAt?: string;
  endedAt?: string;
  /** True while the last tool call has no result yet. */
  hasPendingWork: boolean;
}

export interface PushResult {
  added: AgentEvent[];
  updated: AgentEvent[];
}

/**
 * Incremental JSONL reader.
 *
 * It is a class rather than a function because live tailing feeds lines in as
 * they are appended, and tool results arrive on later lines than the tool calls
 * they belong to — so the reader has to remember what is still unresolved.
 */
export class SessionParser {
  readonly events: AgentEvent[] = [];

  sessionId = '';
  cwd = '';
  gitBranch?: string;
  version?: string;
  title?: string;
  goal?: string;

  private seq = 0;
  private readonly pending = new Map<string, AgentEvent>();
  private readonly seenIds = new Set<string>();

  push(line: string): PushResult {
    const empty: PushResult = { added: [], updated: [] };
    const trimmed = line.trim();
    if (!trimmed) return empty;

    let record: Raw;
    try {
      record = JSON.parse(trimmed);
    } catch {
      return empty;
    }
    if (!record || typeof record !== 'object') return empty;

    this.seq += 1;
    this.absorbContext(record);

    switch (record.type) {
      case 'assistant':
        return { added: this.readAssistant(record), updated: [] };
      case 'user':
        return this.readUser(record);
      case 'system':
        return { added: this.readSystem(record), updated: [] };
      case 'ai-title':
        if (typeof record.aiTitle === 'string') this.title = record.aiTitle;
        return empty;
      default:
        return empty;
    }
  }

  snapshot(): ParsedSession {
    const first = this.events[0];
    const last = this.events[this.events.length - 1];
    return {
      sessionId: this.sessionId,
      cwd: this.cwd,
      gitBranch: this.gitBranch,
      version: this.version,
      title: this.title,
      goal: this.goal,
      events: this.events,
      startedAt: first?.timestamp,
      endedAt: last?.timestamp,
      hasPendingWork: this.pending.size > 0,
    };
  }

  private absorbContext(record: Raw): void {
    if (typeof record.sessionId === 'string' && !this.sessionId) this.sessionId = record.sessionId;
    // Pinned to the directory the session started in. Claude may `cd` into a
    // subproject later, and re-basing paths mid-session would list the same
    // file twice in the heatmap under two different names.
    if (typeof record.cwd === 'string' && record.cwd && !this.cwd) this.cwd = record.cwd;
    if (typeof record.gitBranch === 'string' && record.gitBranch) this.gitBranch = record.gitBranch;
    if (typeof record.version === 'string') this.version = record.version;
  }

  private add(event: AgentEvent): AgentEvent {
    // Resumed sessions can replay lines that were already ingested.
    if (this.seenIds.has(event.id)) {
      event.id = `${event.id}#${this.seq}`;
    }
    this.seenIds.add(event.id);
    this.events.push(event);
    return event;
  }

  private base(record: Raw, suffix: string): Pick<AgentEvent, 'id' | 'seq' | 'timestamp' | 'isSidechain'> {
    return {
      id: `${record.uuid ?? `line-${this.seq}`}${suffix}`,
      seq: this.seq,
      timestamp: typeof record.timestamp === 'string' ? record.timestamp : new Date().toISOString(),
      isSidechain: record.isSidechain === true,
    };
  }

  private readAssistant(record: Raw): AgentEvent[] {
    const content = record.message?.content;
    if (!Array.isArray(content)) return [];
    const added: AgentEvent[] = [];

    content.forEach((block: Raw, index: number) => {
      if (!block || typeof block !== 'object') return;
      const base = this.base(record, `:${index}`);

      if (block.type === 'thinking') {
        const text = typeof block.thinking === 'string' ? block.thinking : '';
        if (!text.trim()) return;
        added.push(
          this.add({
            ...base,
            type: 'THINKING',
            title: 'Thinking',
            detail: firstSentence(text, 180),
            meta: { text: truncate(text, MAX_STORED_OUTPUT) },
          }),
        );
        return;
      }

      if (block.type === 'text') {
        const text = typeof block.text === 'string' ? block.text : '';
        if (!collapse(text)) return;
        added.push(
          this.add({
            ...base,
            type: 'MESSAGE',
            title: firstSentence(text, 140) || 'Message',
            detail: undefined,
            meta: { text: truncate(text, MAX_STORED_OUTPUT) },
          }),
        );
        return;
      }

      if (block.type === 'tool_use') {
        const event = this.add({ ...base, ...this.fromToolUse(block) });
        if (typeof block.id === 'string') this.pending.set(block.id, event);
        added.push(event);
      }
    });

    return added;
  }

  /** Maps one tool call onto the normalized vocabulary. */
  private fromToolUse(block: Raw): Omit<AgentEvent, 'id' | 'seq' | 'timestamp' | 'isSidechain'> {
    const tool = typeof block.name === 'string' ? block.name : 'Tool';
    const input: Raw = block.input && typeof block.input === 'object' ? block.input : {};
    const meta: EventMeta = {};
    let type: EventType = 'COMMAND';
    let title = tool;
    let detail: string | undefined;
    let target: string | undefined;

    const filePath = firstString(input.file_path, input.notebook_path, input.path);
    const relative = filePath ? relativize(filePath, this.cwd) : undefined;

    switch (tool) {
      case 'Read':
      case 'NotebookRead': {
        type = 'READ';
        target = relative;
        title = relative ? `Read ${basename(relative)}` : 'Read file';
        detail = relative;
        meta.filePath = relative;
        break;
      }
      case 'Write': {
        type = 'WRITE';
        target = relative;
        title = relative ? `Create ${basename(relative)}` : 'Write file';
        detail = relative;
        meta.filePath = relative;
        break;
      }
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit':
      case 'StrReplace':
      case 'SearchReplace': {
        type = 'WRITE';
        target = relative;
        title = relative ? `Edit ${basename(relative)}` : 'Edit file';
        detail = relative;
        meta.filePath = relative;
        break;
      }
      case 'Glob':
      case 'Grep':
      case 'ToolSearch':
      case 'codebase_search':
      case 'WebSearch': {
        type = tool === 'WebSearch' ? 'WEB' : 'SEARCH';
        const query = firstString(input.pattern, input.query, input.glob_pattern, input.search_term);
        target = query;
        title = query ? `Search "${truncate(query, 60)}"` : `Search (${tool})`;
        detail = firstString(input.path, input.target_directory);
        break;
      }
      case 'WebFetch': {
        type = 'WEB';
        const url = firstString(input.url) ?? '';
        target = url;
        meta.url = url;
        title = url ? `Fetch ${hostOf(url)}` : 'Fetch page';
        detail = url;
        break;
      }
      case 'Bash':
      case 'BashOutput':
      case 'KillShell':
      case 'KillBash': {
        const command = firstString(input.command) ?? tool;
        const intent = classifyCommand(command);
        type = INTENT_TYPE[intent];
        target = command;
        meta.command = command;
        title = shortCommand(command);
        detail = firstString(input.description);
        if (intent === 'test') {
          const framework = detectTestCommand(command) ?? 'tests';
          meta.tests = { framework, passed: 0, failed: 0, skipped: 0, total: 0 };
        }
        break;
      }
      case 'Task':
      case 'Agent': {
        type = 'AGENT';
        const description = firstString(input.description, input.subagent_type) ?? 'subagent';
        meta.agent = description;
        title = `Subagent: ${description}`;
        detail = firstString(input.subagent_type);
        break;
      }
      case 'Skill': {
        type = 'AGENT';
        const skill = firstString(input.skill, input.command) ?? 'skill';
        meta.agent = skill;
        title = `Skill: ${skill}`;
        detail = firstString(input.args) ? truncate(collapse(String(input.args)), 140) : undefined;
        break;
      }
      case 'AskUserQuestion': {
        type = 'QUESTION';
        const questions = Array.isArray(input.questions)
          ? input.questions
              .map((q: Raw) => firstString(q?.question, q?.header))
              .filter((q): q is string => Boolean(q))
          : [];
        meta.questions = questions;
        title = questions[0] ? `Asked: ${truncate(questions[0], 90)}` : 'Asked a question';
        break;
      }
      case 'TodoWrite': {
        type = 'THINKING';
        const todos = Array.isArray(input.todos) ? input.todos.length : 0;
        title = todos ? `Updated plan (${todos} steps)` : 'Updated plan';
        break;
      }
      default: {
        type = 'COMMAND';
        title = tool;
        detail = relative ?? firstString(input.query, input.description);
      }
    }

    return { type, title, detail, target, tool, status: 'pending', meta };
  }

  private readUser(record: Raw): PushResult {
    const added: AgentEvent[] = [];
    const updated: AgentEvent[] = [];
    const content = record.message?.content;

    if (typeof content === 'string') {
      const event = this.promptEvent(record, content, 0);
      if (event) added.push(event);
      return { added, updated };
    }
    if (!Array.isArray(content)) return { added, updated };

    content.forEach((block: Raw, index: number) => {
      if (!block || typeof block !== 'object') return;

      if (block.type === 'tool_result') {
        const resolved = this.resolveToolResult(block, record.toolUseResult);
        if (resolved) updated.push(resolved);
        return;
      }
      if (block.type === 'text' && !record.toolUseResult) {
        const event = this.promptEvent(record, String(block.text ?? ''), index);
        if (event) added.push(event);
      }
    });

    return { added, updated };
  }

  private promptEvent(record: Raw, rawText: string, index: number): AgentEvent | undefined {
    if (record.isMeta === true) return undefined;
    const text = cleanPrompt(rawText);
    if (!text || isInjectedContext(rawText)) return undefined;

    const event = this.add({
      ...this.base(record, `:p${index}`),
      type: 'PROMPT',
      title: truncate(text, 140),
      meta: { text: truncate(text, MAX_STORED_OUTPUT) },
    });
    if (!this.goal) this.goal = truncate(text, 300);
    return event;
  }

  /** Attaches the outcome to the tool call that produced it. */
  private resolveToolResult(block: Raw, structured: unknown): AgentEvent | undefined {
    const id = typeof block.tool_use_id === 'string' ? block.tool_use_id : undefined;
    const event = id ? this.pending.get(id) : undefined;
    if (!event) return undefined;
    if (id) this.pending.delete(id);

    const text = flattenContent(block.content);
    const meta: EventMeta = event.meta ?? {};
    event.meta = meta;

    if (block.is_error === true) {
      event.status = 'error';
      meta.errorText = truncate(collapse(text), 400);
      if (/user doesn't want to proceed|rejected|user has interrupted/i.test(text)) {
        meta.rejected = true;
      }
    } else {
      event.status = 'ok';
    }

    this.enrich(event, structured, text);
    return event;
  }

  private enrich(event: AgentEvent, structured: unknown, text: string): void {
    const meta = event.meta ?? (event.meta = {});
    const result: Raw | undefined =
      structured && typeof structured === 'object' ? (structured as Raw) : undefined;

    switch (event.tool) {
      case 'Read':
      case 'NotebookRead': {
        const file = result?.file;
        const content = typeof file?.content === 'string' ? file.content : text;
        meta.lines = typeof file?.numLines === 'number' ? file.numLines : countLines(content);
        break;
      }
      case 'Write':
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit': {
        const patch = countPatch(result?.structuredPatch);
        if (patch && patch.added + patch.removed > 0) {
          meta.added = patch.added;
          meta.removed = patch.removed;
        } else if (typeof result?.content === 'string') {
          // Creating a file produces no diff hunks, so the whole body is added.
          meta.added = countLines(result.content);
          meta.removed = 0;
        }
        break;
      }
      case 'Bash': {
        const stdout = typeof result?.stdout === 'string' ? result.stdout : '';
        const stderr = typeof result?.stderr === 'string' ? result.stderr : '';
        const output = [stdout, stderr].filter(Boolean).join('\n') || text;
        meta.output = truncate(output, MAX_STORED_OUTPUT);
        if (result?.interrupted === true) {
          meta.interrupted = true;
          event.status = 'error';
        }
        if (event.type === 'TEST') {
          const outcome = parseTestOutput(output, meta.tests?.framework ?? 'tests');
          if (outcome) {
            meta.tests = outcome;
            if (outcome.failed > 0) event.status = 'error';
          }
        }
        break;
      }
      case 'WebFetch': {
        if (typeof result?.code === 'number' && result.code >= 400) event.status = 'error';
        break;
      }
      case 'AskUserQuestion': {
        const answers = Array.isArray(result?.answers)
          ? result.answers
              .map((a: Raw) => firstString(a?.answer, a?.label, typeof a === 'string' ? a : undefined))
              .filter((a): a is string => Boolean(a))
          : [];
        if (answers.length) meta.answers = answers;
        break;
      }
      default: {
        if (text && !meta.output) meta.output = truncate(text, 1200);
      }
    }

    this.detectDeferredTestRun(event, text);
  }

  /**
   * Long test suites get pushed to the background, so the command that started
   * them returns "moved to the background" and the real pass/fail summary shows
   * up later, when the agent reads the task's output file. Without this, those
   * sessions look like they never ran any tests.
   */
  private detectDeferredTestRun(event: AgentEvent, text: string): void {
    if (event.type === 'TEST') return;
    if (event.tool !== 'Bash' && event.tool !== 'BashOutput' && event.tool !== 'Read') return;

    const candidate = event.meta?.output ?? text;
    if (!candidate) return;

    const outcome = parseTestOutput(candidate);
    if (!outcome || outcome.total === 0) return;

    event.type = 'TEST';
    event.meta = { ...event.meta, tests: outcome, output: truncate(candidate, MAX_STORED_OUTPUT) };
    // The command was a `tail` of a log file; what it revealed is the story.
    event.title = `Test results: ${outcome.passed} passed${
      outcome.failed ? `, ${outcome.failed} failed` : ''
    }`;
    if (outcome.failed > 0) event.status = 'error';
  }

  private readSystem(record: Raw): AgentEvent[] {
    const isError = record.level === 'error' || record.subtype === 'api_error';
    if (!isError) return [];

    const detail = describeApiError(record.error) ?? collapse(String(record.content ?? ''));
    const attempt =
      typeof record.retryAttempt === 'number' && typeof record.maxRetries === 'number'
        ? ` (retry ${record.retryAttempt}/${record.maxRetries})`
        : '';

    return [
      this.add({
        ...this.base(record, ':err'),
        type: 'ERROR',
        title: `API error${attempt}`,
        detail: truncate(detail || 'Request failed', 200),
        status: 'error',
        meta: { errorText: truncate(detail, 800) },
      }),
    ];
  }
}

/** Convenience wrapper for the non-streaming case. */
export function parseLines(lines: Iterable<string>): ParsedSession {
  const parser = new SessionParser();
  for (const line of lines) parser.push(line);
  return parser.snapshot();
}

export function parseSessionText(text: string): ParsedSession {
  return parseLines(text.split('\n'));
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

function flattenContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        block && typeof block === 'object' && typeof (block as Raw).text === 'string'
          ? (block as Raw).text
          : '',
      )
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split('\n').length;
}

function countPatch(patch: unknown): { added: number; removed: number } | undefined {
  if (!Array.isArray(patch)) return undefined;
  let added = 0;
  let removed = 0;
  for (const hunk of patch) {
    const lines = (hunk as Raw)?.lines;
    if (!Array.isArray(lines)) continue;
    for (const line of lines) {
      if (typeof line !== 'string') continue;
      if (line.startsWith('+')) added += 1;
      else if (line.startsWith('-')) removed += 1;
    }
  }
  return { added, removed };
}

function hostOf(url: string): string {
  const match = /^[a-z]+:\/\/([^/]+)/i.exec(url);
  return match?.[1] ?? truncate(url, 40);
}

function describeApiError(error: unknown): string | undefined {
  if (!error) return undefined;
  if (typeof error === 'string') return collapse(error);
  const raw = error as Raw;
  const status = typeof raw.status === 'number' ? `HTTP ${raw.status}` : '';
  const message = firstString(raw.message, raw.error?.message, raw.statusText);
  return collapse([status, message].filter(Boolean).join(' — ')) || undefined;
}

/**
 * Skill preambles, hook output and other machine-injected text arrive as user
 * messages but were never typed by a human, so they must not become the goal.
 */
function isInjectedContext(text: string): boolean {
  const head = text.slice(0, 200);
  return (
    /^Base directory for this skill:/.test(head) ||
    /^<task-notification>/.test(head.trimStart()) ||
    /^<user-prompt-submit-hook>/.test(head.trimStart()) ||
    /^<system-reminder>/.test(head.trimStart()) ||
    /^Caveat: The messages below/.test(head) ||
    /^\s*\[Request interrupted/.test(head) ||
    /^The user (doesn't want|has|opened)/.test(head)
  );
}

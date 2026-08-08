/** Builders for JSONL records shaped exactly like Claude Code writes them. */

let clock = Date.parse('2026-01-01T09:00:00.000Z');
let counter = 0;

export function resetClock(): void {
  clock = Date.parse('2026-01-01T09:00:00.000Z');
  counter = 0;
}

function nextStamp(advanceMs: number): string {
  clock += advanceMs;
  return new Date(clock).toISOString();
}

function uuid(): string {
  counter += 1;
  return `uuid-${counter}`;
}

const CWD = '/Users/dev/app';

export function userPrompt(text: string, advanceMs = 1000): string {
  return JSON.stringify({
    type: 'user',
    uuid: uuid(),
    sessionId: 'session-1',
    cwd: CWD,
    gitBranch: 'main',
    timestamp: nextStamp(advanceMs),
    message: { role: 'user', content: text },
  });
}

export function assistantText(text: string, advanceMs = 1000): string {
  return JSON.stringify({
    type: 'assistant',
    uuid: uuid(),
    sessionId: 'session-1',
    cwd: CWD,
    timestamp: nextStamp(advanceMs),
    message: { role: 'assistant', content: [{ type: 'text', text }] },
  });
}

export function assistantThinking(text: string, advanceMs = 1000): string {
  return JSON.stringify({
    type: 'assistant',
    uuid: uuid(),
    sessionId: 'session-1',
    cwd: CWD,
    timestamp: nextStamp(advanceMs),
    message: { role: 'assistant', content: [{ type: 'thinking', thinking: text }] },
  });
}

export function toolUse(
  id: string,
  name: string,
  input: Record<string, unknown>,
  advanceMs = 1000,
): string {
  return JSON.stringify({
    type: 'assistant',
    uuid: uuid(),
    sessionId: 'session-1',
    cwd: CWD,
    timestamp: nextStamp(advanceMs),
    message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
  });
}

export function toolResult(
  id: string,
  content: string,
  structured?: unknown,
  options: { isError?: boolean; advanceMs?: number } = {},
): string {
  return JSON.stringify({
    type: 'user',
    uuid: uuid(),
    sessionId: 'session-1',
    cwd: CWD,
    timestamp: nextStamp(options.advanceMs ?? 500),
    toolUseResult: structured,
    message: {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: id, content, ...(options.isError ? { is_error: true } : {}) },
      ],
    },
  });
}

export function readFile(path: string, lines = 10, advanceMs = 1000): string[] {
  const id = `tool-${uuid()}`;
  return [
    toolUse(id, 'Read', { file_path: `${CWD}/${path}` }, advanceMs),
    toolResult(id, 'contents', {
      type: 'text',
      file: { filePath: `${CWD}/${path}`, content: 'x\n'.repeat(lines), numLines: lines },
    }),
  ];
}

export function editFile(path: string, added = 3, removed = 1, advanceMs = 1000): string[] {
  const id = `tool-${uuid()}`;
  const lines = [
    ...Array.from({ length: added }, (_, index) => `+added ${index}`),
    ...Array.from({ length: removed }, (_, index) => `-gone ${index}`),
  ];
  return [
    toolUse(id, 'Edit', { file_path: `${CWD}/${path}`, old_string: 'a', new_string: 'b' }, advanceMs),
    toolResult(id, 'ok', { filePath: `${CWD}/${path}`, structuredPatch: [{ lines }] }),
  ];
}

export function bash(command: string, stdout = '', advanceMs = 1000): string[] {
  const id = `tool-${uuid()}`;
  return [
    toolUse(id, 'Bash', { command }, advanceMs),
    toolResult(id, stdout, { stdout, stderr: '', interrupted: false }),
  ];
}

export const cwd = CWD;

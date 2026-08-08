import { beforeEach, describe, expect, it } from 'vitest';
import { SessionParser, parseLines } from '../src/index';
import {
  assistantText,
  bash,
  editFile,
  readFile,
  resetClock,
  toolResult,
  toolUse,
  userPrompt,
} from './fixtures';

beforeEach(resetClock);

describe('parsing raw transcripts', () => {
  it('normalizes tool calls into typed events with repo-relative targets', () => {
    const { events } = parseLines([
      userPrompt('Fix the auth bug'),
      ...readFile('src/auth.ts', 42),
      ...editFile('src/auth.ts'),
    ]);

    expect(events.map((event) => event.type)).toEqual(['PROMPT', 'READ', 'WRITE']);

    const read = events[1]!;
    expect(read.target).toBe('src/auth.ts');
    expect(read.meta?.lines).toBe(42);
    expect(read.status).toBe('ok');

    const edit = events[2]!;
    expect(edit.title).toBe('Edit auth.ts');
    expect(edit.meta?.added).toBe(3);
    expect(edit.meta?.removed).toBe(1);
  });

  it('treats the first human prompt as the goal and ignores injected context', () => {
    const { goal, events } = parseLines([
      userPrompt('Base directory for this skill: /skills/x\nDo not treat me as a goal'),
      userPrompt('<task-notification><task-id>abc</task-id></task-notification>'),
      userPrompt('Implement OAuth refresh tokens'),
    ]);

    expect(goal).toBe('Implement OAuth refresh tokens');
    expect(events).toHaveLength(1);
  });

  it('unwraps slash commands so the goal reads like a request', () => {
    const { goal } = parseLines([
      userPrompt('<command-message>deploy</command-message><command-name>/deploy</command-name><command-args>ship the api</command-args>'),
    ]);

    expect(goal).toBe('/deploy ship the api');
  });

  it('classifies shell commands by what they do, not by being shell', () => {
    const { events } = parseLines([
      ...bash('ls -la src 2>/dev/null'),
      ...bash('rg "TODO" src'),
      ...bash('git commit -m "wip"'),
      ...bash('pytest -q', '12 passed in 3.1s'),
    ]);

    expect(events.map((event) => event.type)).toEqual(['READ', 'SEARCH', 'COMMAND', 'TEST']);
    expect(events[3]!.meta?.tests).toMatchObject({ passed: 12, failed: 0, total: 12 });
  });

  it('marks failing tests as errors and user rejections as declined', () => {
    const rejected = 'tool-rejected';
    const { events } = parseLines([
      ...bash('pytest -q', '1 failed, 2 passed in 0.4s'),
      toolUse(rejected, 'Edit', { file_path: '/Users/dev/app/x.ts' }),
      toolResult(rejected, "The user doesn't want to proceed with this tool use.", undefined, {
        isError: true,
      }),
    ]);

    expect(events[0]!.status).toBe('error');
    expect(events[0]!.meta?.tests).toMatchObject({ passed: 2, failed: 1 });
    expect(events[1]!.status).toBe('error');
    expect(events[1]!.meta?.rejected).toBe(true);
  });

  it('recovers test results that arrive later from a backgrounded run', () => {
    const id = 'tool-read-log';
    const { events } = parseLines([
      ...bash('python -m pytest -q', 'Command did not complete within its 120s timeout'),
      toolUse(id, 'Read', { file_path: '/tmp/task.output' }),
      toolResult(id, '.............   [100%]\n13 passed in 207.37s (0:03:27)'),
    ]);

    const recovered = events[1]!;
    expect(recovered.type).toBe('TEST');
    expect(recovered.title).toBe('Test results: 13 passed');
    expect(recovered.meta?.tests?.passed).toBe(13);
  });

  it('records api errors from system lines', () => {
    const { events } = parseLines([
      JSON.stringify({
        type: 'system',
        subtype: 'api_error',
        level: 'error',
        uuid: 'sys-1',
        timestamp: '2026-01-01T09:00:00.000Z',
        error: { status: 401, message: 'invalid key' },
        retryAttempt: 1,
        maxRetries: 3,
      }),
    ]);

    expect(events[0]).toMatchObject({ type: 'ERROR', title: 'API error (retry 1/3)' });
    expect(events[0]!.detail).toContain('401');
  });

  it('resolves tool results that arrive in a later chunk while tailing', () => {
    const parser = new SessionParser();
    const id = 'tool-live';

    parser.push(toolUse(id, 'Read', { file_path: '/Users/dev/app/src/live.ts' }));
    expect(parser.snapshot().hasPendingWork).toBe(true);
    expect(parser.events[0]!.status).toBe('pending');

    parser.push(
      toolResult(id, 'ok', {
        type: 'text',
        file: { filePath: '/Users/dev/app/src/live.ts', content: 'a\nb\n', numLines: 2 },
      }),
    );

    expect(parser.snapshot().hasPendingWork).toBe(false);
    expect(parser.events[0]!.status).toBe('ok');
  });

  it('survives malformed lines without losing the rest of the session', () => {
    const { events } = parseLines(['', 'not json at all', '{"type":"mystery"}', assistantText('Hi')]);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe('MESSAGE');
  });
});

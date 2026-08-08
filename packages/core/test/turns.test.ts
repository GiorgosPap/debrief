import { beforeEach, describe, expect, it } from 'vitest';
import { aggregate, buildTurns, elideEvents, eventInterest, parseLines } from '../src/index';
import {
  assistantText,
  assistantThinking,
  bash,
  editFile,
  readFile,
  resetClock,
  toolResult,
  toolUse,
  userPrompt,
} from './fixtures';

beforeEach(resetClock);

function turnsOf(lines: string[]) {
  return buildTurns(aggregate(parseLines(lines).events));
}

describe('turns', () => {
  it('cuts the session into one chapter per request', () => {
    const turns = turnsOf([
      userPrompt('Fix the auth tests'),
      ...readFile('src/auth.ts'),
      ...editFile('src/auth.ts'),
      ...bash('pytest -q', '12 passed in 2.0s'),
      userPrompt('Now update the docs'),
      ...editFile('README.md'),
    ]);

    expect(turns).toHaveLength(2);
    expect(turns[0]!.request).toBe('Fix the auth tests');
    expect(turns[1]!.request).toBe('Now update the docs');
    // The prompt heads the chapter rather than sitting inside it as a row.
    expect(turns[0]!.activities.some((activity) => activity.kind === 'PROMPT')).toBe(false);
  });

  it('collapses a long session into a handful of chapters', () => {
    const lines = [userPrompt('Refactor the parser')];
    for (let index = 0; index < 20; index += 1) {
      lines.push(...readFile(`src/file-${index}.ts`));
      lines.push(...editFile(`src/file-${index}.ts`));
    }
    lines.push(userPrompt('Run the suite'), ...bash('pytest -q', '30 passed in 4.0s'));

    const activities = aggregate(parseLines(lines).events);
    const turns = buildTurns(activities);

    expect(activities.length).toBeGreaterThan(10);
    expect(turns).toHaveLength(2);
    expect(turns.length).toBeLessThan(10);
  });

  it('keeps work that happened before the first prompt', () => {
    const turns = turnsOf([...readFile('src/a.ts'), userPrompt('Carry on'), ...editFile('src/a.ts')]);

    expect(turns).toHaveLength(2);
    expect(turns[0]!.request).toBe('');
    expect(turns[0]!.activities[0]!.kind).toBe('READ');
  });

  it('summarises a chapter by what changed', () => {
    const turns = turnsOf([
      userPrompt('Add token refresh'),
      ...readFile('src/auth.ts'),
      ...editFile('src/auth.ts', 12, 4),
      ...bash('pytest -q', '9 passed in 1.0s'),
    ]);

    expect(turns[0]!.status).toBe('ok');
    expect(turns[0]!.outcome).toBe('Changed 1 file (+12/−4), 9 tests passing');
    expect(turns[0]!.added).toBe(12);
    expect(turns[0]!.removed).toBe(4);
  });

  it('leads with what is still broken', () => {
    const turns = turnsOf([
      userPrompt('Add the migration'),
      ...editFile('db/migration.sql'),
      ...bash('pytest -q', '3 failed, 1 passed in 2.0s'),
    ]);

    expect(turns[0]!.status).toBe('failed');
    expect(turns[0]!.outcome).toBe('3 tests still failing');
    expect(turns[0]!.issues.filter((issue) => !issue.resolved)).toHaveLength(1);
  });

  it('does not call a chapter failed when it fixed itself', () => {
    const turns = turnsOf([
      userPrompt('Fix the build'),
      ...bash('pytest -q', '1 failed, 8 passed in 2.0s'),
      ...editFile('src/build.ts'),
      ...bash('pytest -q', '9 passed in 2.0s'),
    ]);

    expect(turns[0]!.status).toBe('ok');
    expect(turns[0]!.outcome).toContain('Changed 1 file');
  });

  it('marks a chapter that is waiting on the user', () => {
    const turns = turnsOf([
      userPrompt('Should I use redis?'),
      toolUse('q1', 'AskUserQuestion', { questions: [{ question: 'Redis or in-memory?' }] }),
      toolResult('q1', 'asked'),
    ]);

    expect(turns[0]!.status).toBe('waiting');
    expect(turns[0]!.outcome).toBe('Waiting on your answer');
  });

  it('says plainly when nothing changed', () => {
    const turns = turnsOf([
      userPrompt('How does login work?'),
      ...readFile('src/auth.ts'),
      ...readFile('src/jwt.ts'),
      assistantText('Login goes through the JWT middleware.'),
    ]);

    expect(turns[0]!.outcome).toBe('Read 2 files, changed nothing');
    expect(turns[0]!.reply).toBe('Login goes through the JWT middleware.');
  });

  it('does not list the closing message as a step as well as the sign-off', () => {
    const turns = turnsOf([
      userPrompt('What does the parser do?'),
      ...readFile('src/parse.ts'),
      assistantText('It normalises raw JSONL into events.'),
    ]);

    expect(turns[0]!.reply).toBe('It normalises raw JSONL into events.');
    expect(turns[0]!.activities.map((activity) => activity.kind)).toEqual(['READ']);
  });

  it('keeps a trailing block that also contains reasoning', () => {
    const turns = turnsOf([
      userPrompt('Think it through'),
      ...readFile('src/parse.ts'),
      assistantThinking('The tricky part is the deferred results'),
      assistantText('Here is the plan.'),
    ]);

    expect(turns[0]!.activities.map((activity) => activity.kind)).toEqual(['READ', 'PLAN']);
  });

  it('scopes files and issues to the chapter they happened in', () => {
    const turns = turnsOf([
      userPrompt('Touch auth'),
      ...editFile('src/auth.ts'),
      userPrompt('Touch docs'),
      ...editFile('README.md'),
    ]);

    expect(turns[0]!.files.map((file) => file.path)).toEqual(['src/auth.ts']);
    expect(turns[1]!.files.map((file) => file.path)).toEqual(['README.md']);
  });
});

describe('salience', () => {
  it('ranks a failure above routine reading', () => {
    const { events } = parseLines([
      ...readFile('src/a.ts'),
      toolUse('t1', 'Bash', { command: 'npm run build' }),
      toolResult('t1', 'build failed', undefined, { isError: true }),
    ]);

    const read = events.find((event) => event.type === 'READ')!;
    const failed = events.find((event) => event.status === 'error')!;
    expect(eventInterest(failed)).toBeGreaterThan(eventInterest(read));
  });

  it('folds a burst of reads but never the error inside it', () => {
    const lines: string[] = [];
    for (let index = 0; index < 12; index += 1) lines.push(...readFile(`src/f-${index}.ts`));
    lines.push(
      toolUse('boom', 'Bash', { command: 'npm test' }),
      toolResult('boom', 'exploded', undefined, { isError: true }),
    );

    const { events } = parseLines(lines);
    const { shown, hidden } = elideEvents(events, 3);

    expect(hidden).toBeGreaterThan(0);
    expect(shown.some((event) => event.status === 'error')).toBe(true);
    // Folding must not reorder history.
    expect(shown.map((event) => event.seq)).toEqual([...shown.map((event) => event.seq)].sort((a, b) => a - b));
  });

  it('leaves a short list alone', () => {
    const { events } = parseLines([...readFile('src/a.ts'), ...readFile('src/b.ts')]);
    expect(elideEvents(events, 3)).toMatchObject({ hidden: 0 });
  });
});

describe('narration inside a chapter', () => {
  it('keeps the agent reasoning available for drill-down', () => {
    const turns = turnsOf([
      userPrompt('Refactor it'),
      assistantThinking('The parser needs splitting first'),
      ...editFile('src/parse.ts'),
    ]);

    const thinking = turns[0]!.activities.flatMap((activity) =>
      activity.events.filter((event) => event.type === 'THINKING'),
    );
    expect(thinking).toHaveLength(1);
  });
});

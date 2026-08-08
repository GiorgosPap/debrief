import { beforeEach, describe, expect, it } from 'vitest';
import { aggregate, parseLines } from '../src/index';
import {
  assistantText,
  assistantThinking,
  bash,
  editFile,
  readFile,
  resetClock,
  userPrompt,
} from './fixtures';

beforeEach(resetClock);

function activitiesOf(lines: string[]) {
  return aggregate(parseLines(lines).events);
}

describe('activity aggregation', () => {
  it('collapses a burst of reads into one row', () => {
    const activities = activitiesOf([
      ...readFile('src/auth.ts'),
      ...readFile('src/jwt.ts'),
      ...readFile('src/session.ts'),
      ...readFile('src/middleware.ts'),
    ]);

    expect(activities).toHaveLength(1);
    expect(activities[0]).toMatchObject({
      kind: 'READ',
      title: 'Reading codebase',
      subtitle: '4 files inspected',
    });
  });

  it('keeps reads together even though Claude narrates between them', () => {
    const activities = activitiesOf([
      assistantThinking('I should look at the auth code'),
      ...readFile('src/auth.ts'),
      assistantThinking('Now the token helper'),
      ...readFile('src/jwt.ts'),
      assistantThinking('And the middleware'),
      ...readFile('src/middleware.ts'),
    ]);

    expect(activities).toHaveLength(1);
    expect(activities[0]!.subtitle).toBe('3 files inspected');
    // The reasoning is kept for drill-down, not thrown away.
    expect(activities[0]!.events.filter((event) => event.type === 'THINKING')).toHaveLength(3);
  });

  it('treats reading and searching as one investigation phase', () => {
    const activities = activitiesOf([
      ...readFile('src/auth.ts'),
      ...bash('rg "login" src'),
      ...readFile('src/jwt.ts'),
      ...bash('ls src'),
    ]);

    expect(activities).toHaveLength(1);
    expect(activities[0]!.kind).toBe('READ');
    expect(activities[0]!.subtitle).toBe('2 files inspected · 1 search');
  });

  it('starts a new activity when the work changes kind', () => {
    const activities = activitiesOf([
      ...readFile('src/auth.ts'),
      ...editFile('src/auth.ts'),
      ...bash('pytest -q', '4 passed in 1.0s'),
    ]);

    expect(activities.map((activity) => activity.kind)).toEqual(['READ', 'EDIT', 'TEST']);
    expect(activities[2]!.subtitle).toBe('4 passed');
  });

  it('splits activities separated by a long pause', () => {
    const activities = activitiesOf([
      ...readFile('src/auth.ts'),
      ...readFile('src/jwt.ts', 10, 10 * 60 * 1000),
    ]);

    expect(activities).toHaveLength(2);
  });

  it('names an edit burst after the folder it touched', () => {
    const activities = activitiesOf([
      ...editFile('src/auth/login.ts'),
      ...editFile('src/auth/token.ts'),
      ...editFile('src/auth/session.ts'),
    ]);

    expect(activities[0]!.title).toBe('Auth changes');
    expect(activities[0]!.subtitle).toBe('3 files modified · +9/−3');
  });

  it('gives every user prompt its own row so turns stay visible', () => {
    const activities = activitiesOf([
      userPrompt('First request'),
      ...readFile('a.ts'),
      userPrompt('Second request'),
      ...readFile('b.ts'),
    ]);

    expect(activities.map((activity) => activity.kind)).toEqual([
      'PROMPT',
      'READ',
      'PROMPT',
      'READ',
    ]);
  });

  it('marks an activity failed when a tool inside it fails', () => {
    const activities = activitiesOf([...bash('pytest -q', '2 failed, 1 passed in 1.0s')]);

    expect(activities[0]!.status).toBe('failed');
    expect(activities[0]!.tests).toMatchObject({ passed: 1, failed: 2 });
  });

  it('attaches trailing narration to the turn it belongs to', () => {
    const activities = activitiesOf([
      ...editFile('src/auth.ts'),
      assistantText('All done — the token refresh now works.'),
      userPrompt('thanks'),
    ]);

    expect(activities.map((activity) => activity.kind)).toEqual(['EDIT', 'PLAN', 'PROMPT']);
    expect(activities[1]!.subtitle).toBe('All done — the token refresh now works.');
  });
});

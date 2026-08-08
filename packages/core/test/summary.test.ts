import { beforeEach, describe, expect, it } from 'vitest';
import {
  aggregate,
  buildHeatmap,
  buildIssues,
  buildSessionView,
  buildSummary,
  inboxOf,
  parseLines,
} from '../src/index';
import {
  bash,
  editFile,
  readFile,
  resetClock,
  toolResult,
  toolUse,
  userPrompt,
} from './fixtures';

beforeEach(resetClock);

function summarize(lines: string[], isLive = false) {
  const parsed = parseLines(lines);
  return buildSessionView({
    parsed,
    filePath: '/tmp/session.jsonl',
    sizeBytes: 100,
    updatedAt: '2026-01-01T10:00:00.000Z',
    isLive,
  });
}

describe('session summary', () => {
  it('answers what changed, what failed and what was fixed', () => {
    const view = summarize([
      userPrompt('Fix the failing auth tests'),
      ...readFile('src/auth.ts'),
      ...editFile('src/auth.ts'),
      ...bash('pytest -q', '1 failed, 11 passed in 2.0s'),
      ...editFile('src/auth.ts'),
      ...bash('pytest -q', '12 passed in 2.0s'),
    ]);

    expect(view.summary.goal).toBe('Fix the failing auth tests');
    expect(view.summary.filesChanged).toBe(1);
    expect(view.summary.tests).toMatchObject({ passed: 12, failed: 0 });
    expect(view.summary.issues).toEqual({ total: 1, resolved: 1 });
    expect(view.summary.status).toBe('completed');
    expect(view.summary.progress).toBe(1);
  });

  it('leaves a failure open when nothing fixed it', () => {
    const view = summarize([
      userPrompt('Add a migration'),
      ...editFile('db/migration.sql'),
      ...bash('pytest -q', '3 failed, 1 passed in 2.0s'),
    ]);

    expect(view.summary.issues).toEqual({ total: 1, resolved: 0 });
    expect(view.summary.status).toBe('failed');
    expect(view.summary.risk).toBe('high');
    expect(view.summary.riskReason).toContain('migration.sql');
  });

  it('flags sensitive edits as worth a look even when everything passed', () => {
    const view = summarize([
      userPrompt('Rotate the session secret'),
      ...editFile('src/auth/session.ts'),
      ...bash('pytest -q', '8 passed in 1.0s'),
    ]);

    expect(view.summary.risk).toBe('medium');
    expect(view.summary.riskReason).toContain('Sensitive code changed');
  });

  it('stays low risk for a read-only investigation', () => {
    const view = summarize([userPrompt('How does login work?'), ...readFile('src/auth.ts')]);

    expect(view.summary.risk).toBe('low');
    expect(view.summary.filesChanged).toBe(0);
  });

  it('reports a live session as running and in progress', () => {
    const view = summarize([userPrompt('Refactor the parser'), ...readFile('src/parse.ts')], true);

    expect(view.summary.status).toBe('running');
    expect(view.summary.progress).toBeGreaterThan(0);
    expect(view.summary.progress).toBeLessThan(1);
  });

  it('ranks files by how much the change depended on them', () => {
    const { events } = parseLines([
      ...readFile('src/auth.ts'),
      ...readFile('src/auth.ts'),
      ...editFile('src/auth.ts'),
      ...readFile('README.md'),
      ...bash('cat src/auth.ts'),
    ]);

    const heatmap = buildHeatmap(events);
    expect(heatmap[0]!.path).toBe('src/auth.ts');
    expect(heatmap[0]).toMatchObject({ reads: 2, edits: 1, mentions: 1, importance: 6 });
    expect(heatmap[1]!.path).toBe('README.md');
  });

  it('does not mistake a shell command line for a file path', () => {
    const { events } = parseLines([...bash('ls -la /some/deep/path')]);
    expect(buildHeatmap(events)).toHaveLength(0);
  });

  it('ignores probes that came back empty', () => {
    const view = summarize([
      userPrompt('Look around'),
      toolUse('t-ls', 'Bash', { command: 'ls /missing' }),
      toolResult('t-ls', 'ls: /missing: No such file or directory', undefined, { isError: true }),
      toolUse('t-rg', 'Bash', { command: 'rg "nothing-here" src' }),
      toolResult('t-rg', 'no matches', undefined, { isError: true }),
      ...editFile('src/a.ts'),
    ]);

    expect(view.summary.issues.total).toBe(0);
    expect(view.summary.status).toBe('completed');
  });

  it('still reports a failed command that was trying to change something', () => {
    const view = summarize([
      userPrompt('Commit it'),
      toolUse('t-commit', 'Bash', { command: 'git commit -m "wip"' }),
      toolResult('t-commit', 'nothing to commit, working tree clean', undefined, {
        isError: true,
      }),
    ]);

    expect(view.summary.issues.total).toBe(1);
    expect(view.summary.status).toBe('failed');
  });

  it('keeps one entry per file when the agent changes directory mid-session', () => {
    const { events } = parseLines([
      ...readFile('sub/app.ts'),
      // The same file, now seen from inside the subdirectory.
      JSON.stringify({
        type: 'assistant',
        uuid: 'later',
        cwd: '/Users/dev/app/sub',
        timestamp: '2026-01-01T09:30:00.000Z',
        message: {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'x', name: 'Read', input: { file_path: '/Users/dev/app/sub/app.ts' } },
          ],
        },
      }),
    ]);

    expect(buildHeatmap(events).map((file) => file.path)).toEqual(['sub/app.ts']);
  });

  it('sorts sessions into inbox buckets the way a reviewer would', () => {
    expect(inboxOf('failed', 0, 1, 'high')).toBe('primary');
    expect(inboxOf('running', 0, 0, 'low')).toBe('primary');
    expect(inboxOf('completed', 3, 0, 'low')).toBe('important');
    expect(inboxOf('completed', 0, 0, 'medium')).toBe('important');
    expect(inboxOf('completed', 0, 0, 'low')).toBe('other');
    expect(inboxOf('idle', 0, 0, 'low')).toBe('other');
  });

  it('stamps the inbox bucket onto session meta', () => {
    const view = summarize([
      userPrompt('Add a migration'),
      ...editFile('db/migration.sql'),
      ...bash('pytest -q', '3 failed, 1 passed in 2.0s'),
    ]);

    expect(view.meta.inbox).toBe('primary');
    expect(view.meta.openIssues).toBe(1);
    expect(view.meta.filesChanged).toBe(1);
  });

  it('counts a declined tool call as a decision, not a failure', () => {
    const parsed = parseLines([userPrompt('Try something'), ...readFile('src/a.ts')]);
    const activities = aggregate(parsed.events);
    const issues = buildIssues(parsed.events);
    const summary = buildSummary({
      goal: parsed.goal ?? '',
      events: parsed.events,
      activities,
      files: buildHeatmap(parsed.events),
      issues,
      hasPendingWork: false,
    });

    expect(issues).toHaveLength(0);
    expect(summary.status).toBe('completed');
  });
});

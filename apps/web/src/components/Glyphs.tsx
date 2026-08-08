import type { Turn } from '@debrief/core';
import { TONE } from '../kinds.js';
import { cx } from './ui.js';

interface Glyph {
  key: string;
  label: string;
  count?: number;
  tone: 'neutral' | 'change' | 'alert' | 'wait';
}

/**
 * Compact "what happened" sentence for a turn.
 *
 * Shape carries the category; colour stays reserved for failure / waiting /
 * change — the same budget as the rest of the app.
 */
export function WorkGlyphs({ turn, className }: { turn: Turn; className?: string }) {
  const glyphs = glyphsOf(turn);
  if (!glyphs.length) return null;

  return (
    <ul className={cx('flex flex-wrap items-center gap-x-2.5 gap-y-1', className)} aria-label="Work summary">
      {glyphs.map((glyph) => (
        <li
          key={glyph.key}
          className={cx(
            'inline-flex items-center gap-1 font-mono text-[11px] tabular-nums',
            glyph.tone === 'neutral' ? 'text-ink-faint' : TONE[glyph.tone].text,
          )}
          title={titleOf(glyph)}
        >
          <span aria-hidden className="text-[12px] leading-none">
            {glyph.label}
          </span>
          {glyph.count != null && glyph.count > 1 ? <span>{glyph.count}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function glyphsOf(turn: Turn): Glyph[] {
  const { counts } = turn;
  const failedTests = turn.tests?.failed ?? 0;
  const openIssues = turn.issues.filter((issue) => !issue.resolved).length;
  const glyphs: Glyph[] = [];

  if (counts.reads) glyphs.push({ key: 'read', label: '◇', count: counts.reads, tone: 'neutral' });
  if (counts.searches) glyphs.push({ key: 'search', label: '⌕', count: counts.searches, tone: 'neutral' });
  if (counts.edits) glyphs.push({ key: 'edit', label: '✎', count: counts.edits, tone: 'change' });
  if (counts.commands) glyphs.push({ key: 'cmd', label: '›', count: counts.commands, tone: 'neutral' });
  if (counts.tests) {
    glyphs.push({
      key: 'test',
      label: '▽',
      count: counts.tests,
      tone: failedTests > 0 ? 'alert' : 'neutral',
    });
  }
  if (failedTests > 0) {
    glyphs.push({ key: 'fail', label: '×', count: failedTests, tone: 'alert' });
  }
  if (openIssues > 0) {
    glyphs.push({ key: 'issue', label: '!', count: openIssues, tone: 'alert' });
  }
  if (turn.status === 'waiting') {
    glyphs.push({ key: 'wait', label: '?', tone: 'wait' });
  }
  if (turn.added || turn.removed) {
    glyphs.push({
      key: 'churn',
      label: `+${turn.added}/−${turn.removed}`,
      tone: 'change',
    });
  }

  return glyphs;
}

function titleOf(glyph: Glyph): string {
  const names: Record<string, string> = {
    read: 'reads',
    search: 'searches',
    edit: 'edits',
    cmd: 'commands',
    test: 'test runs',
    fail: 'failing tests',
    issue: 'open problems',
    wait: 'waiting on you',
    churn: 'line churn',
  };
  const name = names[glyph.key] ?? glyph.key;
  if (glyph.key === 'churn') return glyph.label;
  if (glyph.count == null) return name;
  return `${glyph.count} ${name}`;
}

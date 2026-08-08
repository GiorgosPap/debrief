import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { shortCommand } from '@debrief/core';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

export function CommandFreq({ view }: { view: SessionView }) {
  const rows = useMemo(() => {
    const counts = new Map<string, { count: number; failed: number; sample: string }>();
    for (const activity of view.activities) {
      for (const event of activity.events) {
        if (event.type !== 'COMMAND' && event.type !== 'TEST') continue;
        const raw = event.meta?.command || event.target || event.title;
        const family = familyOf(raw);
        const row = counts.get(family) ?? { count: 0, failed: 0, sample: raw };
        row.count += 1;
        if (event.status === 'error') row.failed += 1;
        if (raw.length < row.sample.length) row.sample = raw;
        counts.set(family, row);
      }
    }
    return [...counts.entries()]
      .map(([family, row]) => ({ family, ...row }))
      .sort((a, b) => b.count - a.count || a.family.localeCompare(b.family))
      .slice(0, 24);
  }, [view]);

  const max = Math.max(1, ...rows.map((row) => row.count));

  if (!rows.length) {
    return <p className="text-sm text-ink-faint">No shell/test commands in this session.</p>;
  }

  return (
    <div>
      <p className="mb-4 text-[12.5px] text-ink-mid">Top command families (Pareto-style)</p>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.family} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3">
            <span className="truncate font-mono text-[12px] text-ink" title={row.sample}>
              {row.family}
            </span>
            <div className="h-3 overflow-hidden rounded-sm bg-sunken">
              <div
                className={cx('h-full', row.failed ? TONE.alert.fill : TONE.change.fill)}
                style={{ width: `${(row.count / max) * 100}%` }}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-ink-faint">
              {row.count}
              {row.failed ? (
                <span className={cx('ml-1.5', TONE.alert.text)}>{row.failed}×</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[11px] text-ink-faint">
        Sample: {shortCommand(rows[0]!.sample, 90)}
      </p>
    </div>
  );
}

function familyOf(command: string): string {
  const trimmed = command.trim();
  if (!trimmed) return '(empty)';
  const token = trimmed.split(/\s+/)[0] ?? trimmed;
  if (token.includes('/')) return token.split('/').pop() || token;
  return token.length > 24 ? `${token.slice(0, 22)}…` : token;
}

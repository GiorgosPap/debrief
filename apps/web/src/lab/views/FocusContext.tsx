import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { basename, plural } from '@debrief/core';
import { collectWrites } from '../data.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

/**
 * Focus + context (Furnas fisheye).
 *
 * The ranked file list expands around the focal row and compresses the rest —
 * so a 3000-file set stays navigable without losing global position.
 */
export function FocusContext({ views }: { views: SessionView[] }) {
  const rows = useMemo(() => {
    const writes = collectWrites(views);
    const map = new Map<string, { path: string; writes: number; churn: number; agents: Set<string> }>();
    for (const hit of writes) {
      const row = map.get(hit.path) ?? {
        path: hit.path,
        writes: 0,
        churn: 0,
        agents: new Set<string>(),
      };
      row.writes += 1;
      row.churn += hit.added + hit.removed;
      row.agents.add(hit.sessionId);
      map.set(hit.path, row);
    }
    return [...map.values()]
      .map((row) => ({
        ...row,
        score: row.churn + row.writes * 4,
        agents: row.agents.size,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 120);
  }, [views]);

  const [focus, setFocus] = useState(0);
  const max = rows[0]?.score ?? 1;

  if (!rows.length) {
    return <p className="text-sm text-ink-faint">No files to focus.</p>;
  }

  return (
    <div>
      <p className="mb-3 max-w-2xl text-[13px] text-ink-mid">
        Fisheye list: the focused band is readable; distant rows shrink to ticks
        so you keep your place in a long ranking. Arrow keys or click to move focus.
      </p>
      <div
        className="border border-line bg-panel py-2"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setFocus((value) => Math.min(rows.length - 1, value + 1));
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setFocus((value) => Math.max(0, value - 1));
          }
        }}
      >
        <ul>
          {rows.map((row, index) => {
            const dist = Math.abs(index - focus);
            const level = dist === 0 ? 0 : dist === 1 ? 1 : dist <= 3 ? 2 : dist <= 8 ? 3 : 4;
            const heights = [40, 28, 18, 10, 3];
            const fontSizes = [13, 12, 11, 10, 0];
            const h = heights[level]!;
            const font = fontSizes[level]!;
            const show = level < 4;
            return (
              <li key={row.path}>
                <button
                  type="button"
                  onClick={() => setFocus(index)}
                  className={cx(
                    'flex w-full items-center gap-2 px-3 text-left transition-all',
                    level === 0 && 'bg-[color-mix(in_srgb,var(--color-mark)_10%,transparent)]',
                  )}
                  style={{ height: h }}
                  title={row.path}
                >
                  {show ? (
                    <>
                      <span
                        className="w-10 shrink-0 font-mono tabular-nums text-ink-faint"
                        style={{ fontSize: Math.max(font - 1, 9) }}
                      >
                        {index + 1}
                      </span>
                      <span
                        className={cx(
                          'min-w-0 flex-1 truncate font-mono',
                          level === 0 ? 'text-ink' : 'text-ink-mid',
                        )}
                        style={{ fontSize: font }}
                      >
                        {level <= 1 ? row.path : basename(row.path)}
                      </span>
                      {level <= 1 ? (
                        <span className="shrink-0 font-mono text-[10px] text-ink-faint">
                          {plural(row.writes, 'w')} · Δ{row.churn}
                        </span>
                      ) : null}
                      <span className="w-16 shrink-0">
                        <span className="flex h-1 overflow-hidden rounded-sm bg-sunken">
                          <span
                            className={cx('h-full', TONE.change.fill)}
                            style={{ width: `${(row.score / max) * 100}%` }}
                          />
                        </span>
                      </span>
                    </>
                  ) : (
                    <span className="w-full">
                      <span
                        className={cx('block h-px', TONE.change.fill)}
                        style={{ width: `${(row.score / max) * 100}%`, opacity: 0.35 }}
                      />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="mt-2 text-[11px] text-ink-faint">
        Showing top {rows.length} by refactor score · focus #{focus + 1}
      </p>
    </div>
  );
}

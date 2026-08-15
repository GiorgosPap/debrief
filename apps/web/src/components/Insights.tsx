import { useState } from 'react';
import type { FileStat, Issue } from '@debrief/core';
import { basename, dirname } from '@debrief/core';
import { TONE } from '../kinds.js';
import { Empty, FOCUS_RING, Panel, cx } from './ui.js';

const VISIBLE_FILES = 8;

/**
 * Which files carry the change. Ranked by edits first, then reads, so the
 * top of the list is where a reviewer should start.
 */
export function FileHeatmap({ files }: { files: FileStat[] }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? files : files.slice(0, VISIBLE_FILES);
  const max = files[0]?.importance ?? 1;

  return (
    <Panel
      title="Where to look"
      action={
        files.length > VISIBLE_FILES ? (
          <button
            type="button"
            onClick={() => setShowAll((value) => !value)}
            className={cx('rounded text-2xs text-ink-soft transition-colors hover:text-ink-body', FOCUS_RING)}
          >
            {showAll ? 'Show less' : `All ${files.length}`}
          </button>
        ) : null
      }
    >
      {files.length === 0 ? (
        <Empty title="No files were touched." />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((file) => (
            <li key={file.path}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-baseline text-sm" title={file.path}>
                  {/* The filename is the point, so the directory gives way first. */}
                  <span className="truncate text-ink-faint">{shortDir(file.path)}</span>
                  <span className="shrink-0 text-ink-body">{basename(file.path)}</span>
                </span>
                <span className="shrink-0 font-mono text-3xs text-ink-faint">
                  {file.edits ? `${file.edits}e` : ''}
                  {file.edits && file.reads ? ' · ' : ''}
                  {file.reads ? `${file.reads}r` : ''}
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-line">
                {/* Length already carries the ranking, so colour only has to
                    separate "this changed" from "this was consulted". */}
                <div
                  className={cx('h-full rounded-full', file.edits ? TONE.change.fill : 'bg-line-strong')}
                  style={{ width: `${Math.max((file.importance / max) * 100, 4)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Keeps the innermost folders, which locate a file far better than the outermost. */
function shortDir(path: string, max = 22): string {
  const dir = dirname(path);
  if (!dir) return '';
  if (dir.length <= max) return `${dir}/`;

  const segments = dir.split('/');
  const kept: string[] = [];
  let length = 0;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index]!;
    if (length + segment.length + 1 > max) break;
    kept.unshift(segment);
    length += segment.length + 1;
  }
  return kept.length ? `…/${kept.join('/')}/` : '…/';
}

export function IssuesPanel({ issues }: { issues: Issue[] }) {
  const open = issues.filter((issue) => !issue.resolved);
  const fixed = issues.filter((issue) => issue.resolved);

  return (
    <Panel title="What went wrong">
      {issues.length === 0 ? (
        <Empty title="Nothing failed." />
      ) : (
        <ul className="space-y-2.5">
          {[...open, ...fixed].map((issue) => (
            <li key={issue.id} className="flex items-start gap-2.5">
              <span
                className={cx(
                  'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                  issue.resolved ? 'bg-line-strong' : TONE.alert.fill,
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm text-ink-body">{issue.title}</span>
                  <span
                    className={cx(
                      'shrink-0 text-3xs font-medium uppercase tracking-[0.08em]',
                      issue.resolved ? 'text-ink-faint' : TONE.alert.text,
                    )}
                  >
                    {issue.resolved ? 'fixed' : 'open'}
                  </span>
                </div>
                {issue.detail ? (
                  <p className="mt-0.5 line-clamp-2 text-2xs leading-relaxed text-ink-soft">
                    {issue.detail}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { plural } from '@debrief/core';
import { collectWrites } from '../data.js';
import { cx } from '../../components/ui.js';

export function ChangeStream({ views }: { views: SessionView[] }) {
  const [project, setProject] = useState<string | 'all'>('all');
  const projects = useMemo(
    () => [...new Set(views.map((view) => view.meta.project))].sort(),
    [views],
  );

  const hits = useMemo(() => {
    const all = collectWrites(views);
    const filtered = project === 'all' ? all : all.filter((hit) => hit.project === project);
    return filtered.slice(-200).reverse();
  }, [views, project]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FilterChip label="All" active={project === 'all'} onClick={() => setProject('all')} />
        {projects.map((name) => (
          <FilterChip
            key={name}
            label={name}
            active={project === name}
            onClick={() => setProject(name)}
          />
        ))}
        <span className="ml-auto text-[11px] text-ink-faint">
          showing {hits.length} latest writes
        </span>
      </div>

      {hits.length === 0 ? (
        <p className="text-sm text-ink-faint">No WRITE events in these sessions.</p>
      ) : (
        <ol className="divide-y divide-line border border-line bg-panel">
          {hits.map((hit, index) => (
            <li
              key={`${hit.sessionId}-${hit.path}-${hit.ms}-${index}`}
              className="grid grid-cols-[5.5rem_7rem_1fr_auto] items-baseline gap-3 px-3 py-1.5 text-[12px]"
            >
              <span className="font-mono tabular-nums text-ink-faint">
                {new Date(hit.ms).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              <span className="truncate font-mono text-[11px] text-ink-mid" title={hit.title}>
                {hit.project}
              </span>
              <span className="min-w-0 truncate font-mono text-ink" title={hit.path}>
                {hit.path}
              </span>
              <span className="shrink-0 font-mono tabular-nums text-ink-faint">
                {hit.added || hit.removed
                  ? `+${hit.added}/−${hit.removed}`
                  : plural(1, 'write')}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'border px-2.5 py-1 text-[11.5px] transition-colors',
        active
          ? 'border-[color-mix(in_srgb,var(--color-mark)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mark)_10%,var(--color-panel))] text-ink'
          : 'border-line bg-panel text-ink-faint hover:text-ink-mid',
      )}
    >
      {label}
    </button>
  );
}

import { useMemo, useState, type ReactNode } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration, plural } from '@debrief/core';
import { layoutTreemap } from '../../components/map/treemap.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';
import {
  buildIndex,
  buildTimeBuckets,
  filterFailures,
  filterWrites,
  icicleLevels,
  mosaicAt,
  summarizeScope,
  zoomAround,
} from './model.js';
import type { FailureEvent, MosaicItem, WriteEvent } from './model.js';

const MAP_W = 640;
const MAP_H = 320;

type Selection =
  | { type: 'folder'; path: string }
  | { type: 'file'; path: string }
  | { type: 'failure'; id: string }
  | { type: 'other' }
  | null;

/**
 * Linked investigation cockpit for large refactors and failure forensics.
 *
 * Mentally: never open 3000 file rows. Start at folders → brush time →
 * drill → pin a failure → every panel follows. Splunk dashboard + icicle
 * + treemap, wired with one brush and one selection.
 */
export function Investigation({ views }: { views: SessionView[] }) {
  const projects = useMemo(
    () => [...new Set(views.map((view) => view.meta.project))].sort(),
    [views],
  );
  const [project, setProject] = useState<string | 'all'>('all');
  const [folder, setFolder] = useState('');
  const [brush, setBrush] = useState<[number, number] | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [showOther, setShowOther] = useState(false);

  const index = useMemo(
    () => buildIndex(views, project === 'all' ? undefined : project),
    [views, project],
  );

  const writes = useMemo(
    () => filterWrites(index, brush, folder),
    [index, brush, folder],
  );
  const failures = useMemo(
    () => filterFailures(index, brush, folder),
    [index, brush, folder],
  );
  const scope = useMemo(() => summarizeScope(writes, failures), [writes, failures]);
  const buckets = useMemo(() => buildTimeBuckets(index), [index]);
  const mosaic = useMemo(
    () => mosaicAt(writes, failures, folder, showOther ? 80 : 36),
    [writes, failures, folder, showOther],
  );
  const tiles = useMemo(() => layoutTreemap(mosaic, MAP_W, MAP_H), [mosaic]);
  const icicle = useMemo(() => icicleLevels(writes, folder, 3), [writes, folder]);

  const activeFailure = selection?.type === 'failure'
    ? failures.find((f) => f.id === selection.id) ?? index.failures.find((f) => f.id === selection.id)
    : undefined;
  const activeFile =
    selection?.type === 'file'
      ? selection.path
      : activeFailure?.relatedPaths[0];

  const crumbs = folder ? folder.split('/') : [];

  const jumpFailure = (failure: FailureEvent) => {
    setSelection({ type: 'failure', id: failure.id });
    setBrush(zoomAround(failure.ms, index.tMin, index.tMax));
    if (failure.relatedPaths[0]) {
      const parts = failure.relatedPaths[0].split('/');
      if (parts.length > 1) setFolder(parts.slice(0, Math.min(2, parts.length - 1)).join('/'));
    }
  };

  const drill = (item: MosaicItem) => {
    if (item.kind === 'folder') {
      setFolder(item.target);
      setSelection({ type: 'folder', path: item.target });
      setShowOther(false);
    } else if (item.kind === 'file') {
      setSelection({ type: 'file', path: item.target });
    } else {
      setShowOther(true);
      setSelection({ type: 'other' });
    }
  };

  return (
    <div className="-mx-6 -my-5 min-h-full">
      {/* How to use — keep it scannable; this is the playbook for 3000 files */}
      <div className="border-b border-line bg-panel px-6 py-3">
        <ol className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink-mid">
          <Step n="1">Pick project</Step>
          <Step n="2">Brush the busy time (or click a failure)</Step>
          <Step n="3">Drill folders in the mosaic — never list 3000 files</Step>
          <Step n="4">Inspector shows the turn / related paths</Step>
        </ol>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-2.5">
        <Chip active={project === 'all'} onClick={() => { setProject('all'); setFolder(''); setBrush(null); }}>
          All projects
        </Chip>
        {projects.map((name) => (
          <Chip
            key={name}
            active={project === name}
            onClick={() => {
              setProject(name);
              setFolder('');
              setBrush(null);
              setSelection(null);
            }}
          >
            {name}
          </Chip>
        ))}
        <span className="ml-auto font-mono text-[11px] tabular-nums text-ink-faint">
          {plural(scope.files, 'file')} · {plural(scope.writes, 'write')} · Δ{scope.churn}
          {scope.agents > 1 ? ` · ${scope.agents} agents` : ''}
          {scope.openFailures ? (
            <span className={cx('ml-2', TONE.alert.text)}>{scope.openFailures} problems</span>
          ) : null}
          {brush ? (
            <button
              type="button"
              className="ml-3 text-ink-mid underline-offset-2 hover:underline"
              onClick={() => setBrush(null)}
            >
              clear time brush
            </button>
          ) : null}
        </span>
      </div>

      {/* Linked time brush — selecting buckets filters every panel */}
      <section className="border-b border-line px-6 py-3">
        <PanelTitle>Time · click a bucket to zoom · shift-click to expand brush</PanelTitle>
        <TimeBrush
          buckets={buckets}
          tMin={index.tMin}
          tMax={index.tMax}
          brush={brush}
          onBrush={setBrush}
          failureMarks={index.failures.map((f) => f.ms)}
        />
      </section>

      <div className="grid gap-0 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {/* Breadcrumb drill path */}
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-6 py-2 text-[12px]">
            <button
              type="button"
              className={cx('font-mono', folder ? 'text-ink-mid hover:text-ink' : 'font-semibold text-ink')}
              onClick={() => {
                setFolder('');
                setSelection(null);
                setShowOther(false);
              }}
            >
              /
            </button>
            {crumbs.map((part, i) => {
              const path = crumbs.slice(0, i + 1).join('/');
              const last = i === crumbs.length - 1;
              return (
                <span key={path} className="flex items-center gap-1">
                  <span className="text-ink-faint">/</span>
                  <button
                    type="button"
                    className={cx('font-mono', last ? 'font-semibold text-ink' : 'text-ink-mid hover:text-ink')}
                    onClick={() => {
                      setFolder(path);
                      setSelection({ type: 'folder', path });
                      setShowOther(false);
                    }}
                  >
                    {part}
                  </button>
                </span>
              );
            })}
            <span className="ml-2 text-ink-faint">
              {plural(scope.files, 'file')} in scope
            </span>
          </div>

          {/* Icicle — hierarchical overview before committing to a tile */}
          {icicle.length > 0 ? (
            <section className="border-b border-line px-6 py-3">
              <PanelTitle>Folder icicle · click a segment to drill</PanelTitle>
              <Icicle
                levels={icicle}
                onSelect={(key) => {
                  setFolder(key);
                  setSelection({ type: 'folder', path: key });
                  setShowOther(false);
                }}
              />
            </section>
          ) : null}

          {/* Treemap mosaic at current depth */}
          <section className="px-6 py-4">
            <PanelTitle>
              Mosaic at this level · folders open on click · rose = failures nearby
            </PanelTitle>
            {tiles.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-faint">
                Nothing in this time × folder slice. Clear the brush or go up a level.
              </p>
            ) : (
              <div className="border border-line bg-panel p-1.5">
                <svg
                  viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                  className="h-auto w-full"
                  role="img"
                  aria-label="Drillable mosaic"
                >
                  {tiles.map((tile) => {
                    const gap = 1.2;
                    const x = tile.x + gap;
                    const y = tile.y + gap;
                    const w = Math.max(tile.w - gap * 2, 0);
                    const h = Math.max(tile.h - gap * 2, 0);
                    const item = tile.item;
                    const selected =
                      (selection?.type === 'folder' && selection.path === item.target) ||
                      (selection?.type === 'file' && selection.path === item.target);
                    const hot = item.failures > 0;
                    return (
                      <g
                        key={item.id}
                        className="cursor-pointer"
                        onClick={() => drill(item)}
                      >
                        <title>
                          {item.label}
                          {item.kind === 'folder' ? ` · ${item.files} files` : ''}
                          {` · ${item.writes} writes · Δ${item.churn}`}
                          {item.failures ? ` · ${item.failures} failures` : ''}
                        </title>
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          className={cx(
                            hot
                              ? 'fill-rose-500 dark:fill-rose-400'
                              : item.kind === 'folder'
                                ? 'fill-[var(--color-mark)]'
                                : item.kind === 'other'
                                  ? 'fill-[var(--color-ink-faint)]'
                                  : 'fill-[color-mix(in_srgb,var(--color-mark)_70%,var(--color-ink))]',
                            selected && 'stroke-ink stroke-[2.5]',
                          )}
                          opacity={item.kind === 'other' ? 0.45 : 0.75}
                        />
                        {w > 48 && h > 26 ? (
                          <>
                            <text
                              x={x + 5}
                              y={y + 14}
                              className="fill-white text-[10px] font-medium"
                              style={{ fontFamily: 'var(--font-mono)' }}
                            >
                              {truncate(item.label, w / 7)}
                            </text>
                            {h > 40 ? (
                              <text
                                x={x + 5}
                                y={y + 28}
                                className="fill-white/75 text-[9px]"
                                style={{ fontFamily: 'var(--font-mono)' }}
                              >
                                {item.kind === 'folder'
                                  ? `${item.files}f · ${item.writes}w`
                                  : `${item.writes}w · Δ${item.churn}`}
                              </text>
                            ) : null}
                          </>
                        ) : null}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {/* Linked stream for current slice */}
            <section className="mt-5">
              <PanelTitle>Write stream in scope (latest 80)</PanelTitle>
              <WriteStream writes={writes} highlight={activeFile} onPickFile={(path) => setSelection({ type: 'file', path })} />
            </section>
          </section>
        </div>

        {/* Right rail: failures + inspector — the forensic column */}
        <aside className="border-t border-line xl:border-t-0 xl:border-l">
          <section className="border-b border-line px-4 py-3">
            <PanelTitle>Failure spine</PanelTitle>
            <FailureSpine
              failures={failures.length ? failures : index.failures.slice(0, 40)}
              scoped={Boolean(brush || folder)}
              activeId={selection?.type === 'failure' ? selection.id : undefined}
              onPick={jumpFailure}
            />
          </section>
          <section className="px-4 py-3">
            <PanelTitle>Inspector</PanelTitle>
            <Inspector
              selection={selection}
              failure={activeFailure}
              file={activeFile}
              writes={writes}
              views={index.views}
              onOpenFolder={(path) => {
                setFolder(path);
                setSelection({ type: 'folder', path });
              }}
            />
          </section>
          <section className="border-t border-line px-4 py-3">
            <PanelTitle>Agents in scope</PanelTitle>
            <AgentList writes={writes} views={index.views} />
          </section>
        </aside>
      </div>
    </div>
  );
}

function Step({ n, children }: { n: string; children: ReactNode }) {
  return (
    <li className="inline-flex items-baseline gap-1.5">
      <span className="font-mono text-[10px] text-ink-faint">{n}</span>
      <span>{children}</span>
    </li>
  );
}

function PanelTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-ink-faint">
      {children}
    </h3>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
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
      {children}
    </button>
  );
}

function TimeBrush({
  buckets,
  tMin,
  tMax,
  brush,
  onBrush,
  failureMarks,
}: {
  buckets: { index: number; start: number; end: number; writes: number; failures: number }[];
  tMin: number;
  tMax: number;
  brush: [number, number] | null;
  onBrush: (next: [number, number] | null) => void;
  failureMarks: number[];
}) {
  const max = Math.max(1, ...buckets.map((b) => b.writes));
  const span = Math.max(tMax - tMin, 1);

  return (
    <div>
      <div className="relative flex h-16 items-end gap-px">
        {buckets.map((bucket) => {
          const inBrush =
            !brush || (bucket.end >= brush[0] && bucket.start <= brush[1]);
          return (
            <button
              key={bucket.index}
              type="button"
              title={`${new Date(bucket.start).toLocaleString()} · ${bucket.writes} writes · ${bucket.failures} failures`}
              onClick={(event) => {
                if (event.shiftKey && brush) {
                  onBrush([
                    Math.min(brush[0], bucket.start),
                    Math.max(brush[1], bucket.end),
                  ]);
                } else {
                  onBrush([bucket.start, bucket.end]);
                }
              }}
              className={cx(
                'relative min-w-0 flex-1 transition-opacity',
                bucket.failures > 0 ? TONE.alert.fill : TONE.change.fill,
                inBrush ? 'opacity-90' : 'opacity-25',
              )}
              style={{ height: `${Math.max((bucket.writes / max) * 100, bucket.writes ? 6 : 2)}%` }}
            />
          );
        })}
        {failureMarks.map((ms, i) => {
          const left = ((ms - tMin) / span) * 100;
          return (
            <span
              key={`${ms}-${i}`}
              className="pointer-events-none absolute top-0 h-full w-px bg-rose-500/70"
              style={{ left: `${left}%` }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] tabular-nums text-ink-faint">
        <span>{new Date(tMin).toLocaleString()}</span>
        <span>{formatDuration(span)}</span>
        <span>{new Date(tMax).toLocaleString()}</span>
      </div>
    </div>
  );
}

function Icicle({
  levels,
  onSelect,
}: {
  levels: { depth: number; segments: { key: string; label: string; weight: number; failures: number }[] }[];
  onSelect: (key: string) => void;
}) {
  return (
    <div className="space-y-0.5">
      {levels.map((level) => {
        const total = level.segments.reduce((sum, s) => sum + s.weight, 0) || 1;
        return (
          <div key={level.depth} className="flex h-7 gap-px">
            {level.segments.map((segment) => (
              <button
                key={segment.key}
                type="button"
                title={segment.key}
                onClick={() => onSelect(segment.key)}
                className={cx(
                  'min-w-[4px] overflow-hidden px-1 text-left font-mono text-[10px] text-white/90',
                  segment.failures > 0 ? TONE.alert.fill : TONE.change.fill,
                )}
                style={{ flexGrow: segment.weight, flexBasis: 0, opacity: 0.55 + (segment.weight / total) * 0.4 }}
              >
                {segment.weight / total > 0.08 ? truncate(segment.label, 14) : ''}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function FailureSpine({
  failures,
  scoped,
  activeId,
  onPick,
}: {
  failures: FailureEvent[];
  scoped: boolean;
  activeId?: string;
  onPick: (failure: FailureEvent) => void;
}) {
  const list = failures.slice(0, 50);
  if (!list.length) {
    return <p className="text-[12px] text-ink-faint">No failures in this slice.</p>;
  }
  return (
    <div>
      <p className="mb-2 text-[11px] text-ink-faint">
        {scoped ? 'In current brush/folder' : 'All loaded'} · click to zoom time + related files
      </p>
      <ul className="max-h-[280px] space-y-1 overflow-y-auto">
        {list.map((failure) => (
          <li key={failure.id}>
            <button
              type="button"
              onClick={() => onPick(failure)}
              className={cx(
                'w-full border px-2 py-1.5 text-left transition-colors',
                activeId === failure.id
                  ? 'border-rose-500/40 bg-rose-500/[0.07]'
                  : 'border-transparent hover:bg-hover',
                failure.resolved && 'opacity-50',
              )}
            >
              <span className={cx('block text-[12px] font-medium', TONE.alert.text)}>
                {failure.title}
              </span>
              <span className="mt-0.5 block font-mono text-[10px] text-ink-faint">
                {new Date(failure.ms).toLocaleTimeString()} · {failure.project}
                {failure.relatedPaths.length
                  ? ` · ${failure.relatedPaths.length} related`
                  : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Inspector({
  selection,
  failure,
  file,
  writes,
  views,
  onOpenFolder,
}: {
  selection: Selection;
  failure?: FailureEvent;
  file?: string;
  writes: WriteEvent[];
  views: SessionView[];
  onOpenFolder: (path: string) => void;
}) {
  if (failure) {
    const view = views.find((v) => v.meta.id === failure.sessionId);
    const turn = view?.turns.find((t) => t.id === failure.turnId);
    return (
      <div className="space-y-2 text-[12.5px]">
        <p className={cx('font-medium', TONE.alert.text)}>{failure.title}</p>
        {failure.detail ? <p className="text-ink-mid">{failure.detail}</p> : null}
        <p className="font-mono text-[11px] text-ink-faint">
          {new Date(failure.ms).toLocaleString()} · {failure.kind}
          {failure.resolved ? ' · resolved' : ' · open'}
        </p>
        {turn ? (
          <div className="border border-line bg-panel px-2.5 py-2">
            <p className="text-[11px] text-ink-faint">Turn {turn.index + 1}</p>
            <p className="mt-0.5 text-ink-mid">{turn.request || turn.outcome}</p>
            <p className={cx('mt-1 text-[12px]', TONE.alert.text)}>{turn.outcome}</p>
          </div>
        ) : null}
        {failure.relatedPaths.length ? (
          <ul className="space-y-0.5">
            {failure.relatedPaths.slice(0, 12).map((path) => (
              <li key={path}>
                <button
                  type="button"
                  className="font-mono text-[11px] text-ink-mid hover:text-ink"
                  onClick={() => {
                    const parts = path.split('/');
                    if (parts.length > 1) onOpenFolder(parts.slice(0, -1).join('/'));
                  }}
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-faint">No related files recorded.</p>
        )}
      </div>
    );
  }

  if (file) {
    const fileWrites = writes.filter((w) => w.path === file);
    const churn = fileWrites.reduce(
      (acc, w) => ({ added: acc.added + w.added, removed: acc.removed + w.removed }),
      { added: 0, removed: 0 },
    );
    return (
      <div className="space-y-2 text-[12.5px]">
        <p className="break-all font-mono text-ink">{file}</p>
        <p className="text-ink-mid">
          {plural(fileWrites.length, 'write')} in scope ·{' '}
          <span className="font-mono">
            +{churn.added}/−{churn.removed}
          </span>
        </p>
        <ul className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px] text-ink-faint">
          {fileWrites
            .slice(-12)
            .reverse()
            .map((w) => (
              <li key={w.id}>
                {new Date(w.ms).toLocaleTimeString()} · {w.title.slice(0, 28)}
              </li>
            ))}
        </ul>
      </div>
    );
  }

  if (selection?.type === 'folder') {
    return (
      <p className="text-[12.5px] text-ink-mid">
        Folder <span className="font-mono text-ink">{selection.path || '/'}</span> selected.
        Click a file tile or a failure to inspect.
      </p>
    );
  }

  return (
    <p className="text-[12.5px] text-ink-faint">
      Click a mosaic tile, icicle segment, or failure. At 3000 files you review
      neighbourhoods first — drill until the mosaic is human-sized.
    </p>
  );
}

function WriteStream({
  writes,
  highlight,
  onPickFile,
}: {
  writes: WriteEvent[];
  highlight?: string;
  onPickFile: (path: string) => void;
}) {
  const rows = writes.slice(-80).reverse();
  if (!rows.length) {
    return <p className="text-[12px] text-ink-faint">No writes in this slice.</p>;
  }
  return (
    <ol className="max-h-56 divide-y divide-line overflow-y-auto border border-line bg-panel">
      {rows.map((hit) => (
        <li key={`${hit.id}-${hit.ms}`}>
          <button
            type="button"
            onClick={() => onPickFile(hit.path)}
            className={cx(
              'grid w-full grid-cols-[4.5rem_1fr_auto] gap-2 px-2.5 py-1 text-left text-[11.5px]',
              highlight === hit.path ? 'bg-[color-mix(in_srgb,var(--color-mark)_10%,transparent)]' : 'hover:bg-hover',
            )}
          >
            <span className="font-mono tabular-nums text-ink-faint">
              {new Date(hit.ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            <span className="truncate font-mono text-ink" title={hit.path}>
              {hit.path}
            </span>
            <span className="font-mono tabular-nums text-ink-faint">
              +{hit.added}/−{hit.removed}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function AgentList({ writes, views }: { writes: WriteEvent[]; views: SessionView[] }) {
  const counts = new Map<string, number>();
  for (const write of writes) counts.set(write.sessionId, (counts.get(write.sessionId) ?? 0) + 1);
  const rows = [...counts.entries()]
    .map(([id, n]) => ({
      id,
      n,
      meta: views.find((v) => v.meta.id === id)?.meta,
    }))
    .sort((a, b) => b.n - a.n);

  if (!rows.length) {
    return <p className="text-[12px] text-ink-faint">No agents wrote in this slice.</p>;
  }

  return (
    <ul className="space-y-1.5">
      {rows.map((row) => (
        <li key={row.id} className="flex items-baseline justify-between gap-2 text-[12px]">
          <span className="min-w-0 truncate text-ink-mid">
            <span className="font-mono text-[11px] text-ink-faint">{row.meta?.project}</span>
            <span className="ml-1.5 truncate">{row.meta?.title ?? row.id.slice(0, 8)}</span>
          </span>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-faint">{row.n}</span>
        </li>
      ))}
    </ul>
  );
}

function truncate(text: string, max: number): string {
  if (max < 4) return '';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(max - 1, 1))}…`;
}

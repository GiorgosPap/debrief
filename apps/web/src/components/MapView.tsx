import { useMemo, useState } from 'react';
import type { FileStat, SessionView } from '@debrief/core';
import { basename, isSensitive, plural } from '@debrief/core';
import { TONE } from '../kinds.js';
import { useFlow } from '../store.js';
import { cx, Empty } from './ui.js';
import { clusterKey, folderLabel } from './map/folders.js';
import { layoutTreemap } from './map/treemap.js';
import { TurnHeatmap } from './map/TurnHeatmap.js';

type FileKind = 'edit' | 'read' | 'sensitive';

interface MapFile {
  id: string;
  path: string;
  name: string;
  folder: string;
  weight: number;
  kind: FileKind;
  edits: number;
  reads: number;
  added: number;
  removed: number;
  importance: number;
}

interface FolderCluster {
  id: string;
  label: string;
  files: MapFile[];
  edits: number;
  reads: number;
  churn: number;
}

const TREEMAP_W = 720;
const TREEMAP_H = 340;
/** Default: top tiles by weight + every sensitive edit. Rest folds behind expand. */
const FISHEYE_LIMIT = 14;

/**
 * Blast-radius view: where the session landed in the tree.
 *
 * Fifty file names are unreadable; a treemap sized by work and tinted by kind
 * is not. Folder clusters above it answer "which neighbourhood?" before you
 * commit to a single path. The turn×folder matrix below answers "when".
 */
export function MapView({ view }: { view: SessionView }) {
  const setLens = useFlow((state) => state.setLens);
  const openTurn = useFlow((state) => state.openTurn);
  const files = useMemo(() => buildMapFiles(view), [view]);
  const clusters = useMemo(() => clusterFolders(files), [files]);
  const [folder, setFolder] = useState<string | 'all'>('all');
  const [selected, setSelected] = useState<string>();
  const [showAll, setShowAll] = useState(false);

  const scoped = folder === 'all' ? files : files.filter((file) => file.folder === folder);
  const { visible, hidden } = useMemo(() => fisheye(scoped, showAll), [scoped, showAll]);
  const tiles = useMemo(() => layoutTreemap(visible, TREEMAP_W, TREEMAP_H), [visible]);

  if (!files.length) {
    return (
      <div className="mx-auto max-w-[860px] px-8 py-16">
        <Empty title="No files were touched." hint="Read-only chats have nothing to map." />
      </div>
    );
  }

  const active = selected ? files.find((file) => file.path === selected) : undefined;
  const edited = files.filter((file) => file.edits > 0).length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[860px] px-8 pt-5 pb-20">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <p className="text-[13px] text-ink-mid">
            <span className="font-medium text-ink">{plural(files.length, 'file')}</span>
            {edited ? (
              <span className="text-ink-faint">
                {' '}
                · <span className={TONE.change.text}>{plural(edited, 'edited')}</span>
              </span>
            ) : null}
            {folder !== 'all' ? (
              <span className="text-ink-faint"> · in {folderLabel(folder)}</span>
            ) : null}
          </p>
          <Legend />
        </div>

        <section className="mb-5">
          <h2 className="mb-2 font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-ink-soft">
            Folders
          </h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <ClusterChip
              label="All"
              count={files.length}
              edits={edited}
              active={folder === 'all'}
              onClick={() => {
                setFolder('all');
                setShowAll(false);
              }}
            />
            {clusters.map((cluster) => (
              <ClusterChip
                key={cluster.id}
                label={folderLabel(cluster.label)}
                count={cluster.files.length}
                edits={cluster.edits}
                churn={cluster.churn}
                active={folder === cluster.id}
                onClick={() => {
                  setFolder(cluster.id);
                  setShowAll(false);
                }}
              />
            ))}
          </div>
        </section>

        <section className="border border-line bg-panel p-2">
          <svg
            viewBox={`0 0 ${TREEMAP_W} ${TREEMAP_H}`}
            className="h-auto w-full"
            role="img"
            aria-label="File treemap"
          >
            {tiles.map((tile) => {
              const gap = 1.5;
              const x = tile.x + gap;
              const y = tile.y + gap;
              const w = Math.max(tile.w - gap * 2, 0);
              const h = Math.max(tile.h - gap * 2, 0);
              const file = tile.item;
              const isSelected = selected === file.path;
              const showLabel = w > 56 && h > 28;

              return (
                <g
                  key={file.id}
                  className="cursor-pointer"
                  onClick={() => setSelected(file.path === selected ? undefined : file.path)}
                >
                  <title>
                    {file.path}
                    {file.edits ? ` · ${file.edits}e` : ''}
                    {file.reads ? ` · ${file.reads}r` : ''}
                    {file.added || file.removed ? ` · +${file.added}/−${file.removed}` : ''}
                  </title>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    className={cx(fillOf(file.kind), isSelected && 'stroke-ink stroke-[2]')}
                    stroke={isSelected ? undefined : 'var(--color-panel)'}
                    strokeWidth={isSelected ? undefined : 1}
                  />
                  {showLabel ? (
                    <>
                      <text
                        x={x + 6}
                        y={y + 16}
                        className="fill-white text-[11px] font-medium"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {truncateLabel(file.name, w / 7)}
                      </text>
                      {h > 42 ? (
                        <text
                          x={x + 6}
                          y={y + 30}
                          className="fill-white/75 text-[10px]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {file.edits ? `${file.edits}e` : `${file.reads}r`}
                          {file.added || file.removed ? ` +${file.added}/−${file.removed}` : ''}
                        </text>
                      ) : null}
                    </>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </section>

        {hidden > 0 || showAll ? (
          <div className="mt-2 flex items-center justify-between text-[12px]">
            <p className="text-ink-faint">
              {showAll
                ? `Showing all ${plural(scoped.length, 'file')}`
                : `Top ${visible.length} by work · ${plural(hidden, 'file')} folded`}
            </p>
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="text-ink-mid transition-colors hover:text-ink"
            >
              {showAll ? 'Show less' : `Show +${hidden}`}
            </button>
          </div>
        ) : null}

        {active ? (
          <SelectedFile file={active} />
        ) : (
          <p className="mt-3 text-[12px] text-ink-faint">
            Click a tile for the path. Size is how much work landed there.
          </p>
        )}

        <TurnHeatmap
          view={view}
          folderFilter={folder === 'all' ? undefined : folder}
          onSelectTurn={(turnId) => {
            openTurn(turnId);
            setLens('story');
            // Story mounts after the lens switch.
            window.setTimeout(() => {
              document.getElementById(turnId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);
          }}
        />
      </div>
    </div>
  );
}

function fisheye(files: MapFile[], showAll: boolean): { visible: MapFile[]; hidden: number } {
  if (showAll || files.length <= FISHEYE_LIMIT) {
    return { visible: files, hidden: 0 };
  }

  const must = files.filter((file) => file.kind === 'sensitive' || file.importance >= 8);
  const rest = files.filter((file) => !must.includes(file));
  const room = Math.max(FISHEYE_LIMIT - must.length, 4);
  const visible = [...must, ...rest.slice(0, room)].sort(
    (a, b) => b.weight - a.weight || a.path.localeCompare(b.path),
  );
  return { visible, hidden: files.length - visible.length };
}

function ClusterChip({
  label,
  count,
  edits,
  churn,
  active,
  onClick,
}: {
  label: string;
  count: number;
  edits: number;
  churn?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'min-w-[7.5rem] shrink-0 border px-3 py-2 text-left transition-colors',
        active
          ? 'border-[color-mix(in_srgb,var(--color-mark)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mark)_10%,var(--color-panel))]'
          : 'border-line bg-panel hover:bg-hover',
      )}
    >
      <span className="block truncate font-mono text-[12px] text-ink">{label}</span>
      <span className="mt-0.5 block text-[11px] text-ink-faint">
        {plural(count, 'file')}
        {edits ? <span className={cx('ml-1.5', TONE.change.text)}>{edits}e</span> : null}
        {churn ? <span className="ml-1.5 tabular-nums">Δ{churn}</span> : null}
      </span>
      <span className="mt-1.5 flex h-1 gap-px">
        <span
          className={cx('h-full', edits ? TONE.change.fill : 'bg-line-strong')}
          style={{ width: `${Math.max(Math.min((edits / Math.max(count, 1)) * 100, 100), 8)}%` }}
        />
      </span>
    </button>
  );
}

function SelectedFile({ file }: { file: MapFile }) {
  return (
    <div className="mt-3 border border-line bg-panel px-3.5 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="min-w-0 font-mono text-[12.5px] text-ink">
          <span className="text-ink-faint">{file.folder ? `${file.folder}/` : ''}</span>
          {file.name}
        </p>
        <span className={cx('text-[11px] font-medium', kindText(file.kind))}>{kindLabel(file.kind)}</span>
      </div>
      <p className="mt-1 text-[12px] text-ink-mid">
        {file.edits ? `${plural(file.edits, 'edit')} · ` : null}
        {file.reads ? `${plural(file.reads, 'read')} · ` : null}
        {file.added || file.removed ? (
          <span className="font-mono tabular-nums">
            +{file.added}/−{file.removed}
          </span>
        ) : (
          <span className="text-ink-faint">no line churn recorded</span>
        )}
      </p>
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex items-center gap-3 text-[11px] text-ink-faint">
      <li className="flex items-center gap-1.5">
        <span className={cx('h-2 w-2', TONE.change.fill)} /> edited
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-2 w-2 bg-ink-faint" /> read
      </li>
      <li className="flex items-center gap-1.5">
        <span className={cx('h-2 w-2', TONE.alert.fill)} /> sensitive
      </li>
    </ul>
  );
}

function buildMapFiles(view: SessionView): MapFile[] {
  const churn = churnByPath(view);

  return view.files
    .map((stat) => {
      const lines = churn.get(stat.path) ?? { added: 0, removed: 0 };
      const kind = kindOf(stat);
      const weight = Math.max(
        stat.edits * 8 +
          lines.added +
          lines.removed +
          stat.reads +
          stat.mentions +
          (stat.edits ? 4 : 1),
        1,
      );
      const folder = clusterKey(stat.path);
      return {
        id: stat.path,
        path: stat.path,
        name: basename(stat.path),
        folder,
        weight,
        kind,
        edits: stat.edits,
        reads: stat.reads,
        added: lines.added,
        removed: lines.removed,
        importance: stat.importance,
      };
    })
    .sort((a, b) => b.weight - a.weight || a.path.localeCompare(b.path));
}

function clusterFolders(files: MapFile[]): FolderCluster[] {
  const groups = new Map<string, MapFile[]>();
  for (const file of files) {
    const bucket = groups.get(file.folder) ?? [];
    bucket.push(file);
    groups.set(file.folder, bucket);
  }

  return [...groups.entries()]
    .map(([id, members]) => ({
      id,
      label: id,
      files: members,
      edits: members.reduce((sum, file) => sum + file.edits, 0),
      reads: members.reduce((sum, file) => sum + file.reads, 0),
      churn: members.reduce((sum, file) => sum + file.added + file.removed, 0),
    }))
    .sort(
      (a, b) =>
        b.edits - a.edits ||
        b.churn - a.churn ||
        b.files.length - a.files.length ||
        a.label.localeCompare(b.label),
    );
}

function churnByPath(view: SessionView): Map<string, { added: number; removed: number }> {
  const map = new Map<string, { added: number; removed: number }>();
  for (const activity of view.activities) {
    for (const event of activity.events) {
      const path = event.meta?.filePath;
      if (!path || event.type !== 'WRITE') continue;
      const current = map.get(path) ?? { added: 0, removed: 0 };
      current.added += event.meta?.added ?? 0;
      current.removed += event.meta?.removed ?? 0;
      map.set(path, current);
    }
  }
  return map;
}

function kindOf(stat: FileStat): FileKind {
  if (stat.edits > 0 && isSensitive(stat.path)) return 'sensitive';
  if (stat.edits > 0) return 'edit';
  return 'read';
}

function fillOf(kind: FileKind): string {
  if (kind === 'sensitive') return 'fill-rose-500 dark:fill-rose-400';
  if (kind === 'edit') return 'fill-[var(--color-mark)]';
  return 'fill-[color-mix(in_srgb,var(--color-ink-faint)_85%,transparent)]';
}

function kindLabel(kind: FileKind): string {
  if (kind === 'sensitive') return 'sensitive edit';
  if (kind === 'edit') return 'edited';
  return 'read only';
}

function kindText(kind: FileKind): string {
  if (kind === 'sensitive') return TONE.alert.text;
  if (kind === 'edit') return TONE.change.text;
  return 'text-ink-faint';
}

function truncateLabel(text: string, max: number): string {
  if (max < 4) return '';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(max - 1, 1))}…`;
}

import { useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { plural } from '@debrief/core';
import { collectWrites, sessionColor } from '../data.js';
import { buildTraceTree } from '../tree.js';
import type { TreeNode } from '../tree.js';
import { layoutTreemap } from '../../components/map/treemap.js';
import { cx } from '../../components/ui.js';

type Stage = 'scan' | 'focus' | 'inspect';

/**
 * Conversion funnel for human review (Shneiderman mantra as a product flow).
 *
 * SCAN  — overview: where did work land?
 * FOCUS — zoom & filter: one neighbourhood + mosaic
 * INSPECT — details on demand: one path’s writes
 */
export function ScanFunnel({ views }: { views: SessionView[] }) {
  const [stage, setStage] = useState<Stage>('scan');
  const [project, setProject] = useState<string>();
  const [folder, setFolder] = useState<string>();
  const [file, setFile] = useState<string>();

  const projects = useMemo(() => rankProjects(views), [views]);
  const tree = useMemo(() => buildTraceTree(views, project), [views, project]);
  const hotFolders = useMemo(() => {
    return flattenFolders(tree.root)
      .filter((node) => node.path && node.path.split('/').length <= 2)
      .sort((a, b) => b.heat - a.heat)
      .slice(0, 10);
  }, [tree]);

  const focusWrites = useMemo(() => {
    const scoped = project ? views.filter((view) => view.meta.project === project) : views;
    const all = collectWrites(scoped);
    if (!folder) return all;
    return all.filter((hit) => hit.path === folder || hit.path.startsWith(`${folder}/`));
  }, [views, project, folder]);

  const mosaic = useMemo(() => {
    const depth = folder ? folder.split('/').filter(Boolean).length : 0;
    const byChild = new Map<string, { id: string; weight: number; files: Set<string>; label: string }>();
    for (const hit of focusWrites) {
      const parts = hit.path.split('/').filter(Boolean);
      const key = parts.slice(0, Math.max(depth + 1, 1)).join('/');
      const row = byChild.get(key) ?? {
        id: key,
        weight: 0,
        files: new Set<string>(),
        label: key.split('/').pop() || key,
      };
      row.weight += 1 + hit.added + hit.removed;
      row.files.add(hit.path);
      byChild.set(key, row);
    }
    const items = [...byChild.values()]
      .map((row) => ({
        id: row.id,
        weight: row.weight,
        files: row.files.size,
        label: row.label,
        sample: [...row.files][0]!,
      }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 28);
    return layoutTreemap(items, 640, 240);
  }, [focusWrites, folder]);

  const fileHits = useMemo(
    () => (file ? focusWrites.filter((hit) => hit.path === file) : []),
    [focusWrites, file],
  );

  const goFocus = (nextProject: string, nextFolder?: string) => {
    setProject(nextProject);
    setFolder(nextFolder);
    setFile(undefined);
    setStage('focus');
  };

  return (
    <div>
      <FunnelChrome
        stage={stage}
        onStage={setStage}
        project={project}
        folder={folder}
        file={file}
      />

      {stage === 'scan' ? (
        <section className="mt-5 space-y-6">
          <p className="max-w-2xl text-[13px] leading-relaxed text-ink-mid">
            Overview first. Answer one question in seconds:{' '}
            <span className="text-ink">where did agents change the most?</span> Then zoom.
          </p>

          <div>
            <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.07em] text-ink-faint">
              Projects by change mass
            </h3>
            <ul className="space-y-2">
              {projects.map((row, index) => (
                <li key={row.name}>
                  <button
                    type="button"
                    onClick={() => goFocus(row.name)}
                    className="grid w-full grid-cols-[8rem_1fr_auto] items-center gap-3 text-left"
                  >
                    <span className="truncate font-mono text-[12px] text-ink">{row.name}</span>
                    <span className="h-3 overflow-hidden rounded-sm bg-sunken">
                      <span
                        className="block h-full"
                        style={{
                          width: `${(row.churn / Math.max(projects[0]!.churn, 1)) * 100}%`,
                          background: sessionColor(index),
                          opacity: 0.85,
                        }}
                      />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-ink-faint">
                      {plural(row.files, 'file')} · Δ{row.churn}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {project ? (
            <div>
              <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.07em] text-ink-faint">
                Hot folders in {project}
              </h3>
              <div className="flex flex-wrap gap-2">
                {hotFolders.map((node) => (
                  <button
                    key={node.path}
                    type="button"
                    onClick={() => goFocus(project, node.path)}
                    className="border border-line bg-panel px-3 py-2 text-left hover:bg-hover"
                  >
                    <span className="block font-mono text-[12px] text-ink">{node.path}</span>
                    <span className="mt-0.5 block text-[11px] text-ink-faint">
                      {plural(node.writes, 'write')} · heat {(node.heat * 100).toFixed(0)}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-ink-faint">Select a project bar to see its hot folders.</p>
          )}
        </section>
      ) : null}

      {stage === 'focus' ? (
        <section className="mt-5 space-y-4">
          <p className="text-[13px] text-ink-mid">
            Zoom & filter — one neighbourhood. Click a tile to inspect.
            {folder ? (
              <button
                type="button"
                className="ml-2 text-ink underline-offset-2 hover:underline"
                onClick={() => setFolder(undefined)}
              >
                clear folder
              </button>
            ) : null}
          </p>
          <p className="font-mono text-[12px] text-ink">
            {project}
            {folder ? ` / ${folder}` : ''}
            <span className="ml-2 text-ink-faint">
              {plural(new Set(focusWrites.map((hit) => hit.path)).size, 'file')} in focus
            </span>
          </p>
          {mosaic.length === 0 ? (
            <p className="text-sm text-ink-faint">No writes in this focus slice.</p>
          ) : (
            <div className="border border-line bg-panel p-1.5">
              <svg viewBox="0 0 640 240" className="h-auto w-full">
                {mosaic.map((tile) => {
                  const x = tile.x + 1;
                  const y = tile.y + 1;
                  const w = Math.max(tile.w - 2, 0);
                  const h = Math.max(tile.h - 2, 0);
                  const multi = tile.item.files > 1;
                  return (
                    <g
                      key={tile.item.id}
                      className="cursor-pointer"
                      onClick={() => {
                        if (multi) {
                          setFolder(tile.item.id);
                        } else {
                          setFile(tile.item.sample);
                          setStage('inspect');
                        }
                      }}
                    >
                      <title>
                        {tile.item.id} · {tile.item.files} files
                      </title>
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        className={
                          multi
                            ? 'fill-[var(--color-mark)]'
                            : 'fill-[color-mix(in_srgb,var(--color-mark)_65%,var(--color-ink))]'
                        }
                        opacity={0.75}
                      />
                      {w > 50 && h > 24 ? (
                        <text
                          x={x + 5}
                          y={y + 15}
                          className="fill-white text-[10px]"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {tile.item.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
          <button
            type="button"
            onClick={() => setStage('scan')}
            className="text-[12px] text-ink-faint hover:text-ink-mid"
          >
            ← Back to scan
          </button>
        </section>
      ) : null}

      {stage === 'inspect' && file ? (
        <section className="mt-5 space-y-4">
          <p className="text-[13px] text-ink-mid">
            Details on demand — one path, every write, which session touched it.
          </p>
          <div className="border border-line bg-panel px-4 py-3">
            <p className="break-all font-mono text-[13px] text-ink">{file}</p>
            <p className="mt-1 text-[12px] text-ink-mid">
              {plural(fileHits.length, 'write')} ·{' '}
              <span className="font-mono">
                +{fileHits.reduce((sum, hit) => sum + hit.added, 0)}/−
                {fileHits.reduce((sum, hit) => sum + hit.removed, 0)}
              </span>
            </p>
          </div>
          <ul className="divide-y divide-line border border-line bg-panel">
            {[...fileHits].reverse().map((hit) => (
              <li key={`${hit.sessionId}-${hit.ms}-${hit.path}`} className="flex gap-3 px-3 py-1.5 text-[12px]">
                <span className="font-mono tabular-nums text-ink-faint">
                  {new Date(hit.ms).toLocaleTimeString()}
                </span>
                <span className="truncate text-ink-mid">{hit.title}</span>
                <span className="ml-auto font-mono text-ink-faint">
                  +{hit.added}/−{hit.removed}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              onClick={() => setStage('focus')}
              className="text-ink-faint hover:text-ink-mid"
            >
              ← Back to focus
            </button>
            <button
              type="button"
              onClick={() => setStage('scan')}
              className="text-ink-faint hover:text-ink-mid"
            >
              ← Scan
            </button>
          </div>
        </section>
      ) : null}

      {stage === 'inspect' && !file ? (
        <p className="mt-5 text-sm text-ink-faint">Pick a tile in Focus to inspect a file.</p>
      ) : null}
    </div>
  );
}

function FunnelChrome({
  stage,
  onStage,
  project,
  folder,
  file,
}: {
  stage: Stage;
  onStage: (stage: Stage) => void;
  project?: string;
  folder?: string;
  file?: string;
}) {
  const stages: { id: Stage; label: string; hint: string }[] = [
    { id: 'scan', label: 'Scan', hint: 'Overview' },
    { id: 'focus', label: 'Focus', hint: 'Zoom & filter' },
    { id: 'inspect', label: 'Inspect', hint: 'Details' },
  ];
  return (
    <div>
      <div className="flex items-stretch gap-1">
        {stages.map((entry, index) => {
          const active = stage === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onStage(entry.id)}
              className={cx(
                'relative min-w-0 flex-1 bg-panel px-3 py-3 text-left transition-colors hover:bg-hover',
                active && 'bg-[color-mix(in_srgb,var(--color-mark)_14%,var(--color-panel))]',
              )}
              style={{
                clipPath:
                  index === 0
                    ? 'polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%)'
                    : index === stages.length - 1
                      ? 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 12px 50%)'
                      : 'polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%)',
              }}
            >
              <span className="block font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                {entry.hint}
              </span>
              <span className={cx('block text-[15px] font-semibold', active ? 'text-ink' : 'text-ink-mid')}>
                {entry.label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 font-mono text-[11px] text-ink-faint">
        {project ?? 'no project'}
        {folder ? ` → ${folder}` : ''}
        {file ? ` → ${file.split('/').pop()}` : ''}
        <span className="ml-2 text-ink-soft">
          · Shneiderman visual information-seeking mantra
        </span>
      </p>
    </div>
  );
}

function rankProjects(views: SessionView[]) {
  const map = new Map<string, { name: string; files: Set<string>; churn: number }>();
  for (const hit of collectWrites(views)) {
    const row = map.get(hit.project) ?? { name: hit.project, files: new Set(), churn: 0 };
    row.files.add(hit.path);
    row.churn += hit.added + hit.removed + 1;
    map.set(hit.project, row);
  }
  return [...map.values()]
    .map((row) => ({ name: row.name, files: row.files.size, churn: row.churn }))
    .sort((a, b) => b.churn - a.churn);
}

function flattenFolders(node: TreeNode): TreeNode[] {
  const self = node.kind === 'folder' ? [node] : [];
  return [...self, ...node.children.flatMap(flattenFolders)];
}

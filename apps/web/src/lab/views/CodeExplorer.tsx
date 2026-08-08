import { useEffect, useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { plural } from '@debrief/core';
import { buildTraceTree, defaultExpanded } from '../tree.js';
import type { TreeNode } from '../tree.js';
import { TONE } from '../../kinds.js';
import { cx } from '../../components/ui.js';

/**
 * VS Code–shaped explorer of every path the traces touched.
 *
 * Heat (bar + tint) marks the biggest refactors. Folders with the most work
 * auto-expand so the first scan lands on change, not an alphabet soup.
 */
export function CodeExplorer({ views }: { views: SessionView[] }) {
  const projects = useMemo(
    () => [...new Set(views.map((view) => view.meta.project))].sort(),
    [views],
  );
  const [project, setProject] = useState<string | 'all'>(projects[0] ?? 'all');
  const model = useMemo(
    () => buildTraceTree(views, project === 'all' ? undefined : project),
    [views, project],
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string>();
  const [onlyHot, setOnlyHot] = useState(false);

  // Reset expansion when project changes — open hottest branches.
  useEffect(() => {
    setExpanded(defaultExpanded(model.root));
    setSelected(undefined);
  }, [model]);

  const hotThreshold = 0.35;
  const selectedNode = selected ? findNode(model.root, selected) : undefined;
  const hotFolders = flatten(model.root)
    .filter((node) => node.kind === 'folder' && node.path && node.heat >= hotThreshold)
    .sort((a, b) => b.heat - a.heat)
    .slice(0, 8);

  const toggle = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {projects.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setProject(name)}
              className={cx(
                'border px-2.5 py-1 font-mono text-[11.5px]',
                project === name
                  ? 'border-[color-mix(in_srgb,var(--color-mark)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mark)_10%,var(--color-panel))] text-ink'
                  : 'border-line bg-panel text-ink-faint',
              )}
            >
              {name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOnlyHot((value) => !value)}
            className={cx(
              'ml-auto border px-2.5 py-1 text-[11.5px]',
              onlyHot
                ? `${TONE.change.text} border-[color-mix(in_srgb,var(--color-mark)_40%,var(--color-line))]`
                : 'border-line text-ink-faint',
            )}
          >
            Hot only
          </button>
        </div>

        <p className="mb-2 text-[12px] text-ink-mid">
          {plural(model.folderCount, 'folder')} · {plural(model.fileCount, 'file')} from traces
          <span className="text-ink-faint"> · sorted by refactor heat</span>
        </p>

        <div
          className="overflow-hidden border border-line bg-panel"
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          <div className="flex items-center gap-2 border-b border-line bg-sidebar px-3 py-1.5 text-[11px] text-ink-faint">
            <FolderIcon className="h-3.5 w-3.5" />
            <span className="truncate">{model.root.name}</span>
          </div>
          <ul className="max-h-[560px] overflow-y-auto py-1 text-[12px]">
            {model.root.children.map((child) => (
              <TreeRow
                key={child.id}
                node={child}
                depth={0}
                expanded={expanded}
                selected={selected}
                onlyHot={onlyHot}
                hotThreshold={hotThreshold}
                onToggle={toggle}
                onSelect={setSelected}
              />
            ))}
          </ul>
        </div>
      </div>

      <aside className="space-y-4">
        <section>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.07em] text-ink-faint">
            Biggest refactors
          </h3>
          <ul className="space-y-1">
            {hotFolders.map((folder) => (
              <li key={folder.path}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(folder.path);
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      const parts = folder.path.split('/');
                      for (let i = 1; i <= parts.length; i += 1) next.add(parts.slice(0, i).join('/'));
                      return next;
                    });
                  }}
                  className="flex w-full items-center gap-2 px-1 py-1 text-left hover:bg-hover"
                >
                  <HeatBar heat={folder.heat} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-mid">
                    {folder.path}
                  </span>
                </button>
              </li>
            ))}
            {!hotFolders.length ? (
              <li className="text-[12px] text-ink-faint">No heavy folders yet.</li>
            ) : null}
          </ul>
        </section>

        <section className="border border-line bg-panel px-3 py-2.5">
          <h3 className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.07em] text-ink-faint">
            Selection
          </h3>
          {selectedNode ? (
            <div className="space-y-1 text-[12px]">
              <p className="break-all font-mono text-ink">{selectedNode.path || '/'}</p>
              <p className="text-ink-mid">
                {selectedNode.kind === 'folder'
                  ? `${plural(countFiles(selectedNode), 'file')} · `
                  : null}
                {plural(selectedNode.writes, 'write')} · Δ{selectedNode.churn}
                {selectedNode.agents.size > 1
                  ? ` · ${selectedNode.agents.size} agents`
                  : null}
              </p>
              {selectedNode.failures ? (
                <p className={TONE.alert.text}>{plural(selectedNode.failures, 'related failure')}</p>
              ) : null}
              <HeatBar heat={selectedNode.heat} wide />
            </div>
          ) : (
            <p className="text-[12px] text-ink-faint">
              Click a folder or file. Hot rows are where the refactor landed.
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

function TreeRow({
  node,
  depth,
  expanded,
  selected,
  onlyHot,
  hotThreshold,
  onToggle,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  selected?: string;
  onlyHot: boolean;
  hotThreshold: number;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  if (onlyHot && node.heat < hotThreshold && node.kind === 'file') return null;
  if (onlyHot && node.kind === 'folder' && node.heat < hotThreshold * 0.5) {
    // Keep ancestors of hot children.
    const hasHotDescendant = flatten(node).some(
      (child) => child.kind === 'file' && child.heat >= hotThreshold,
    );
    if (!hasHotDescendant) return null;
  }

  const isOpen = expanded.has(node.path);
  const isSelected = selected === node.path;
  const hot = node.heat >= hotThreshold;

  return (
    <li>
      <div
        className={cx(
          'group flex items-center gap-1 pr-2',
          isSelected && 'bg-[color-mix(in_srgb,var(--color-mark)_12%,transparent)]',
          !isSelected && 'hover:bg-hover/80',
        )}
        style={{ paddingLeft: 8 + depth * 12 }}
      >
        {node.kind === 'folder' ? (
          <button
            type="button"
            aria-label={isOpen ? 'Collapse' : 'Expand'}
            onClick={() => onToggle(node.path)}
            className="flex h-5 w-4 shrink-0 items-center justify-center text-ink-faint"
          >
            <Chevron open={isOpen} />
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => {
            onSelect(node.path);
            if (node.kind === 'folder') onToggle(node.path);
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
        >
          {node.kind === 'folder' ? (
            <FolderIcon className={cx('h-3.5 w-3.5 shrink-0', hot ? TONE.change.text : 'text-ink-faint')} />
          ) : (
            <FileIcon className={cx('h-3.5 w-3.5 shrink-0', hot ? TONE.change.text : 'text-ink-faint')} />
          )}
          <span
            className={cx(
              'min-w-0 flex-1 truncate',
              hot ? 'font-medium text-ink' : 'text-ink-body',
              node.writes === 0 && node.kind === 'file' && 'text-ink-faint',
            )}
          >
            {node.name}
          </span>
          {node.failures > 0 ? (
            <span className={cx('text-[10px]', TONE.alert.text)}>!</span>
          ) : null}
          <HeatBar heat={node.heat} />
        </button>
      </div>
      {node.kind === 'folder' && isOpen ? (
        <ul>
          {node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              selected={selected}
              onlyHot={onlyHot}
              hotThreshold={hotThreshold}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function HeatBar({ heat, wide }: { heat: number; wide?: boolean }) {
  return (
    <span
      className={cx('inline-flex h-1 overflow-hidden rounded-sm bg-sunken', wide ? 'w-full' : 'w-8 shrink-0')}
      title={`heat ${(heat * 100).toFixed(0)}%`}
    >
      <span
        className={cx('h-full', heat > 0.6 ? TONE.alert.fill : heat > 0.25 ? TONE.change.fill : 'bg-ink-faint')}
        style={{ width: `${Math.max(heat * 100, heat > 0 ? 8 : 0)}%` }}
      />
    </span>
  );
}

function findNode(node: TreeNode, path: string): TreeNode | undefined {
  if (node.path === path) return node;
  for (const child of node.children) {
    const found = findNode(child, path);
    if (found) return found;
  }
  return undefined;
}

function flatten(node: TreeNode): TreeNode[] {
  return [node, ...node.children.flatMap(flatten)];
}

function countFiles(node: TreeNode): number {
  if (node.kind === 'file') return 1;
  return node.children.reduce((sum, child) => sum + countFiles(child), 0);
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={cx('h-3 w-3 transition-transform', open && 'rotate-90')} fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="m6 3 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FolderIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor">
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H6l1.2 1.2H12.5A1.5 1.5 0 0 1 14 5.7v5.8A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5v-7Z" opacity="0.9" />
    </svg>
  );
}

function FileIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.3">
      <path d="M4.5 2.5h5L12 5v8.5H4.5v-11Z" strokeLinejoin="round" />
      <path d="M9.5 2.5V5H12" strokeLinejoin="round" />
    </svg>
  );
}

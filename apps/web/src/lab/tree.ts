import type { SessionView } from '@debrief/core';
import { basename } from '@debrief/core';
import { collectWrites } from './data.js';

export interface TreeNode {
  id: string;
  name: string;
  path: string;
  kind: 'folder' | 'file';
  writes: number;
  churn: number;
  agents: Set<string>;
  failures: number;
  children: TreeNode[];
  /** 0..1 relative to heaviest sibling set at build time (filled later). */
  heat: number;
}

export interface TreeModel {
  root: TreeNode;
  maxChurn: number;
  fileCount: number;
  folderCount: number;
}

/** Build a VS Code–like tree from every path agents touched. */
export function buildTraceTree(views: SessionView[], projectFilter?: string): TreeModel {
  const scoped = projectFilter
    ? views.filter((view) => view.meta.project === projectFilter)
    : views;
  const writes = collectWrites(scoped);
  const root: TreeNode = {
    id: '',
    name: projectFilter || 'workspace',
    path: '',
    kind: 'folder',
    writes: 0,
    churn: 0,
    agents: new Set(),
    failures: 0,
    children: [],
    heat: 0,
  };

  const folders = new Map<string, TreeNode>([['', root]]);
  const files = new Map<string, TreeNode>();

  const ensureFolder = (path: string): TreeNode => {
    const existing = folders.get(path);
    if (existing) return existing;
    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const parent = ensureFolder(parentPath);
    const node: TreeNode = {
      id: path,
      name: basename(path) || path,
      path,
      kind: 'folder',
      writes: 0,
      churn: 0,
      agents: new Set(),
      failures: 0,
      children: [],
      heat: 0,
    };
    parent.children.push(node);
    folders.set(path, node);
    return node;
  };

  for (const hit of writes) {
    const parts = hit.path.split('/').filter(Boolean);
    if (!parts.length) continue;
    const dir = parts.slice(0, -1).join('/');
    const folder = ensureFolder(dir);
    let file = files.get(hit.path);
    if (!file) {
      file = {
        id: hit.path,
        name: parts[parts.length - 1]!,
        path: hit.path,
        kind: 'file',
        writes: 0,
        churn: 0,
        agents: new Set(),
        failures: 0,
        children: [],
        heat: 0,
      };
      folder.children.push(file);
      files.set(hit.path, file);
    }
    file.writes += 1;
    file.churn += hit.added + hit.removed;
    file.agents.add(hit.sessionId);
  }

  // Also include read-only files so the explorer matches "everything touched".
  for (const view of scoped) {
    for (const stat of view.files) {
      if (files.has(stat.path)) continue;
      const parts = stat.path.split('/').filter(Boolean);
      if (!parts.length) continue;
      const dir = parts.slice(0, -1).join('/');
      const folder = ensureFolder(dir);
      const file: TreeNode = {
        id: stat.path,
        name: parts[parts.length - 1]!,
        path: stat.path,
        kind: 'file',
        writes: 0,
        churn: 0,
        agents: new Set([view.meta.id]),
        failures: 0,
        children: [],
        heat: 0,
      };
      // Reads count as faint presence, not heat.
      folder.children.push(file);
      files.set(stat.path, file);
    }
  }

  // Roll failures onto file nodes when paths appear in failed turns.
  for (const view of scoped) {
    for (const turn of view.turns) {
      if (turn.status !== 'failed' && !turn.issues.some((issue) => !issue.resolved)) continue;
      for (const file of turn.files) {
        const node = files.get(file.path);
        if (node) node.failures += 1;
      }
    }
  }

  rollup(root);
  const maxChurn = Math.max(1, ...[...files.values()].map((node) => node.churn + node.writes * 4));
  assignHeat(root, maxChurn);
  sortTree(root);

  return {
    root,
    maxChurn,
    fileCount: files.size,
    folderCount: Math.max(0, folders.size - 1),
  };
}

function rollup(node: TreeNode): void {
  if (node.kind === 'file') return;
  for (const child of node.children) rollup(child);
  node.writes = node.children.reduce((sum, child) => sum + child.writes, 0);
  node.churn = node.children.reduce((sum, child) => sum + child.churn, 0);
  node.failures = node.children.reduce((sum, child) => sum + child.failures, 0);
  node.agents = new Set(node.children.flatMap((child) => [...child.agents]));
}

function assignHeat(node: TreeNode, maxChurn: number): void {
  const score = node.churn + node.writes * 4;
  node.heat = Math.min(1, score / maxChurn);
  for (const child of node.children) assignHeat(child, maxChurn);
}

function sortTree(node: TreeNode): void {
  node.children.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return b.heat - a.heat || a.name.localeCompare(b.name);
  });
  for (const child of node.children) sortTree(child);
}

/** Auto-expand path to the hottest folders so the first glance lands on work. */
export function defaultExpanded(root: TreeNode, limit = 12): Set<string> {
  const open = new Set<string>(['']);
  const folders = flattenFolders(root)
    .filter((node) => node.path)
    .sort((a, b) => b.heat - a.heat)
    .slice(0, limit);
  for (const folder of folders) {
    const parts = folder.path.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      open.add(parts.slice(0, i).join('/'));
    }
  }
  return open;
}

function flattenFolders(node: TreeNode): TreeNode[] {
  const out: TreeNode[] = [];
  if (node.kind === 'folder') {
    out.push(node);
    for (const child of node.children) out.push(...flattenFolders(child));
  }
  return out;
}

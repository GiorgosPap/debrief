import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { clusterKey, collectWrites, shortAgent } from '../data.js';

/**
 * Approximate Sankey: Agent → Folder → Outcome.
 *
 * Inspired by energy-flow diagrams and process-mining funnels — shows where
 * intent drained into the tree, and whether those neighbourhoods ended clean.
 */
export function FlowSankey({ views }: { views: SessionView[] }) {
  const model = useMemo(() => buildSankey(views), [views]);

  if (!model.links.length) {
    return <p className="text-sm text-ink-faint">Not enough writes to draw a flow.</p>;
  }

  const W = 720;
  const H = Math.max(320, model.left.length * 28, model.mid.length * 22, model.right.length * 36);

  return (
    <div>
      <p className="mb-3 max-w-2xl text-[13px] text-ink-mid">
        Left = agents, middle = hot folders, right = session outcome. Thickness =
        write mass. Follow a thick band into a failed outcome to find risky work.
      </p>
      <div className="overflow-x-auto border border-line bg-panel p-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[640px]">
          {model.links.map((link, i) => (
            <path
              key={i}
              d={link.d}
              fill="none"
              stroke={link.color}
              strokeWidth={link.width}
              opacity={0.35}
            />
          ))}
          {model.left.map((node) => (
            <g key={`L-${node.id}`}>
              <rect x={8} y={node.y} width={6} height={node.h} fill={node.color} />
              <text
                x={20}
                y={node.y + node.h / 2 + 3}
                className="fill-[var(--color-ink-mid)] text-[10px]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {node.label}
              </text>
            </g>
          ))}
          {model.mid.map((node) => (
            <g key={`M-${node.id}`}>
              <rect x={W / 2 - 3} y={node.y} width={6} height={node.h} className="fill-[var(--color-mark)]" />
              <text
                x={W / 2 + 10}
                y={node.y + node.h / 2 + 3}
                className="fill-[var(--color-ink-mid)] text-[10px]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {node.label}
              </text>
            </g>
          ))}
          {model.right.map((node) => (
            <g key={`R-${node.id}`}>
              <rect
                x={W - 14}
                y={node.y}
                width={6}
                height={node.h}
                className={
                  node.id === 'failed'
                    ? 'fill-rose-500'
                    : node.id === 'changed'
                      ? 'fill-[var(--color-mark)]'
                      : 'fill-[var(--color-ink-faint)]'
                }
              />
              <text
                x={W - 20}
                y={node.y + node.h / 2 + 3}
                textAnchor="end"
                className="fill-[var(--color-ink-mid)] text-[10px]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {node.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function buildSankey(views: SessionView[]) {
  const writes = collectWrites(views);
  const folderWeight = new Map<string, number>();
  const agentFolder = new Map<string, number>();
  const folderOutcome = new Map<string, number>();

  const outcomeOf = (view: SessionView) => {
    if (view.summary.status === 'failed' || view.summary.tests.failed > 0) return 'failed';
    if (view.summary.filesChanged > 0) return 'changed';
    return 'clean';
  };

  for (const hit of writes) {
    const folder = clusterKey(hit.path) || '(root)';
    const w = 1 + hit.added + hit.removed;
    folderWeight.set(folder, (folderWeight.get(folder) ?? 0) + w);
    const ak = `${hit.sessionId}\0${folder}`;
    agentFolder.set(ak, (agentFolder.get(ak) ?? 0) + w);
  }

  for (const view of views) {
    const outcome = outcomeOf(view);
    const folders = new Set(
      collectWrites([view]).map((hit) => clusterKey(hit.path) || '(root)'),
    );
    for (const folder of folders) {
      const key = `${folder}\0${outcome}`;
      folderOutcome.set(key, (folderOutcome.get(key) ?? 0) + (folderWeight.get(folder) ?? 1));
    }
  }

  const topFolders = [...folderWeight.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id]) => id);
  const folderSet = new Set(topFolders);

  const leftIds = views.map((view) => view.meta.id);
  const rightIds = ['failed', 'changed', 'clean'] as const;

  const H = Math.max(320, leftIds.length * 28);
  const layout = (ids: string[], weights: Map<string, number>, x: number) => {
    const total = ids.reduce((sum, id) => sum + (weights.get(id) ?? 1), 0) || 1;
    let y = 16;
    return ids.map((id) => {
      const weight = weights.get(id) ?? 1;
      const h = Math.max(10, (weight / total) * (H - 32));
      const node = { id, y, h, x, weight };
      y += h + 6;
      return node;
    });
  };

  const leftWeights = new Map(
    views.map((view) => [
      view.meta.id,
      collectWrites([view]).reduce((sum, hit) => sum + 1 + hit.added + hit.removed, 0) || 1,
    ]),
  );
  const midWeights = new Map(topFolders.map((id) => [id, folderWeight.get(id) ?? 1]));
  const rightWeights = new Map<string, number>();
  for (const id of rightIds) {
    rightWeights.set(
      id,
      [...folderOutcome.entries()]
        .filter(([key]) => key.endsWith(`\0${id}`))
        .reduce((sum, [, w]) => sum + w, 0) || 1,
    );
  }

  const leftNodes = layout(leftIds, leftWeights, 8).map((node, index) => ({
    ...node,
    label: shortAgent(views[index]!.meta),
    color: `hsl(${(index * 47) % 360} 45% 45%)`,
  }));
  const midNodes = layout(topFolders, midWeights, 360).map((node) => ({
    ...node,
    label: node.id,
    color: 'var(--color-mark)',
  }));
  const rightNodes = layout([...rightIds], rightWeights, 700).map((node) => ({
    ...node,
    label: node.id,
    color: 'var(--color-ink-faint)',
  }));

  const leftMap = new Map(leftNodes.map((n) => [n.id, n]));
  const midMap = new Map(midNodes.map((n) => [n.id, n]));
  const rightMap = new Map(rightNodes.map((n) => [n.id, n]));
  const maxLink = Math.max(
    1,
    ...[...agentFolder.values()],
    ...[...folderOutcome.values()],
  );

  const links: { d: string; width: number; color: string }[] = [];
  for (const [key, weight] of agentFolder) {
    const [sessionId, folder] = key.split('\0') as [string, string];
    if (!folderSet.has(folder)) continue;
    const a = leftMap.get(sessionId);
    const b = midMap.get(folder);
    if (!a || !b) continue;
    links.push({
      d: curve(20, a.y + a.h / 2, 360, b.y + b.h / 2),
      width: 1 + (weight / maxLink) * 10,
      color: a.color,
    });
  }
  for (const [key, weight] of folderOutcome) {
    const [folder, outcome] = key.split('\0') as [string, string];
    if (!folderSet.has(folder)) continue;
    const a = midMap.get(folder);
    const b = rightMap.get(outcome);
    if (!a || !b) continue;
    links.push({
      d: curve(366, a.y + a.h / 2, 700, b.y + b.h / 2),
      width: 1 + (weight / maxLink) * 8,
      color: outcome === 'failed' ? '#f43f5e' : 'var(--color-mark)',
    });
  }

  return { left: leftNodes, mid: midNodes, right: rightNodes, links };
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

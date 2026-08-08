import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { basename } from '@debrief/core';
import { collectWrites, sessionColor, shortAgent } from '../data.js';

const W = 760;
const H = 420;

/**
 * Simple bipartite layout — no physics. Agents left, hot files right, edges
 * for writes. Good enough to see hubs and shared files without a force sim.
 */
export function Topology({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const writes = collectWrites(views);
    const fileCounts = new Map<string, number>();
    const edges = new Map<string, number>();

    for (const hit of writes) {
      fileCounts.set(hit.path, (fileCounts.get(hit.path) ?? 0) + 1);
      const key = `${hit.sessionId}\0${hit.path}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }

    const files = [...fileCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 28)
      .map(([path, count]) => ({ path, count }));

    const fileSet = new Set(files.map((file) => file.path));
    const agents = views.map((view, index) => ({
      id: view.meta.id,
      label: shortAgent(view.meta),
      project: view.meta.project,
      color: sessionColor(index),
      y: 0,
    }));

    const leftX = 24;
    const rightX = W - 24;
    agents.forEach((agent, i) => {
      agent.y = agents.length === 1 ? H / 2 : 28 + (i * (H - 56)) / (agents.length - 1);
    });
    const fileNodes = files.map((file, i) => ({
      ...file,
      y: files.length === 1 ? H / 2 : 28 + (i * (H - 56)) / (files.length - 1),
    }));

    const links = [...edges.entries()]
      .map(([key, weight]) => {
        const [sessionId, path] = key.split('\0') as [string, string];
        if (!fileSet.has(path)) return undefined;
        const from = agents.find((agent) => agent.id === sessionId);
        const to = fileNodes.find((file) => file.path === path);
        if (!from || !to) return undefined;
        return { from, to, weight };
      })
      .filter((link): link is NonNullable<typeof link> => Boolean(link));

    const maxW = Math.max(1, ...links.map((link) => link.weight));
    return { agents, fileNodes, links, maxW, leftX, rightX };
  }, [views]);

  if (!model.fileNodes.length) {
    return <p className="text-sm text-ink-faint">No write edges to draw.</p>;
  }

  return (
    <div>
      <p className="mb-3 text-[12.5px] text-ink-mid">
        {model.agents.length} agents · {model.fileNodes.length} hottest files · {model.links.length}{' '}
        edges
      </p>
      <div className="border border-line bg-panel p-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Topology">
          {model.links.map((link, i) => (
            <path
              key={i}
              d={`M ${model.leftX + 8} ${link.from.y} C ${W * 0.4} ${link.from.y}, ${W * 0.6} ${link.to.y}, ${model.rightX - 8} ${link.to.y}`}
              fill="none"
              stroke={link.from.color}
              strokeWidth={0.8 + (link.weight / model.maxW) * 2.4}
              opacity={0.35}
            />
          ))}
          {model.agents.map((agent) => (
            <g key={agent.id}>
              <circle cx={model.leftX} cy={agent.y} r={5} fill={agent.color} />
              <text
                x={model.leftX + 12}
                y={agent.y + 3.5}
                className="fill-[var(--color-ink-mid)] text-[10px]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {agent.project.slice(0, 12)}
              </text>
            </g>
          ))}
          {model.fileNodes.map((file) => (
            <g key={file.path}>
              <circle
                cx={model.rightX}
                cy={file.y}
                r={3.5 + Math.min(file.count, 8) * 0.35}
                className="fill-[var(--color-ink-faint)]"
              />
              <text
                x={model.rightX - 12}
                y={file.y + 3.5}
                textAnchor="end"
                className="fill-[var(--color-ink-mid)] text-[10px]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {basename(file.path)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

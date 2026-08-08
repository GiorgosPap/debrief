import { useMemo } from 'react';
import type { SessionView } from '@debrief/core';
import { formatDuration } from '@debrief/core';
import { sessionColor, shortAgent } from '../data.js';

export function ProjectLanes({ views }: { views: SessionView[] }) {
  const model = useMemo(() => {
    const byProject = new Map<string, SessionView[]>();
    for (const view of views) {
      const list = byProject.get(view.meta.project) ?? [];
      list.push(view);
      byProject.set(view.meta.project, list);
    }
    const starts = views.map((view) => Date.parse(view.meta.startedAt));
    const ends = views.map((view) => Date.parse(view.meta.updatedAt));
    const min = Math.min(...starts);
    const max = Math.max(...ends, min + 60_000);
    const span = Math.max(max - min, 1);
    const lanes = [...byProject.entries()]
      .map(([project, list]) => ({
        project,
        sessions: list.sort(
          (a, b) => Date.parse(a.meta.startedAt) - Date.parse(b.meta.startedAt),
        ),
      }))
      .sort((a, b) => b.sessions.length - a.sessions.length);
    return { lanes, min, span };
  }, [views]);

  let colorIndex = 0;

  return (
    <div className="space-y-5">
      <p className="text-[12.5px] text-ink-mid">
        {model.lanes.length} projects · window {formatDuration(model.span)}
      </p>
      {model.lanes.map((lane) => (
        <section key={lane.project}>
          <h3 className="mb-1.5 font-mono text-[12px] text-ink">
            {lane.project}
            <span className="ml-2 text-ink-faint">{lane.sessions.length}</span>
          </h3>
          <div className="relative h-9 rounded-sm bg-sunken">
            {lane.sessions.map((view) => {
              const start = Date.parse(view.meta.startedAt);
              const end = Date.parse(view.meta.updatedAt);
              const left = ((start - model.min) / model.span) * 100;
              const width = Math.max(((end - start) / model.span) * 100, 0.8);
              const color = sessionColor(colorIndex++);
              return (
                <div
                  key={view.meta.id}
                  className="absolute top-1.5 bottom-1.5 rounded-sm"
                  style={{ left: `${left}%`, width: `${width}%`, background: color, opacity: 0.85 }}
                  title={`${shortAgent(view.meta)} · ${view.summary.filesChanged} files`}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

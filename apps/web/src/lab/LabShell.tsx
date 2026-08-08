import { useEffect, useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { useFlow } from '../store.js';
import { LAB_EXPERIMENTS, LAB_GROUPS } from './catalog.js';
import type { LabExperiment } from './catalog.js';
import { loadFleetViews } from './data.js';
import { FleetGantt } from './views/FleetGantt.js';
import { CollisionMatrix } from './views/CollisionMatrix.js';
import { ProjectBlast } from './views/ProjectBlast.js';
import { Topology } from './views/Topology.js';
import { ChangeStream } from './views/ChangeStream.js';
import { Punchcard } from './views/Punchcard.js';
import { ProjectLanes } from './views/ProjectLanes.js';
import { EditDensity } from './views/EditDensity.js';
import { PhaseFlame } from './views/PhaseFlame.js';
import { TurnRiver } from './views/TurnRiver.js';
import { FileOrbit } from './views/FileOrbit.js';
import { CommandFreq } from './views/CommandFreq.js';
import { Investigation } from './investigation/Investigation.js';
import { CodeExplorer } from './views/CodeExplorer.js';
import { ScanFunnel } from './views/ScanFunnel.js';
import { FlowSankey } from './views/FlowSankey.js';
import { CoChange } from './views/CoChange.js';
import { SmallMultiples } from './views/SmallMultiples.js';
import { FocusContext } from './views/FocusContext.js';
import { HorizonFleet } from './views/HorizonFleet.js';
import { cx } from '../components/ui.js';

const LAB_VIEW_KEY = 'debrief-lab-experiment';

function storedExperiment(): string {
  try {
    const value = localStorage.getItem(LAB_VIEW_KEY);
    if (value && LAB_EXPERIMENTS.some((entry) => entry.id === value)) return value;
  } catch {
    // ignore
  }
  return 'scan-funnel';
}

/**
 * Sandbox for fleet / single-agent visualizations.
 *
 * Deliberately separate from Story · Chat · Map so experiments never reshape
 * the review path. Pick a panel on the left; data loads in the background.
 */
export function LabShell() {
  const sessions = useFlow((state) => state.sessions);
  const selectedId = useFlow((state) => state.selectedId);
  const setWorkspace = useFlow((state) => state.setWorkspace);
  const [experimentId, setExperimentId] = useState(storedExperiment);
  const [views, setViews] = useState<SessionView[]>([]);
  const [progress, setProgress] = useState<{ loaded: number; total: number }>();
  const [error, setError] = useState<string>();

  const experiment = LAB_EXPERIMENTS.find((entry) => entry.id === experimentId) ?? LAB_EXPERIMENTS[0]!;

  useEffect(() => {
    let cancelled = false;
    setError(undefined);
    setProgress({ loaded: 0, total: sessions.length });
    void loadFleetViews(sessions, (loaded, total) => {
      if (!cancelled) setProgress({ loaded, total });
    })
      .then((next) => {
        if (!cancelled) setViews(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [sessions]);

  const single = useMemo(
    () => views.find((view) => view.meta.id === selectedId) ?? views[0],
    [views, selectedId],
  );

  const choose = (id: string) => {
    setExperimentId(id);
    try {
      localStorage.setItem(LAB_VIEW_KEY, id);
    } catch {
      // ignore
    }
  };

  const loading = Boolean(progress && progress.loaded < progress.total && views.length === 0);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-[230px] shrink-0 flex-col border-r border-line bg-sidebar">
        <div className="border-b border-line px-3 py-3">
          <button
            type="button"
            onClick={() => setWorkspace('review')}
            className="text-[11px] text-ink-faint transition-colors hover:text-ink-mid"
          >
            ← Back to review
          </button>
          <h2 className="font-display mt-2 text-[17px] font-semibold text-ink">Lab</h2>
          <p className="mt-0.5 text-[11px] leading-snug text-ink-faint">
            Experiments · scan then drill
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {LAB_GROUPS.map((group, index) => {
            const entries = LAB_EXPERIMENTS.filter((entry) => entry.group === group.id);
            if (!entries.length) return null;
            return (
              <Group
                key={group.id}
                label={group.label}
                entries={entries}
                active={experimentId}
                onPick={choose}
                className={index === 0 ? undefined : 'mt-4'}
              />
            );
          })}
        </nav>

        <div className="border-t border-line px-3 py-2 text-[10.5px] tabular-nums text-ink-faint">
          {progress
            ? `${progress.loaded}/${progress.total} sessions loaded`
            : `${views.length} sessions`}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="shrink-0 border-b border-line bg-panel px-6 py-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-faint">
            {experiment.scope === 'fleet' ? 'Multi-agent' : 'Single-agent'}
            <span className="mx-2 text-line-strong">·</span>
            {experiment.inspiredBy}
          </p>
          <h1 className="mt-1 text-[18px] font-semibold tracking-tight text-ink">{experiment.title}</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-ink-mid">{experiment.blurb}</p>
          {experiment.scope === 'single' && single ? (
            <p className="mt-2 text-[12px] text-ink-faint">
              Using{' '}
              <span className="text-ink-mid">
                {single.meta.project} · {single.meta.title}
              </span>
              {' — '}
              pick another session in the sidebar
            </p>
          ) : null}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto bg-canvas px-6 py-5">
          {error ? (
            <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
          ) : loading ? (
            <p className="text-sm text-ink-faint">Loading session transcripts for the lab…</p>
          ) : (
            <ExperimentBody id={experiment.id} views={views} single={single} />
          )}
        </div>
      </div>
    </div>
  );
}

function Group({
  label,
  entries,
  active,
  onPick,
  className,
}: {
  label: string;
  entries: LabExperiment[];
  active: string;
  onPick: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="mb-1.5 px-2 font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-ink-faint">
        {label}
      </p>
      <ul className="space-y-0.5">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onPick(entry.id)}
              className={cx(
                'w-full rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition-colors',
                entry.id === active
                  ? 'bg-[color-mix(in_srgb,var(--color-mark)_14%,transparent)] font-semibold text-ink'
                  : 'text-ink-mid hover:bg-hover hover:text-ink',
              )}
            >
              {entry.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ExperimentBody({
  id,
  views,
  single,
}: {
  id: string;
  views: SessionView[];
  single?: SessionView;
}) {
  if (!views.length) {
    return <p className="text-sm text-ink-faint">No sessions to visualize yet.</p>;
  }

  switch (id) {
    case 'scan-funnel':
      return <ScanFunnel views={views} />;
    case 'investigation':
      return <Investigation views={views} />;
    case 'code-explorer':
      return <CodeExplorer views={views} />;
    case 'fleet-gantt':
      return <FleetGantt views={views} />;
    case 'collision':
      return <CollisionMatrix views={views} />;
    case 'project-blast':
      return <ProjectBlast views={views} />;
    case 'topology':
      return <Topology views={views} />;
    case 'change-stream':
      return <ChangeStream views={views} />;
    case 'punchcard':
      return <Punchcard views={views} />;
    case 'project-lanes':
      return <ProjectLanes views={views} />;
    case 'flow-sankey':
      return <FlowSankey views={views} />;
    case 'co-change':
      return <CoChange views={views} />;
    case 'small-multiples':
      return <SmallMultiples views={views} />;
    case 'focus-context':
      return <FocusContext views={views} />;
    case 'horizon-fleet':
      return <HorizonFleet views={views} />;
    case 'density':
      return single ? <EditDensity view={single} /> : <NeedSession />;
    case 'phase-flame':
      return single ? <PhaseFlame view={single} /> : <NeedSession />;
    case 'turn-river':
      return single ? <TurnRiver view={single} /> : <NeedSession />;
    case 'file-orbit':
      return single ? <FileOrbit view={single} /> : <NeedSession />;
    case 'command-freq':
      return single ? <CommandFreq view={single} /> : <NeedSession />;
    default:
      return <p className="text-sm text-ink-faint">Unknown experiment.</p>;
  }
}

function NeedSession() {
  return <p className="text-sm text-ink-faint">Select a session in the sidebar for this view.</p>;
}

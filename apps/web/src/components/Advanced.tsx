import { useEffect, useMemo, useState } from 'react';
import type { SessionView } from '@debrief/core';
import { useFlow } from '../store.js';
import { LAB_EXPERIMENTS, LAB_GROUPS } from '../lab/catalog.js';
import { loadFleetViews } from '../lab/data.js';
import { FleetGantt } from '../lab/views/FleetGantt.js';
import { CollisionMatrix } from '../lab/views/CollisionMatrix.js';
import { ProjectBlast } from '../lab/views/ProjectBlast.js';
import { Topology } from '../lab/views/Topology.js';
import { ChangeStream } from '../lab/views/ChangeStream.js';
import { Punchcard } from '../lab/views/Punchcard.js';
import { ProjectLanes } from '../lab/views/ProjectLanes.js';
import { EditDensity } from '../lab/views/EditDensity.js';
import { PhaseFlame } from '../lab/views/PhaseFlame.js';
import { TurnRiver } from '../lab/views/TurnRiver.js';
import { FileOrbit } from '../lab/views/FileOrbit.js';
import { CommandFreq } from '../lab/views/CommandFreq.js';
import { Investigation } from '../lab/investigation/Investigation.js';
import { CodeExplorer } from '../lab/views/CodeExplorer.js';
import { ScanFunnel } from '../lab/views/ScanFunnel.js';
import { FlowSankey } from '../lab/views/FlowSankey.js';
import { CoChange } from '../lab/views/CoChange.js';
import { SmallMultiples } from '../lab/views/SmallMultiples.js';
import { FocusContext } from '../lab/views/FocusContext.js';
import { HorizonFleet } from '../lab/views/HorizonFleet.js';
import { cx, FOCUS_RING } from './ui.js';

/**
 * The experiment catalog, folded into the main review path as a fourth lens.
 *
 * Fleet-scope experiments load every session in the background; single-scope
 * ones follow whichever session is open in the sidebar.
 */
export function Advanced({ view }: { view: SessionView }) {
  const sessions = useFlow((state) => state.sessions);
  const experimentId = useFlow((state) => state.advancedExperiment);
  const setExperimentId = useFlow((state) => state.setAdvancedExperiment);
  const [views, setViews] = useState<SessionView[]>([]);
  const [progress, setProgress] = useState<{ loaded: number; total: number }>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  const experiment =
    LAB_EXPERIMENTS.find((entry) => entry.id === experimentId) ?? LAB_EXPERIMENTS[0]!;

  useEffect(() => {
    let cancelled = false;
    // Drop the previous list's results so they are never shown as current.
    setViews([]);
    setLoading(true);
    setError(undefined);
    setProgress({ loaded: 0, total: sessions.length });
    void loadFleetViews(sessions, (loaded, total) => {
      if (!cancelled) setProgress({ loaded, total });
    })
      .then((next) => {
        if (cancelled) return;
        setViews(next);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessions]);

  const single = useMemo(
    () => views.find((entry) => entry.meta.id === view.meta.id) ?? views[0],
    [views, view.meta.id],
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-canvas">
      <div className="border-b border-line bg-panel px-8 py-4">
        <div className="mx-auto flex max-w-[860px] items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-faint">
              {experiment.scope === 'fleet' ? 'Multi-agent' : 'Single-agent'}
              <span className="mx-2 text-line-strong">·</span>
              {experiment.inspiredBy}
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-tight text-ink">
              {experiment.title}
            </h2>
            <p className="mt-1 max-w-xl text-[13px] text-ink-mid">{experiment.blurb}</p>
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
          </div>

          <ExperimentPicker value={experimentId} onChange={setExperimentId} />
        </div>
      </div>

      <div className="mx-auto max-w-[860px] px-8 py-5">
        {error ? (
          <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
        ) : loading ? (
          <p className="text-sm text-ink-faint">Loading session transcripts…</p>
        ) : (
          <ExperimentBody id={experiment.id} views={views} single={single} />
        )}
      </div>

      {progress ? (
        <p className="mx-auto max-w-[860px] px-8 pb-4 text-2xs tabular-nums text-ink-faint">
          {progress.loaded}/{progress.total} sessions loaded
        </p>
      ) : null}
    </div>
  );
}

function ExperimentPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Choose visualization"
      className={cx(
        'shrink-0 border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink-body',
        FOCUS_RING,
      )}
    >
      {LAB_GROUPS.map((group) => {
        const entries = LAB_EXPERIMENTS.filter((entry) => entry.group === group.id);
        if (!entries.length) return null;
        return (
          <optgroup key={group.id} label={group.label}>
            {entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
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

import type { SessionView } from '@debrief/core';
import { formatDuration, plural } from '@debrief/core';
import { TONE } from '../kinds.js';
import type { Tone } from '../kinds.js';
import { useFlow } from '../store.js';
import { LensToggle } from './LensToggle.js';
import { FOCUS_RING, StatusPill, cx } from './ui.js';

const MAP_HINT_THRESHOLD = 12;

/**
 * First glance only.
 *
 * Working memory holds about four chunks. The first viewport therefore answers
 * two questions and stops: what was this, and is it safe to keep. Project,
 * branch, timestamps and the original prompt are available under "About" —
 * they are context, not the decision.
 */
export function Verdict({ view }: { view: SessionView }) {
  const lens = useFlow((state) => state.lens);
  const setLens = useFlow((state) => state.setLens);
  const { meta, summary } = view;
  const headline = headlineOf(view);
  const bars = churnBars(view);
  const showMapHint = lens !== 'map' && summary.filesChanged >= MAP_HINT_THRESHOLD;

  return (
    <header className="border-b border-line bg-panel px-8 pt-5 pb-4">
      <div className="mx-auto max-w-[860px]">
        <div className="flex items-center gap-3 text-xs text-ink-faint">
          <span className="truncate text-ink-mid">{meta.project}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{formatDuration(summary.durationMs)}</span>
          <div className="ml-auto flex items-center gap-3">
            <LensToggle />
            <StatusPill status={summary.status} />
          </div>
        </div>

        <h1 className="font-display mt-2 text-xl font-semibold leading-snug tracking-tight text-ink">
          {meta.title}
        </h1>

        <div className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-2">
          <p
            className={cx(
              'text-base font-medium leading-snug',
              headline.tone === 'neutral' ? 'text-ink-mid' : TONE[headline.tone].text,
            )}
          >
            {headline.text}
            {headline.aside ? (
              <span className="ml-2 font-normal text-ink-faint">{headline.aside}</span>
            ) : null}
          </p>

          {bars ? <ChurnBars bars={bars} /> : null}
        </div>

        {showMapHint ? (
          <button
            type="button"
            onClick={() => setLens('map')}
            className={cx('mt-3 text-xs text-ink-faint transition-colors hover:text-ink-mid', FOCUS_RING)}
          >
            {plural(summary.filesChanged, 'file')} touched — open Map for blast radius →
          </button>
        ) : null}

        {summary.status === 'running' ? (
          <div className="mt-3 h-0.5 overflow-hidden bg-line">
            <div
              className="h-full bg-amber-500 transition-[width] duration-700 ease-out dark:bg-amber-400"
              style={{ width: `${Math.max(Math.round(summary.progress * 100), 2)}%` }}
            />
          </div>
        ) : null}
      </div>
    </header>
  );
}

function ChurnBars({
  bars,
}: {
  bars: { files: number; added: number; removed: number; max: number };
}) {
  return (
    <ul
      className="flex items-end gap-3 font-mono text-3xs tabular-nums text-ink-faint"
      aria-label="Change scale"
    >
      <Bar label="files" value={bars.files} max={bars.max} tone="change" />
      <Bar label="+" value={bars.added} max={bars.max} tone="change" />
      <Bar label="−" value={bars.removed} max={bars.max} tone="neutral" />
    </ul>
  );
}

function Bar({
  label,
  value,
  max,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  tone: 'change' | 'neutral';
}) {
  const height = Math.max(Math.round((value / max) * 18), value > 0 ? 3 : 1);
  return (
    <li className="flex items-end gap-1.5" title={`${label} ${value}`}>
      <span
        className={cx('w-1.5', tone === 'change' ? TONE.change.fill : 'bg-ink-faint')}
        style={{ height }}
      />
      <span>
        {label}
        <span className="ml-1 text-ink-mid">{value}</span>
      </span>
    </li>
  );
}

/**
 * One sentence for "is this safe to keep". Numbers that would only repeat the
 * sentence are folded into it — three separate stat cells force three glances
 * when one is enough.
 */
function headlineOf(view: SessionView): { text: string; aside?: string; tone: Tone } {
  const { summary, issues } = view;
  const open = issues.filter((issue) => !issue.resolved);

  if (summary.status === 'running') {
    return { text: 'Still working', tone: 'wait' };
  }

  if (summary.tests.failed > 0) {
    return {
      text: `${plural(summary.tests.failed, 'test')} failing`,
      aside: summary.filesChanged ? `· ${plural(summary.filesChanged, 'file')} changed` : undefined,
      tone: 'alert',
    };
  }

  if (open.length) {
    return {
      text: open.length === 1 ? open[0]!.title : `${open.length} problems still open`,
      aside: summary.risk !== 'low' ? `· ${summary.risk} risk` : undefined,
      tone: 'alert',
    };
  }

  if (summary.filesChanged === 0) {
    return { text: 'Nothing changed', tone: 'neutral' };
  }

  if (summary.tests.total > 0) {
    return {
      text: `${plural(summary.filesChanged, 'file')} changed`,
      aside: '· tests passing',
      tone: 'change',
    };
  }

  return {
    text: `${plural(summary.filesChanged, 'file')} changed`,
    aside: '· not tested',
    tone: summary.risk === 'high' ? 'alert' : summary.risk === 'medium' ? 'wait' : 'neutral',
  };
}

function churnBars(
  view: SessionView,
): { files: number; added: number; removed: number; max: number } | undefined {
  let added = 0;
  let removed = 0;
  for (const turn of view.turns) {
    added += turn.added;
    removed += turn.removed;
  }
  const files = view.summary.filesChanged;
  if (!files && !added && !removed) return undefined;
  return {
    files,
    added,
    removed,
    max: Math.max(files, added, removed, 1),
  };
}

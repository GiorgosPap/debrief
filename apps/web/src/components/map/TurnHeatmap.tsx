import { useMemo } from 'react';
import type { SessionView, Turn } from '@debrief/core';
import { plural } from '@debrief/core';
import { clusterKey, folderLabel } from './folders.js';
import { cx, FOCUS_RING } from '../ui.js';

interface Cell {
  edits: number;
  reads: number;
}

/**
 * Rows = folders, columns = turns. Intensity = edits (reads are a whisper).
 *
 * Answers "when did the damage land, and in which neighbourhood?" without
 * reading fifty file paths.
 */
export function TurnHeatmap({
  view,
  folderFilter,
  onSelectTurn,
}: {
  view: SessionView;
  folderFilter?: string;
  onSelectTurn?: (turnId: string) => void;
}) {
  const model = useMemo(() => buildHeatmap(view), [view]);

  if (!model.folders.length || !model.turns.length) return null;

  const folders = folderFilter
    ? model.folders.filter((folder) => folder === folderFilter)
    : model.folders;

  if (!folders.length) return null;

  const max = Math.max(
    1,
    ...folders.flatMap((folder) =>
      model.turns.map((turn) => model.cells.get(keyOf(folder, turn.id))?.edits ?? 0),
    ),
  );

  return (
    <section className="mt-6">
      <h2 className="mb-2 font-mono text-2xs font-medium uppercase tracking-[0.08em] text-ink-soft">
        Edits by turn
      </h2>
      <div className="overflow-x-auto border border-line bg-panel">
        <table className="w-full min-w-[360px] border-collapse text-left">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-panel px-2.5 py-2 font-mono text-3xs font-medium uppercase tracking-[0.08em] text-ink-faint">
                Folder
              </th>
              {model.turns.map((turn) => (
                <th key={turn.id} className="px-1 py-2 text-center">
                  <button
                    type="button"
                    title={turn.request || `Turn ${turn.index + 1}`}
                    onClick={() => onSelectTurn?.(turn.id)}
                    className={cx(
                      'rounded font-mono text-3xs tabular-nums text-ink-faint transition-colors hover:text-ink',
                      FOCUS_RING,
                    )}
                  >
                    {turn.index + 1}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {folders.map((folder) => (
              <tr key={folder} className="border-t border-line/80">
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-[10rem] truncate bg-panel px-2.5 py-1.5 font-mono text-2xs font-normal text-ink-mid"
                  title={folderLabel(folder)}
                >
                  {folderLabel(folder)}
                </th>
                {model.turns.map((turn) => {
                  const cell = model.cells.get(keyOf(folder, turn.id));
                  const edits = cell?.edits ?? 0;
                  const reads = cell?.reads ?? 0;
                  const intensity = edits / max;
                  return (
                    <td key={turn.id} className="p-1">
                      <div
                        title={
                          edits || reads
                            ? `${folderLabel(folder)} · turn ${turn.index + 1}: ${
                                edits ? plural(edits, 'edit') : ''
                              }${edits && reads ? ', ' : ''}${reads ? plural(reads, 'read') : ''}`
                            : undefined
                        }
                        className={cx(
                          'mx-auto h-6 w-full min-w-[1.5rem] max-w-[2.5rem] transition-colors',
                          edits > 0
                            ? 'bg-[var(--color-mark)]'
                            : reads > 0
                              ? 'bg-ink-faint/35'
                              : 'bg-hover',
                        )}
                        style={edits > 0 ? { opacity: 0.22 + intensity * 0.78 } : undefined}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function buildHeatmap(view: SessionView): {
  turns: Turn[];
  folders: string[];
  cells: Map<string, Cell>;
} {
  const cells = new Map<string, Cell>();
  const folderTotals = new Map<string, number>();

  for (const turn of view.turns) {
    for (const file of turn.files) {
      const folder = clusterKey(file.path);
      const id = keyOf(folder, turn.id);
      const cell = cells.get(id) ?? { edits: 0, reads: 0 };
      cell.edits += file.edits;
      cell.reads += file.reads;
      cells.set(id, cell);
      if (file.edits > 0) {
        folderTotals.set(folder, (folderTotals.get(folder) ?? 0) + file.edits);
      }
    }
  }

  const folders = [...folderTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([folder]) => folder);

  // Include read-only folders only if we have room and no edits at all.
  if (!folders.length) {
    const readFolders = new Map<string, number>();
    for (const turn of view.turns) {
      for (const file of turn.files) {
        const folder = clusterKey(file.path);
        readFolders.set(folder, (readFolders.get(folder) ?? 0) + file.reads);
      }
    }
    folders.push(
      ...[...readFolders.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([folder]) => folder),
    );
  }

  return { turns: view.turns, folders, cells };
}

function keyOf(folder: string, turnId: string): string {
  return `${folder}\0${turnId}`;
}

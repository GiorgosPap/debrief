import { useFlow } from '../store.js';
import type { SessionLens } from '../store.js';
import { cx, FOCUS_RING } from './ui.js';

const OPTIONS: { id: SessionLens; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'chat', label: 'Chat' },
  { id: 'map', label: 'Map' },
  { id: 'advanced', label: 'Advanced' },
];

/** Switches between timeline, thread, blast-radius map, and the experiment catalog. */
export function LensToggle() {
  const lens = useFlow((state) => state.lens);
  const setLens = useFlow((state) => state.setLens);

  return (
    <div
      role="tablist"
      aria-label="Session view"
      className="inline-flex border border-line bg-canvas p-0.5"
    >
      {OPTIONS.map((option) => {
        const active = lens === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setLens(option.id)}
            className={cx(
              'px-2.5 py-1 text-2xs font-medium transition-colors',
              active ? 'bg-panel text-ink' : 'text-ink-faint hover:text-ink-mid',
              FOCUS_RING,
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

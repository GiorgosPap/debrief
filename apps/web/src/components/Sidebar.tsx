import { useMemo, useState, type ReactNode } from 'react';
import type { InboxBucket, SessionMeta } from '@debrief/core';
import { plural } from '@debrief/core';
import { useFlow } from '../store.js';
import { ThemeToggle } from './ThemeToggle.js';
import { cx, relativeTime } from './ui.js';

type Tab = InboxBucket | 'all';

const LABELS: { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: 'primary',
    label: 'Primary',
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="10" cy="10" r="6.5" />
        <path d="M10 7v3.5M10 13.2h.01" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'important',
    label: 'Important',
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path
          d="m10 2.8 2.1 4.3 4.7.7-3.4 3.3.8 4.7L10 13.6l-4.2 2.2.8-4.7-3.4-3.3 4.7-.7L10 2.8Z"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    id: 'other',
    label: 'Other',
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M4 6.5h12M4 10h12M4 13.5h8" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'all',
    label: 'All',
    icon: (
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" />
        <path d="M7 8h6M7 11h4" strokeLinecap="round" />
      </svg>
    ),
  },
];

const STORAGE_KEY = 'debrief-inbox-tab';

function storedTab(): Tab {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'primary' || value === 'important' || value === 'other' || value === 'all') {
      return value;
    }
  } catch {
    // Private browsing should not break the list.
  }
  return 'primary';
}

/**
 * Labels down the left, sessions beside them.
 *
 * Project folders force you to remember where work lived; buckets ask the
 * only useful first question — does this need me?
 */
export function Sidebar() {
  const sessions = useFlow((state) => state.sessions);
  const selectedId = useFlow((state) => state.selectedId);
  const select = useFlow((state) => state.select);
  const connected = useFlow((state) => state.connected);
  const workspace = useFlow((state) => state.workspace);
  const setWorkspace = useFlow((state) => state.setWorkspace);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>(storedTab);

  const counts = useMemo(() => countBuckets(sessions), [sessions]);
  const visible = useMemo(() => filterSessions(sessions, tab, query), [sessions, tab, query]);

  const chooseTab = (next: Tab) => {
    setTab(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Remembering the tab is a nicety.
    }
  };

  return (
    <aside className="flex h-full shrink-0 border-r border-line bg-sidebar">
      <div className="flex w-[148px] shrink-0 flex-col border-r border-line">
        <div className="px-3 pt-5 pb-4">
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 28 28" className="h-6 w-6 shrink-0">
              <rect width="28" height="28" className="fill-ink" />
              <path
                d="M8 19.5 L14 8.5 L20 19.5"
                className="stroke-[var(--color-mark)]"
                strokeWidth="2.2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="min-w-0">
              <h1 className="font-display text-[15px] font-semibold leading-none tracking-tight text-ink">
                Flow
              </h1>
              <p className="mt-0.5 truncate text-[10px] text-ink-faint">sessions</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 px-2 pb-3">
          {LABELS.map((entry) => {
            const count = entry.id === 'all' ? sessions.length : counts[entry.id];
            const active = tab === entry.id;
            const hot = entry.id === 'primary' && counts.primary > 0;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => chooseTab(entry.id)}
                className={cx(
                  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12.5px] transition-colors',
                  active
                    ? 'bg-[color-mix(in_srgb,var(--color-mark)_14%,transparent)] font-semibold text-ink'
                    : 'text-ink-mid hover:bg-hover hover:text-ink',
                )}
              >
                <span className={cx('shrink-0', active ? 'text-[var(--color-mark)]' : 'text-ink-faint')}>
                  {entry.icon}
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {count > 0 ? (
                  <span
                    className={cx(
                      'shrink-0 text-[11px] tabular-nums',
                      hot ? 'font-semibold text-[var(--color-mark)]' : 'text-ink-faint',
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-line">
          <button
            type="button"
            onClick={() => setWorkspace(workspace === 'lab' ? 'review' : 'lab')}
            className={cx(
              'flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] transition-colors',
              workspace === 'lab'
                ? 'bg-[color-mix(in_srgb,var(--color-mark)_14%,transparent)] font-semibold text-ink'
                : 'text-ink-mid hover:bg-hover hover:text-ink',
            )}
          >
            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Lab</span>
            <span className="truncate">{workspace === 'lab' ? 'Experiments on' : 'Try fleet viz'}</span>
          </button>
          <div className="flex items-center gap-2 px-3 py-2.5 text-[10.5px] text-ink-soft">
            <span
              className={cx(
                'h-1.5 w-1.5 rounded-full',
                connected ? 'bg-[var(--color-mark)]' : 'bg-ink-faint',
              )}
            />
            <span className="flex-1 truncate">{connected ? 'Live' : 'Offline'}</span>
            <ThemeToggle />
          </div>
        </div>
      </div>

      <div className="flex w-[292px] flex-col">
        <div className="border-b border-line px-3 py-3">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search sessions"
            className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-[12.5px] text-ink-body placeholder:text-ink-faint focus:border-line-strong focus:outline-none"
          />
          <p className="mt-2 px-0.5 text-[10.5px] uppercase tracking-[0.08em] text-ink-faint">
            {LABELS.find((entry) => entry.id === tab)?.label}
            <span className="ml-1.5 tabular-nums normal-case tracking-normal">
              {visible.length}
            </span>
          </p>
        </div>

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <EmptyInbox tab={tab} searching={Boolean(query.trim())} />
          ) : (
            <ul>
              {visible.map((session) => (
                <li key={session.id} className="border-b border-line">
                  <SessionRow
                    session={session}
                    active={session.id === selectedId}
                    onSelect={() => select(session.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}

function SessionRow({
  session,
  active,
  onSelect,
}: {
  session: SessionMeta;
  active: boolean;
  onSelect: () => void;
}) {
  // Primary rows stay bold until they no longer need you — the unread cue.
  const unread = session.inbox === 'primary';
  const preview = previewOf(session);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cx(
        'flex w-full gap-2.5 px-3 py-2.5 text-left transition-colors',
        active
          ? 'bg-[color-mix(in_srgb,var(--color-mark)_10%,var(--color-panel))]'
          : 'hover:bg-hover/80',
        unread && !active && 'bg-panel',
      )}
    >
      <span
        className={cx(
          'mt-1.5 h-2 w-2 shrink-0 rounded-full',
          session.status === 'running' && 'live-dot bg-amber-500 dark:bg-amber-400',
          session.status === 'failed' && 'bg-rose-500 dark:bg-rose-400',
          session.status === 'completed' &&
            session.filesChanged > 0 &&
            'bg-[var(--color-mark)]',
          session.status === 'completed' && session.filesChanged === 0 && 'bg-line-strong',
          session.status === 'idle' && 'bg-line',
        )}
      />

      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span
            className={cx(
              'truncate text-[12.5px]',
              unread ? 'font-semibold text-ink' : 'font-medium text-ink-body',
            )}
          >
            {session.project}
          </span>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-faint">
            {relativeTime(session.updatedAt)}
          </span>
        </span>

        <span
          className={cx(
            'mt-0.5 block truncate text-[13px] leading-snug',
            unread ? 'font-medium text-ink' : 'text-ink-body',
          )}
        >
          {session.title}
        </span>

        <span className="mt-0.5 block truncate text-[11.5px] text-ink-faint">{preview}</span>
      </span>
    </button>
  );
}

function previewOf(session: SessionMeta): string {
  if (session.status === 'running') return 'Still working…';
  if (session.openIssues > 0) {
    return `${plural(session.openIssues, 'open issue')} · ${plural(session.turnCount, 'turn')}`;
  }
  if (session.filesChanged > 0) {
    return `Changed ${plural(session.filesChanged, 'file')} · ${plural(session.turnCount, 'turn')}`;
  }
  if (session.turnCount > 0) return `${plural(session.turnCount, 'turn')} · nothing changed`;
  return session.goal || 'Empty session';
}

function EmptyInbox({ tab, searching }: { tab: Tab; searching: boolean }) {
  if (searching) {
    return <p className="px-4 py-10 text-center text-xs text-ink-faint">No sessions match.</p>;
  }
  const copy: Record<Tab, string> = {
    primary: 'Nothing needs you right now.',
    important: 'No finished work with changes.',
    other: 'Nothing quieter than this.',
    all: 'No Claude Code sessions found.',
  };
  return <p className="px-4 py-10 text-center text-xs text-ink-faint">{copy[tab]}</p>;
}

function countBuckets(sessions: SessionMeta[]): Record<InboxBucket, number> {
  const counts: Record<InboxBucket, number> = { primary: 0, important: 0, other: 0 };
  for (const session of sessions) counts[session.inbox] += 1;
  return counts;
}

function filterSessions(sessions: SessionMeta[], tab: Tab, query: string): SessionMeta[] {
  const needle = query.trim().toLowerCase();
  return sessions.filter((session) => {
    if (tab !== 'all' && session.inbox !== tab) return false;
    if (!needle) return true;
    return `${session.title} ${session.project} ${session.goal}`.toLowerCase().includes(needle);
  });
}

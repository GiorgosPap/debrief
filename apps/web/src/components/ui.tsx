import type { ReactNode } from 'react';
import type { SessionStatus } from '@debrief/core';

export function cx(...values: (string | false | undefined | null)[]): string {
  return values.filter(Boolean).join(' ');
}

/** Shared focus-visible treatment — every interactive control uses this, not the UA default. */
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-mark)]/35 focus-visible:ring-offset-1 focus-visible:ring-offset-panel';

export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border border-line bg-panel">
      <header className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2.5">
        <h2 className="font-mono text-3xs font-medium uppercase tracking-[0.08em] text-ink-soft">
          {title}
        </h2>
        {action}
      </header>
      <div className="px-3.5 py-3">{children}</div>
    </section>
  );
}

/** Accent text needs a darker shade on light backgrounds to stay readable. */
const STATUS_STYLES: Record<SessionStatus, { label: string; className: string }> = {
  running: {
    label: 'Running',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  completed: {
    label: 'Completed',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  failed: {
    label: 'Needs attention',
    className: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  idle: { label: 'Idle', className: 'border-line-strong bg-hover text-ink-soft' },
};

export function StatusPill({ status }: { status: SessionStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-2xs font-medium',
        style.className,
      )}
    >
      <span
        className={cx('h-1.5 w-1.5 rounded-full bg-current', status === 'running' && 'live-dot')}
      />
      {style.label}
    </span>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className={cx('truncate text-xl font-semibold tabular-nums', tone ?? 'text-ink')}>
        {value}
      </div>
      <div className="mt-0.5 truncate text-2xs uppercase tracking-[0.08em] text-ink-soft">
        {label}
      </div>
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="py-6 text-center">
      <p className="text-sm text-ink-mid">{title}</p>
      {hint ? <p className="mt-1 text-xs text-ink-faint">{hint}</p> : null}
    </div>
  );
}

export function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function dayOf(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** "3 minutes ago" reads better than a timestamp for a list of recent work. */
export function relativeTime(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

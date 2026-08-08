import type { JSX } from 'react';
import type { ActivityKind, TurnStatus } from '@debrief/core';

/**
 * The colour budget.
 *
 * Colour pops out only while it is rare, so an interface that tints every
 * category ends up with no emphasis at all — which is exactly what a wall of
 * eight-coloured rows feels like. Three tones earn their place because each one
 * means "look here": something broke, something is waiting on you, something in
 * your repository changed. Everything else is grey and the icon carries the
 * category, since shape is a categorical channel and hue is a scarce one.
 */
export type Tone = 'neutral' | 'change' | 'alert' | 'wait';

export interface ToneStyle {
  /** Foreground for glyphs and labels. */
  text: string;
  /** Solid fill for dots, bars and strip segments. */
  fill: string;
  /** Hairline border. */
  ring: string;
  /** Translucent wash for the rare case that needs a whole surface tinted. */
  soft: string;
}

export const TONE: Record<Tone, ToneStyle> = {
  neutral: {
    text: 'text-ink-soft',
    fill: 'bg-line-strong',
    ring: 'border-line',
    soft: 'bg-hover',
  },
  change: {
    text: 'text-[var(--color-mark)]',
    fill: 'bg-[var(--color-mark)]',
    ring: 'border-[color-mix(in_srgb,var(--color-mark)_40%,transparent)]',
    soft: 'bg-[color-mix(in_srgb,var(--color-mark)_10%,transparent)]',
  },
  alert: {
    text: 'text-rose-600 dark:text-rose-400',
    fill: 'bg-rose-500 dark:bg-rose-400',
    ring: 'border-rose-500/40',
    soft: 'bg-rose-500/[0.07]',
  },
  wait: {
    text: 'text-amber-600 dark:text-amber-400',
    fill: 'bg-amber-500 dark:bg-amber-400',
    ring: 'border-amber-500/40',
    soft: 'bg-amber-500/[0.07]',
  },
};

interface KindStyle {
  label: string;
  tone: Tone;
  icon: JSX.Element;
}

const stroke = {
  fill: 'none',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const KIND_STYLES: Record<ActivityKind, KindStyle> = {
  PROMPT: {
    label: 'Prompt',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="M4 6h12M4 10h8M4 14h10" />
      </svg>
    ),
  },
  PLAN: {
    label: 'Thinking',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="M10 3a4.5 4.5 0 0 0-2.6 8.2V13h5.2v-1.8A4.5 4.5 0 0 0 10 3Z" />
        <path d="M8.2 15.5h3.6M8.8 17.5h2.4" />
      </svg>
    ),
  },
  READ: {
    label: 'Reading',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="M10 5.5S8.2 4 5.5 4 3 4.6 3 4.6v10S3.4 14 5.5 14 10 15.5 10 15.5m0-10S11.8 4 14.5 4 17 4.6 17 4.6v10S16.6 14 14.5 14 10 15.5 10 15.5m0-10v10" />
      </svg>
    ),
  },
  EDIT: {
    label: 'Editing',
    tone: 'change',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="m12.5 3.8 3.7 3.7L7.7 16l-4.2.5.5-4.2 8.5-8.5Z" />
        <path d="m11 5.3 3.7 3.7" />
      </svg>
    ),
  },
  SEARCH: {
    label: 'Searching',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <circle cx="9" cy="9" r="5" />
        <path d="m13 13 4 4" />
      </svg>
    ),
  },
  COMMAND: {
    label: 'Commands',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="m4 6 4 4-4 4M10.5 14H16" />
      </svg>
    ),
  },
  TEST: {
    label: 'Testing',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="M8 3h4M9 3v5.2L5.2 15A1.5 1.5 0 0 0 6.5 17h7a1.5 1.5 0 0 0 1.3-2L11 8.2V3" />
        <path d="M6.8 12.5h6.4" />
      </svg>
    ),
  },
  AGENT: {
    label: 'Subagents',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <rect x="4" y="6.5" width="12" height="9" rx="2.5" />
        <path d="M10 3v3.5M7.5 10.5h.01M12.5 10.5h.01" />
      </svg>
    ),
  },
  QUESTION: {
    label: 'Questions',
    tone: 'wait',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <path d="M7.7 7.4A2.4 2.4 0 1 1 10 10.4V12" />
        <path d="M10 15.2h.01" />
        <circle cx="10" cy="10" r="7.2" />
      </svg>
    ),
  },
  ERROR: {
    label: 'Errors',
    tone: 'alert',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <circle cx="10" cy="10" r="7.2" />
        <path d="M10 6.3v4.4M10 13.6h.01" />
      </svg>
    ),
  },
  COMPLETE: {
    label: 'Complete',
    tone: 'neutral',
    icon: (
      <svg viewBox="0 0 20 20" stroke="currentColor" {...stroke}>
        <circle cx="10" cy="10" r="7.2" />
        <path d="m6.8 10.2 2.2 2.2 4.2-4.6" />
      </svg>
    ),
  },
};

export function kindStyle(kind: ActivityKind): KindStyle {
  return KIND_STYLES[kind] ?? KIND_STYLES.COMMAND;
}

/**
 * How something went outranks what it was: a failed read is a failure first and
 * reading second, so status wins over kind whenever the two disagree.
 */
export function toneOf(kind: ActivityKind, status?: 'ok' | 'failed' | 'running'): Tone {
  if (status === 'failed') return 'alert';
  if (status === 'running') return 'wait';
  return kindStyle(kind).tone;
}

/** A chapter is worth a colour when it broke, when it blocks, or when it changed the repo. */
export function turnTone(status: TurnStatus, changedFiles: number): Tone {
  if (status === 'failed') return 'alert';
  if (status === 'waiting' || status === 'running') return 'wait';
  return changedFiles > 0 ? 'change' : 'neutral';
}

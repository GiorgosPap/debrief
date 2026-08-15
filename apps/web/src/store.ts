import { create } from 'zustand';
import type { SessionMeta, SessionView, Turn } from '@debrief/core';
import { fetchSession, fetchSessions, watchSession, watchSessions } from './api.js';
import type { Subscription } from './api.js';
import { LAB_EXPERIMENTS } from './lab/catalog.js';

/**
 * One control instead of eight filters.
 *
 * The old chip row asked the reader to make eight decisions before they had
 * read anything. A single axis — how much detail — covers the same ground,
 * because nobody wants "everything except reads": they want less, or they want
 * all of it.
 */
export type Density = 'summary' | 'normal' | 'everything';

/**
 * How the open session is shown. Story = timeline, Chat = thread, Map = blast
 * radius, Advanced = the fleet/single-agent experiment catalog.
 */
export type SessionLens = 'story' | 'chat' | 'map' | 'advanced';

const LENS_KEY = 'debrief-session-lens';
const ADVANCED_VIEW_KEY = 'debrief-lab-experiment';

function storedLens(): SessionLens {
  try {
    const value = localStorage.getItem(LENS_KEY);
    if (value === 'story' || value === 'chat' || value === 'map' || value === 'advanced') {
      return value;
    }
  } catch {
    // Private browsing should not break the app.
  }
  return 'story';
}

function storedAdvancedExperiment(): string {
  try {
    const value = localStorage.getItem(ADVANCED_VIEW_KEY);
    if (value && LAB_EXPERIMENTS.some((entry) => entry.id === value)) return value;
  } catch {
    // ignore
  }
  return 'scan-funnel';
}

export interface DensityRule {
  label: string;
  /** How many steps survive inside an open chapter. */
  activityLimit: number;
  /** How many events survive inside an expanded step. */
  eventLimit: number;
  /** Thinking and chat are the agent talking to itself; they fold first. */
  hideNarration: boolean;
}

const ALL = Number.POSITIVE_INFINITY;

export const DENSITY: Record<Density, DensityRule> = {
  summary: { label: 'Summary', activityLimit: 4, eventLimit: 2, hideNarration: true },
  normal: { label: 'Detail', activityLimit: ALL, eventLimit: 4, hideNarration: false },
  everything: { label: 'Everything', activityLimit: ALL, eventLimit: ALL, hideNarration: false },
};

interface FlowState {
  sessions: SessionMeta[];
  selectedId?: string;
  view?: SessionView;
  loading: boolean;
  connected: boolean;
  error?: string;
  openTurns: Set<string>;
  openActivities: Set<string>;
  density: Density;
  problemsOnly: boolean;
  lens: SessionLens;
  advancedExperiment: string;
  init: () => void;
  select: (id: string) => void;
  toggleTurn: (id: string) => void;
  openTurn: (id: string) => void;
  toggleActivity: (id: string) => void;
  setDensity: (density: Density) => void;
  setProblemsOnly: (value: boolean) => void;
  setAllTurns: (open: boolean) => void;
  setLens: (lens: SessionLens) => void;
  setAdvancedExperiment: (id: string) => void;
}

let listSubscription: Subscription | undefined;
let sessionSubscription: Subscription | undefined;

/**
 * Disclosure by exception: a chapter opens itself only if it broke or is
 * blocked on the reader. Everything that went fine stays shut, which is what
 * makes the page short enough to read.
 */
function defaultOpen(turns: Turn[]): Set<string> {
  const open = new Set<string>();
  for (const turn of turns) {
    if (turn.status !== 'ok') open.add(turn.id);
  }
  return open;
}

export const useFlow = create<FlowState>((set, get) => ({
  sessions: [],
  loading: true,
  connected: false,
  openTurns: new Set<string>(),
  openActivities: new Set<string>(),
  // Summary is the default so the first read is a story, not a ledger.
  density: 'summary',
  problemsOnly: false,
  lens: storedLens(),
  advancedExperiment: storedAdvancedExperiment(),

  init: () => {
    listSubscription?.close();

    void fetchSessions()
      .then((sessions) => {
        set({ sessions, loading: false, error: undefined });
        // Prefer something that needs attention over the newest quiet session.
        if (!get().selectedId) {
          const first =
            sessions.find((session) => session.inbox === 'primary') ??
            sessions.find((session) => session.inbox === 'important') ??
            sessions[0];
          if (first) get().select(first.id);
        }
      })
      .catch((error: unknown) => set({ loading: false, error: String(error) }));

    listSubscription = watchSessions(
      (sessions) => set({ sessions }),
      (connected) => set({ connected }),
    );
  },

  select: (id) => {
    if (get().selectedId === id) return;
    sessionSubscription?.close();
    set({
      selectedId: id,
      view: undefined,
      openTurns: new Set<string>(),
      openActivities: new Set<string>(),
      problemsOnly: false,
    });

    void fetchSession(id)
      .then((view) => {
        // A slow response for a session the user already left must not win.
        if (get().selectedId !== id) return;
        set({ view, openTurns: defaultOpen(view.turns) });
      })
      .catch((error: unknown) => set({ error: String(error) }));

    sessionSubscription = watchSession(id, (view) => {
      // Live updates must not re-close chapters the reader just opened, so the
      // default disclosure is only computed on first load.
      if (get().selectedId === view.meta.id) set({ view });
    });
  },

  toggleTurn: (id) =>
    set((state) => {
      const openTurns = new Set(state.openTurns);
      if (!openTurns.delete(id)) openTurns.add(id);
      return { openTurns };
    }),

  openTurn: (id) =>
    set((state) => ({ openTurns: new Set(state.openTurns).add(id) })),

  toggleActivity: (id) =>
    set((state) => {
      const openActivities = new Set(state.openActivities);
      if (!openActivities.delete(id)) openActivities.add(id);
      return { openActivities };
    }),

  setDensity: (density) => set({ density }),

  setProblemsOnly: (problemsOnly) => set({ problemsOnly }),

  setAllTurns: (open) =>
    set((state) => ({
      openTurns: open ? new Set((state.view?.turns ?? []).map((turn) => turn.id)) : new Set<string>(),
    })),

  setLens: (lens) => {
    try {
      localStorage.setItem(LENS_KEY, lens);
    } catch {
      // Remembering the lens is a nicety.
    }
    set({ lens });
  },

  setAdvancedExperiment: (id) => {
    try {
      localStorage.setItem(ADVANCED_VIEW_KEY, id);
    } catch {
      // ignore
    }
    set({ advancedExperiment: id });
  },
}));

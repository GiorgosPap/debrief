import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'command';

const THEMES: Theme[] = ['light', 'dark', 'command'];
const STORAGE_KEY = 'debrief-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function storedTheme(): Theme | undefined {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return (THEMES as string[]).includes(value ?? '') ? (value as Theme) : undefined;
  } catch {
    // Private browsing and blocked storage should not break the app.
    return undefined;
  }
}

function apply(theme: Theme): void {
  // `command` builds on the dark palette (Tailwind's `dark:` utility classes
  // still need to fire), then layers its own colours and type on top via the
  // `.command` class.
  document.documentElement.classList.toggle('dark', theme === 'dark' || theme === 'command');
  document.documentElement.classList.toggle('command', theme === 'command');
}

interface ThemeState {
  theme: Theme;
  /** True once the user has picked a theme instead of inheriting the OS one. */
  explicit: boolean;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  // The inline script in index.html has already applied a theme by now, so
  // reading it back avoids a flash of the wrong colours on first paint.
  theme: document.documentElement.classList.contains('command')
    ? 'command'
    : document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light',
  explicit: storedTheme() !== undefined,

  setTheme: (theme) => {
    apply(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Remembering the choice is a nicety, not a requirement.
    }
    set({ theme, explicit: true });
  },

  toggle: () => {
    const next = THEMES[(THEMES.indexOf(get().theme) + 1) % THEMES.length] ?? 'light';
    get().setTheme(next);
  },
}));

// Follow the OS, but only until the user expresses a preference of their own.
window.matchMedia?.(DARK_QUERY).addEventListener('change', (event) => {
  if (useTheme.getState().explicit) return;
  const theme: Theme = event.matches ? 'dark' : 'light';
  apply(theme);
  useTheme.setState({ theme });
});

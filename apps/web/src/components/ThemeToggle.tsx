import { useTheme, type Theme } from '../theme.js';
import { cx, FOCUS_RING } from './ui.js';

const NEXT_LABEL: Record<Theme, string> = {
  light: 'Switch to dark theme',
  dark: 'Switch to command-console theme',
  command: 'Switch to light theme',
};

const CURRENT_LABEL: Record<Theme, string> = {
  light: 'Light theme',
  dark: 'Dark theme',
  command: 'Command console theme',
};

export function ThemeToggle() {
  const theme = useTheme((state) => state.theme);
  const toggle = useTheme((state) => state.toggle);

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={NEXT_LABEL[theme]}
      title={CURRENT_LABEL[theme]}
      className={cx(
        'rounded-md p-1.5 text-ink-soft transition-colors hover:bg-hover hover:text-ink-body',
        FOCUS_RING,
      )}
    >
      <svg
        viewBox="0 0 20 20"
        className="h-3.5 w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {theme === 'dark' ? (
          <path d="M16 11.4A6.4 6.4 0 0 1 8.6 4a6.4 6.4 0 1 0 7.4 7.4Z" />
        ) : theme === 'command' ? (
          <>
            <circle cx="10" cy="10" r="7" />
            <circle cx="10" cy="10" r="1.4" fill="currentColor" stroke="none" />
            <path d="M10 3v2.4M10 14.6V17M17 10h-2.4M5.4 10H3" />
          </>
        ) : (
          <>
            <circle cx="10" cy="10" r="3.4" />
            <path d="M10 2.6v1.8M10 15.6v1.8M17.4 10h-1.8M4.4 10H2.6M15.2 4.8l-1.3 1.3M6.1 13.9l-1.3 1.3M15.2 15.2l-1.3-1.3M6.1 6.1 4.8 4.8" />
          </>
        )}
      </svg>
    </button>
  );
}

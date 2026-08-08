/** Text tidying shared by the parser and the label builders. */

const WRAPPER_TAGS = [
  'system-reminder',
  'local-command-stdout',
  'local-command-stderr',
  'command-message',
  'command-name',
];

/**
 * Turns a raw user prompt into something displayable.
 *
 * Slash commands arrive wrapped in `<command-name>` / `<command-args>` tags and
 * hook output arrives in `<system-reminder>` blocks; both are noise for a reader
 * trying to remember what they asked for.
 */
export function cleanPrompt(input: string): string {
  let text = input;

  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text);
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(text);
  if (args?.[1]?.trim()) {
    text = `${name?.[1]?.trim() ?? ''} ${args[1].trim()}`.trim();
  } else {
    for (const tag of WRAPPER_TAGS) {
      text = text.replace(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, 'g'), ' ');
    }
    text = text.replace(/<command-args>\s*<\/command-args>/g, ' ');
  }

  text = text.replace(/^Caveat:[\s\S]*?(?=\n\n|$)/, ' ');
  return collapse(text);
}

export function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function firstSentence(text: string, max = 160): string {
  const clean = collapse(text);
  if (!clean) return '';
  const stop = /[.!?](\s|$)/.exec(clean);
  const sentence = stop ? clean.slice(0, stop.index + 1) : clean;
  return truncate(sentence, max);
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(max - 1, 0)).trimEnd()}…`;
}

/** Makes an absolute path readable by expressing it relative to the project. */
export function relativize(filePath: string, cwd: string): string {
  if (!filePath) return filePath;
  if (cwd && filePath.startsWith(`${cwd}/`)) return filePath.slice(cwd.length + 1);
  if (cwd && filePath === cwd) return '.';
  const home = process.env.HOME;
  if (home && filePath.startsWith(`${home}/`)) return `~/${filePath.slice(home.length + 1)}`;
  return filePath;
}

export function basename(filePath: string): string {
  const parts = filePath.split('/');
  return parts[parts.length - 1] ?? filePath;
}

export function dirname(filePath: string): string {
  const parts = filePath.split('/');
  parts.pop();
  return parts.join('/');
}

/** "3 files" / "1 file" without the caller needing a ternary each time. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/** First line of a shell command, with line continuations folded away. */
export function shortCommand(command: string, max = 72): string {
  const single = command.replace(/\\\n/g, ' ').split('\n')[0] ?? command;
  return truncate(collapse(single), max);
}

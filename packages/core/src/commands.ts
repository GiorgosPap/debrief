import { detectTestCommand } from './tests.js';

export type CommandIntent = 'test' | 'inspect' | 'search' | 'run';

/**
 * Shell commands are the majority of a typical session, and most of them are
 * the agent looking around (`ls`, `cat`, `rg`) rather than doing something.
 * Separating the two is what keeps the timeline from being one long amber
 * "Running commands" smear.
 */
const SEARCH_TOOLS = new Set(['rg', 'grep', 'egrep', 'ag', 'ack', 'find', 'fd', 'locate']);

const VIEW_TOOLS = new Set([
  'cat',
  'bat',
  'head',
  'tail',
  'less',
  'more',
  'ls',
  'tree',
  'wc',
  'stat',
  'file',
  'du',
  'df',
  'pwd',
  'which',
  'type',
  'jq',
  'yq',
  'sed',
  'awk',
  'cut',
  'sort',
  'uniq',
  'diff',
  'basename',
  'dirname',
  'realpath',
  'date',
  'env',
  'uname',
  // Agents print `echo` separators between inspections constantly; on its own
  // echo writes nothing, and `echo x > file` is caught as a mutation below.
  'echo',
  'printf',
]);

const READONLY_GIT = new Set(['status', 'diff', 'log', 'show', 'branch', 'blame', 'remote']);

/** Anything here means the command changed something, so it is never "reading". */
const MUTATION = [
  // A redirect into a real file. `2>&1` and `2>/dev/null` write nothing.
  />>?\s*(?!&|\/dev\/null)[^\s]/,
  /\b(rm|mv|cp|mkdir|rmdir|touch|chmod|chown|ln|kill|pkill)\s/,
  /\bsed\s+-i\b/,
  /\bgit\s+(commit|add|push|pull|checkout|switch|reset|revert|stash|merge|rebase|tag|clean|apply|cherry-pick)\b/,
  /\b(npm|pnpm|yarn|bun|pip|pip3|poetry|uv|cargo|go|brew|apt|apt-get)\s+(i|install|add|remove|uninstall|update|upgrade|build|publish)\b/,
  /\b(docker|kubectl|terraform|make)\b/,
  /\bpython3?\s+[^|]*\.py\b/,
];

export function classifyCommand(command: string): CommandIntent {
  const normalized = stripDirectoryPrefix(command.replace(/\s+/g, ' ').trim());
  if (detectTestCommand(normalized)) return 'test';
  if (MUTATION.some((pattern) => pattern.test(normalized))) return 'run';
  // `node --version`, `pytest --help`: asking a tool about itself changes nothing.
  if (/\s(-v|-h|--version|--help)\b/.test(normalized)) return 'inspect';

  const first = firstToken(normalized);
  if (!first) return 'run';
  if (SEARCH_TOOLS.has(first)) return 'search';

  if (first === 'git') {
    const sub = normalized.split(/\s+/)[1];
    return sub && READONLY_GIT.has(sub) ? 'inspect' : 'run';
  }

  return VIEW_TOOLS.has(first) ? 'inspect' : 'run';
}

/** `cd some/dir && ls` is an `ls`, so the navigation prefix is dropped. */
function stripDirectoryPrefix(command: string): string {
  return command.replace(/^cd\s+[^\s;&|]+\s*(?:&&|;)\s*/i, '');
}

/** Skips `env VAR=x` style prefixes to find the binary actually invoked. */
function firstToken(command: string): string | undefined {
  for (const token of command.split(/\s+/)) {
    if (!token || token.includes('=')) continue;
    return token.split('/').pop();
  }
  return undefined;
}

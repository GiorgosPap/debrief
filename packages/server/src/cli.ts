#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { formatDuration, plural } from '@debrief/core';
import type { AgentEvent } from '@debrief/core';
import { startServer } from './index.js';
import { SessionStore } from './store.js';
import { discoverSessions, projectsDir } from './discover.js';

const HELP = `debrief — a visual viewer for Claude Code sessions

Usage
  debrief start [--port <n>] [--no-open]   Serve the timeline UI
  debrief list                             List discovered sessions
  debrief tail [<session-id>]              Stream parsed events to stdout
  debrief --help

Sessions are read from ${projectsDir()} (override with CLAUDE_CONFIG_DIR).
`;

const COLOR = {
  dim: (text: string) => paint(text, '2'),
  bold: (text: string) => paint(text, '1'),
  green: (text: string) => paint(text, '32'),
  yellow: (text: string) => paint(text, '33'),
  red: (text: string) => paint(text, '31'),
  blue: (text: string) => paint(text, '34'),
  magenta: (text: string) => paint(text, '35'),
};

function paint(text: string, code: string): string {
  return process.stdout.isTTY ? `\u001B[${code}m${text}\u001B[0m` : text;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv[0] ?? 'start';

  if (command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(HELP);
    return;
  }

  switch (command) {
    case 'start':
      await commandStart(argv.slice(1));
      return;
    case 'list':
      await commandList();
      return;
    case 'tail':
      await commandTail(argv[1]);
      return;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${HELP}`);
      process.exitCode = 1;
  }
}

async function commandStart(args: string[]): Promise<void> {
  const portArg = args.indexOf('--port');
  const port = portArg >= 0 ? Number(args[portArg + 1]) : undefined;
  const open = !args.includes('--no-open');

  const server = await startServer({ port: Number.isFinite(port) ? port : undefined });
  const sessions = await discoverSessions();

  process.stdout.write(
    `\n  ${COLOR.bold('Debrief')} ${COLOR.dim('· visual session viewer')}\n\n` +
      `  ${COLOR.green('▸')} ${server.url}\n` +
      `  ${COLOR.dim(`watching ${projectsDir()}`)}\n` +
      `  ${COLOR.dim(`${plural(sessions.length, 'session')} found`)}\n\n` +
      `  ${COLOR.dim('Ctrl+C to stop')}\n\n`,
  );

  if (open) openBrowser(server.url);

  let stopping = false;
  const shutdown = () => {
    if (stopping) {
      // Second Ctrl+C: do not wait on graceful drain.
      process.exit(1);
    }
    stopping = true;
    process.stdout.write(COLOR.dim('\n  stopping…\n'));

    const force = setTimeout(() => process.exit(1), 2000);
    force.unref?.();

    void server
      .close()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(force);
        process.exit(0);
      });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

async function commandList(): Promise<void> {
  const store = new SessionStore();
  const sessions = await store.listSessions();
  store.close();

  if (!sessions.length) {
    process.stdout.write(`No sessions found in ${projectsDir()}\n`);
    return;
  }

  for (const session of sessions) {
    const when = new Date(session.updatedAt).toLocaleString();
    process.stdout.write(
      `${COLOR.bold(session.title)}\n` +
        `  ${COLOR.dim(session.id)}  ${COLOR.blue(session.project)}  ${statusTag(session.status)}\n` +
        `  ${COLOR.dim(`${when} · ${plural(session.eventCount, 'event')} · ${plural(session.activityCount, 'activity', 'activities')}`)}\n\n`,
    );
  }
}

function statusTag(status: string): string {
  if (status === 'running') return COLOR.yellow('● running');
  if (status === 'failed') return COLOR.red('● failed');
  if (status === 'completed') return COLOR.green('● completed');
  return COLOR.dim('● idle');
}

/**
 * The Day-1 capability: prove the pipeline works without any UI by streaming
 * normalized events as Claude writes them.
 */
async function commandTail(sessionId?: string): Promise<void> {
  const sessions = await discoverSessions();
  const target = sessionId
    ? sessions.find((session) => session.id === sessionId || session.id.startsWith(sessionId))
    : sessions[0];

  if (!target) {
    process.stderr.write(sessionId ? `Session not found: ${sessionId}\n` : 'No sessions found.\n');
    process.exitCode = 1;
    return;
  }

  const store = new SessionStore();
  const initial = await store.getSession(target.id);
  if (!initial) {
    process.stderr.write('Could not read session.\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    `\n  ${COLOR.bold(initial.meta.title)}\n  ${COLOR.dim(initial.meta.filePath)}\n\n`,
  );

  let printed = 0;
  const flush = (events: AgentEvent[]) => {
    for (const event of events.slice(printed)) process.stdout.write(formatEvent(event));
    printed = events.length;
  };

  flush(initial.activities.flatMap((activity) => activity.events));

  store.subscribe(target.id, (view) => {
    flush(view.activities.flatMap((activity) => activity.events));
  });

  process.stdout.write(COLOR.dim('\n  watching for new events… (Ctrl+C to stop)\n\n'));
  process.once('SIGINT', () => {
    store.close();
    process.exit(0);
  });
}

const TYPE_COLOR: Record<string, (text: string) => string> = {
  PROMPT: COLOR.bold,
  THINKING: COLOR.dim,
  MESSAGE: (text) => text,
  READ: COLOR.blue,
  WRITE: COLOR.green,
  SEARCH: COLOR.magenta,
  COMMAND: COLOR.yellow,
  TEST: COLOR.magenta,
  ERROR: COLOR.red,
  AGENT: COLOR.blue,
  QUESTION: COLOR.yellow,
  WEB: COLOR.magenta,
};

function formatEvent(event: AgentEvent): string {
  const time = new Date(event.timestamp).toLocaleTimeString();
  const paintType = TYPE_COLOR[event.type] ?? ((text: string) => text);
  const badge = paintType(event.type.padEnd(8));
  const mark = event.status === 'error' ? COLOR.red('✗') : event.status === 'pending' ? COLOR.dim('·') : ' ';
  const duration = event.durationMs ? COLOR.dim(` (${formatDuration(event.durationMs)})`) : '';
  return `  ${COLOR.dim(time)}  ${badge} ${mark} ${event.title}${duration}\n`;
}

function openBrowser(url: string): void {
  const command =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try {
    spawn(command, [url], { stdio: 'ignore', detached: true }).unref();
  } catch {
    // Opening a browser is a convenience, never a failure condition.
  }
}

void main();

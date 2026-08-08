import type { AgentEvent, FileStat } from './types.js';

/**
 * Weights behind the heatmap.
 *
 * A file the agent rewrote matters far more than one it skimmed, so edits
 * dominate. The MVP has no import graph, so "mentioned in a shell command"
 * stands in for the spec's dependency count.
 */
const WEIGHT = { edit: 3, read: 1, mention: 1 };

export function buildHeatmap(events: AgentEvent[]): FileStat[] {
  const stats = new Map<string, FileStat>();

  const touch = (path: string): FileStat => {
    let stat = stats.get(path);
    if (!stat) {
      stat = { path, reads: 0, edits: 0, mentions: 0, importance: 0 };
      stats.set(path, stat);
    }
    return stat;
  };

  for (const event of events) {
    // meta.filePath is only set by real file tools, so shell command lines
    // never leak in as if they were paths.
    const path = event.meta?.filePath;
    if (!path) continue;
    if (event.type === 'READ') touch(path).reads += 1;
    else if (event.type === 'WRITE') touch(path).edits += 1;
  }

  // Second pass: only count command mentions of files we already know about,
  // otherwise every flag and directory in a shell line becomes a "file".
  const known = [...stats.keys()];
  for (const event of events) {
    const command = event.meta?.command;
    if (!command) continue;
    for (const path of known) {
      if (command.includes(path)) touch(path).mentions += 1;
    }
  }

  for (const stat of stats.values()) {
    stat.importance =
      stat.edits * WEIGHT.edit + stat.reads * WEIGHT.read + stat.mentions * WEIGHT.mention;
  }

  return [...stats.values()].sort(
    (a, b) => b.importance - a.importance || a.path.localeCompare(b.path),
  );
}

const SENSITIVE =
  /(auth|login|password|passwd|secret|token|credential|crypto|session|permission|acl|payment|billing|invoice|migration|schema|\.env|security)/i;

export function isSensitive(path: string): boolean {
  return SENSITIVE.test(path);
}

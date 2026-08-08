import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export interface SessionFile {
  id: string;
  filePath: string;
  /** Claude's encoded project folder name, e.g. "-Users-me-dev-app". */
  projectSlug: string;
  sizeBytes: number;
  updatedAt: string;
  mtimeMs: number;
}

/** Honours CLAUDE_CONFIG_DIR so non-default installs still work. */
export function claudeHome(): string {
  return process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), '.claude');
}

export function projectsDir(): string {
  return path.join(claudeHome(), 'projects');
}

/**
 * Finds every session transcript on disk, newest first.
 *
 * Only top-level `*.jsonl` files count: the nested `<session>/subagents/`
 * transcripts are part of their parent session, not sessions of their own.
 */
export async function discoverSessions(root = projectsDir()): Promise<SessionFile[]> {
  let projects: string[];
  try {
    projects = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }

  const found: SessionFile[] = [];
  for (const slug of projects) {
    const dir = path.join(root, slug);
    let entries: string[];
    try {
      entries = (await readdir(dir, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map((entry) => entry.name);
    } catch {
      continue;
    }

    for (const name of entries) {
      const filePath = path.join(dir, name);
      try {
        const info = await stat(filePath);
        if (info.size === 0) continue;
        found.push({
          id: name.replace(/\.jsonl$/, ''),
          filePath,
          projectSlug: slug,
          sizeBytes: info.size,
          updatedAt: new Date(info.mtimeMs).toISOString(),
          mtimeMs: info.mtimeMs,
        });
      } catch {
        // A session can vanish mid-scan; skipping it is the right answer.
      }
    }
  }

  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/**
 * Best-effort decode of the encoded project folder name. The real working
 * directory comes from the transcript itself; this is only a fallback for
 * files that are empty or unreadable.
 */
export function decodeProjectSlug(slug: string): string {
  return slug.startsWith('-') ? `/${slug.slice(1).replace(/-/g, '/')}` : slug.replace(/-/g, '/');
}

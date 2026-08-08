import { open, stat } from 'node:fs/promises';
import { SessionParser, buildSessionView } from '@debrief/core';
import type { SessionMeta, SessionView } from '@debrief/core';
import { decodeProjectSlug, discoverSessions, projectsDir } from './discover.js';
import type { SessionFile } from './discover.js';

/** A session touched this recently is treated as still running. */
const LIVE_WINDOW_MS = 90_000;
const POLL_MS = 500;

interface Tracked {
  file: SessionFile;
  parser: SessionParser;
  /** Byte offset already fed to the parser. */
  offset: number;
  /** Trailing bytes of a line that has not been newline-terminated yet. */
  remainder: string;
  view: SessionView;
}

type Listener = (view: SessionView) => void;

/**
 * Owns every parsed session and keeps the live one up to date.
 *
 * Transcripts are append-only, so updates are read as a tail from the last
 * byte offset rather than by re-parsing megabytes on every keystroke.
 */
export class SessionStore {
  private readonly tracked = new Map<string, Tracked>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly listListeners = new Set<(sessions: SessionMeta[]) => void>();
  private timer?: NodeJS.Timeout;
  private lastListSignature = '';

  constructor(private readonly root: string = projectsDir()) {}

  async listSessions(): Promise<SessionMeta[]> {
    const files = await discoverSessions(this.root);
    const metas: SessionMeta[] = [];
    for (const file of files) {
      const tracked = await this.load(file);
      if (tracked) metas.push(tracked.view.meta);
    }
    return metas;
  }

  async getSession(id: string): Promise<SessionView | undefined> {
    const file = (await discoverSessions(this.root)).find((entry) => entry.id === id);
    if (!file) return undefined;
    const tracked = await this.load(file);
    return tracked?.view;
  }

  subscribe(id: string, listener: Listener): () => void {
    const set = this.listeners.get(id) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(id, set);
    this.ensurePolling();
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(id);
      this.maybeStopPolling();
    };
  }

  subscribeToList(listener: (sessions: SessionMeta[]) => void): () => void {
    this.listListeners.add(listener);
    this.ensurePolling();
    return () => {
      this.listListeners.delete(listener);
      this.maybeStopPolling();
    };
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async load(file: SessionFile): Promise<Tracked | undefined> {
    const existing = this.tracked.get(file.id);

    if (existing) {
      const grew = file.sizeBytes > existing.offset;
      const shrank = file.sizeBytes < existing.offset;
      if (!grew && !shrank) {
        // Even with no new bytes, liveness decays with wall-clock time.
        existing.view = this.render(existing);
        return existing;
      }
      if (shrank) this.tracked.delete(file.id);
      else {
        existing.file = file;
        await this.readTail(existing);
        existing.view = this.render(existing);
        return existing;
      }
    }

    const tracked: Tracked = {
      file,
      parser: new SessionParser(),
      offset: 0,
      remainder: '',
      view: undefined as unknown as SessionView,
    };
    try {
      await this.readTail(tracked);
    } catch {
      return undefined;
    }
    tracked.view = this.render(tracked);
    this.tracked.set(file.id, tracked);
    return tracked;
  }

  private async readTail(tracked: Tracked): Promise<void> {
    const handle = await open(tracked.file.filePath, 'r');
    try {
      const info = await handle.stat();
      if (info.size <= tracked.offset) return;
      const length = info.size - tracked.offset;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, tracked.offset);
      tracked.offset = info.size;

      const chunk = tracked.remainder + buffer.toString('utf8');
      const lines = chunk.split('\n');
      tracked.remainder = lines.pop() ?? '';
      for (const line of lines) tracked.parser.push(line);
    } finally {
      await handle.close();
    }
  }

  private render(tracked: Tracked): SessionView {
    const parsed = tracked.parser.snapshot();
    if (!parsed.cwd) parsed.cwd = decodeProjectSlug(tracked.file.projectSlug);
    return buildSessionView({
      parsed,
      filePath: tracked.file.filePath,
      sizeBytes: tracked.file.sizeBytes,
      updatedAt: tracked.file.updatedAt,
      isLive: Date.now() - tracked.file.mtimeMs < LIVE_WINDOW_MS,
    });
  }

  private ensurePolling(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.poll();
    }, POLL_MS);
    this.timer.unref?.();
  }

  private maybeStopPolling(): void {
    if (this.listeners.size || this.listListeners.size) return;
    this.close();
  }

  /**
   * fs.watch is unreliable for appends across platforms and network volumes,
   * so a cheap stat poll is used instead — it only runs while someone watches.
   */
  private async poll(): Promise<void> {
    for (const [id, set] of this.listeners) {
      if (!set.size) continue;
      const tracked = this.tracked.get(id);
      if (!tracked) continue;
      try {
        const info = await stat(tracked.file.filePath);
        const changed = info.size !== tracked.file.sizeBytes || info.mtimeMs !== tracked.file.mtimeMs;
        const stillLive = Date.now() - info.mtimeMs < LIVE_WINDOW_MS;
        if (!changed && !stillLive) continue;

        tracked.file = {
          ...tracked.file,
          sizeBytes: info.size,
          mtimeMs: info.mtimeMs,
          updatedAt: new Date(info.mtimeMs).toISOString(),
        };
        if (info.size < tracked.offset) {
          tracked.parser = new SessionParser();
          tracked.offset = 0;
          tracked.remainder = '';
        }
        if (changed) await this.readTail(tracked);
        tracked.view = this.render(tracked);
        for (const listener of set) listener(tracked.view);
      } catch {
        // File disappeared; subscribers keep their last known view.
      }
    }

    if (this.listListeners.size) {
      const sessions = await this.listSessions();
      const signature = sessions.map((s) => `${s.id}:${s.updatedAt}:${s.eventCount}`).join('|');
      if (signature !== this.lastListSignature) {
        this.lastListSignature = signature;
        for (const listener of this.listListeners) listener(sessions);
      }
    }
  }
}

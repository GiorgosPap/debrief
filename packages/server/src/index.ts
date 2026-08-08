import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { SessionStore } from './store.js';

export { SessionStore } from './store.js';
export * from './discover.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Works both from `dist/` (built) and `src/` (tsx dev). */
const WEB_DIST = path.resolve(here, '../../../apps/web/dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export interface ServerOptions {
  port?: number;
  host?: string;
  root?: string;
}

export interface RunningServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  const store = new SessionStore(options.root);

  const http = createHttpServer((req, res) => {
    handle(req, res, store).catch((error: unknown) => {
      sendJson(res, 500, { error: String(error) });
    });
  });

  const wss = new WebSocketServer({ server: http, path: '/ws' });
  wss.on('connection', (socket) => attachSocket(socket, store));
  // ws mirrors the HTTP server's errors onto itself; without a listener here a
  // busy port becomes an unhandled 'error' event instead of a retry.
  wss.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') console.error('[debrief] websocket error:', error);
  });

  const port = await listen(http, options.port ?? 4319, host);
  let closed = false;

  return {
    url: `http://${host}:${port}`,
    port,
    close: async () => {
      // Idempotent: Ctrl+C can fire more than once while we are draining.
      if (closed) return;
      closed = true;

      store.close();

      // Open browser tabs keep WebSockets alive, and http.close() waits for
      // every connection to end — so without this, SIGINT hangs forever and
      // each extra Ctrl+C stacks another close listener.
      for (const client of wss.clients) {
        try {
          client.terminate();
        } catch {
          // Already gone.
        }
      }

      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
        // ws.close can hang if a handshake is mid-flight.
        setTimeout(resolve, 500).unref?.();
      });

      await new Promise<void>((resolve) => {
        http.close(() => resolve());
        setTimeout(() => {
          // Last resort: drop leftover sockets so the process can exit.
          http.closeAllConnections?.();
          resolve();
        }, 1000).unref?.();
      });
    },
  };
}

/** Tries the requested port, then walks forward if it is taken. */
function listen(http: Server, port: number, host: string, attempt = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' && attempt < 20) {
        http.removeListener('error', onError);
        // A failed listen leaves the handle open; close before retrying so we
        // do not stack 'listening' / 'close' handlers on the same Server.
        http.close(() => {
          resolve(listen(http, port + 1, host, attempt + 1));
        });
        return;
      }
      reject(error);
    };
    http.once('error', onError);
    http.listen(port, host, () => {
      http.removeListener('error', onError);
      resolve(port);
    });
  });
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  store: SessionStore,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = url.pathname;

  if (route === '/api/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (route === '/api/sessions') {
    sendJson(res, 200, await store.listSessions());
    return;
  }

  const detail = /^\/api\/sessions\/([^/]+)$/.exec(route);
  if (detail?.[1]) {
    const view = await store.getSession(decodeURIComponent(detail[1]));
    if (!view) {
      sendJson(res, 404, { error: 'Session not found' });
      return;
    }
    sendJson(res, 200, view);
    return;
  }

  if (route.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Unknown endpoint' });
    return;
  }

  await serveStatic(route, res);
}

async function serveStatic(route: string, res: ServerResponse): Promise<void> {
  const relative = route === '/' ? 'index.html' : route.replace(/^\/+/, '');
  const target = path.resolve(WEB_DIST, relative);

  if (!target.startsWith(WEB_DIST)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  const file = await readIfFile(target);
  if (file) {
    res.writeHead(200, { 'content-type': MIME[path.extname(target)] ?? 'application/octet-stream' });
    res.end(file);
    return;
  }

  // Single-page app: unknown paths fall through to the shell.
  const shell = await readIfFile(path.join(WEB_DIST, 'index.html'));
  if (shell) {
    res.writeHead(200, { 'content-type': MIME['.html']! });
    res.end(shell);
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('UI not built. Run `npm run build` first, or use `npm run dev` for the dev server.');
}

async function readIfFile(target: string): Promise<Buffer | undefined> {
  try {
    const info = await stat(target);
    if (!info.isFile()) return undefined;
    return await readFile(target);
  } catch {
    return undefined;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function attachSocket(socket: WebSocket, store: SessionStore): void {
  let unsubscribe: (() => void) | undefined;

  const send = (message: unknown) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  socket.on('message', (data) => {
    let message: { type?: string; sessionId?: string };
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }

    unsubscribe?.();
    unsubscribe = undefined;

    if (message.type === 'watch-sessions') {
      void store.listSessions().then((sessions) => send({ type: 'sessions', sessions }));
      unsubscribe = store.subscribeToList((sessions) => send({ type: 'sessions', sessions }));
      return;
    }

    if (message.type === 'watch-session' && message.sessionId) {
      const id = message.sessionId;
      void store.getSession(id).then((view) => {
        if (view) send({ type: 'session', view });
      });
      unsubscribe = store.subscribe(id, (view) => send({ type: 'session', view }));
    }
  });

  socket.on('close', () => unsubscribe?.());
  socket.on('error', () => unsubscribe?.());
}

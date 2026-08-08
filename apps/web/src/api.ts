import type { SessionMeta, SessionView } from '@debrief/core';

type ServerMessage =
  | { type: 'sessions'; sessions: SessionMeta[] }
  | { type: 'session'; view: SessionView };

export async function fetchSessions(): Promise<SessionMeta[]> {
  const response = await fetch('/api/sessions');
  if (!response.ok) throw new Error(`Failed to load sessions (${response.status})`);
  return (await response.json()) as SessionMeta[];
}

export async function fetchSession(id: string): Promise<SessionView> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error(`Failed to load session (${response.status})`);
  return (await response.json()) as SessionView;
}

export interface Subscription {
  close: () => void;
}

/**
 * A self-healing websocket.
 *
 * The server is a local process the user may restart at will, so dropping the
 * connection should never mean reloading the page.
 */
function connect(
  request: Record<string, unknown>,
  onMessage: (message: ServerMessage) => void,
  onStatus?: (connected: boolean) => void,
): Subscription {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const open = () => {
    if (closed) return;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${protocol}://${window.location.host}/ws`);

    socket.onopen = () => {
      onStatus?.(true);
      socket?.send(JSON.stringify(request));
    };
    socket.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data as string) as ServerMessage);
      } catch {
        // Ignore malformed frames rather than tearing down the connection.
      }
    };
    socket.onclose = () => {
      onStatus?.(false);
      if (!closed) retry = setTimeout(open, 1500);
    };
    socket.onerror = () => socket?.close();
  };

  open();

  return {
    close: () => {
      closed = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    },
  };
}

export function watchSessions(
  onSessions: (sessions: SessionMeta[]) => void,
  onStatus?: (connected: boolean) => void,
): Subscription {
  return connect(
    { type: 'watch-sessions' },
    (message) => {
      if (message.type === 'sessions') onSessions(message.sessions);
    },
    onStatus,
  );
}

export function watchSession(id: string, onView: (view: SessionView) => void): Subscription {
  return connect({ type: 'watch-session', sessionId: id }, (message) => {
    if (message.type === 'session') onView(message.view);
  });
}

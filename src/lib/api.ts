import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  user: User,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await user.getIdToken();
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status);
  }

  return parsed as T;
}

export interface StreamEvent {
  type: string;
  payload: unknown;
  timestamp: string;
}

export function useGatewayWebSocket(
  user: User | null,
  onEvent: (event: StreamEvent) => void
) {
  const [wsConnected, setWsConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!user) {
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (cancelled) return;
      try {
        const token = await user.getIdToken();
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/ws/stream`;
        socket = new WebSocket(url);

        socket.onopen = () => {
          socket?.send(JSON.stringify({ type: 'auth', token }));
        };

        socket.onmessage = (msg) => {
          try {
            const event = JSON.parse(msg.data as string) as StreamEvent;
            if (event.type === 'auth_ok') {
              setWsConnected(true);
            }
            onEventRef.current(event);
          } catch {
            // Ignore malformed event
          }
        };

        socket.onclose = () => {
          setWsConnected(false);
          if (!cancelled) {
            reconnectTimer = setTimeout(() => {
              void connect();
            }, 5000);
          }
        };

        socket.onerror = () => {
          setWsConnected(false);
        };
      } catch {
        setWsConnected(false);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [user]);

  return { wsConnected };
}

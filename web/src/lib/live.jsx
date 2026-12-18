import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { API_BASE, getToken } from './api.js';
import { useAuth } from './auth.jsx';

/**
 * One SSE connection for the whole app, read with fetch() so the JWT goes in a header.
 * Components subscribe with useLiveEvents(handler).
 */
const LiveContext = createContext({ connected: false, subscribe: () => () => {} });

export function LiveProvider({ children }) {
  const { user } = useAuth();
  const [connected, setConnected] = useState(false);
  const handlers = useRef(new Set());

  useEffect(() => {
    if (!user) return undefined;
    let stopped = false;
    let controller;
    let retry = 1000;

    async function connect() {
      while (!stopped) {
        controller = new AbortController();
        try {
          const res = await fetch(`${API_BASE}/api/stream`, {
            headers: { Authorization: `Bearer ${getToken()}`, Accept: 'text/event-stream' },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
          setConnected(true);
          retry = 1000;
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += value;
            let idx;
            while ((idx = buf.indexOf('\n\n')) !== -1) {
              const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2);
              const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
              if (!data) continue;
              try {
                const msg = JSON.parse(data);
                if (msg.type) handlers.current.forEach((fn) => fn(msg));
              } catch { /* ignore malformed */ }
            }
          }
        } catch (err) {
          if (stopped || err.name === 'AbortError') return;
        }
        setConnected(false);
        if (stopped) return;
        await new Promise((r) => setTimeout(r, retry));
        retry = Math.min(retry * 2, 15000);
      }
    }
    connect();
    return () => { stopped = true; controller?.abort(); setConnected(false); };
  }, [user]);

  const subscribe = (fn) => { handlers.current.add(fn); return () => handlers.current.delete(fn); };
  return <LiveContext.Provider value={{ connected, subscribe }}>{children}</LiveContext.Provider>;
}

export function useLiveEvents(handler) {
  const { subscribe } = useContext(LiveContext);
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((msg) => ref.current(msg)), [subscribe]);
}

export const useLiveStatus = () => useContext(LiveContext).connected;

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { BoardSnapshot, ClientMessage, ServerMessage } from '../../shared/protocol';
import { backoff, reduceBoard } from './board-state';

export type Status = 'connecting' | 'open' | 'reconnecting' | 'gone';

/**
 * Conexión en vivo al tablero. Si se cae, reintenta con espera exponencial; al reconectar, el
 * servidor manda el tablero completo, así que no se pierde nada.
 */
export function useBoard(boardId: string) {
  const [board, dispatch] = useReducer(reduceBoard, null);
  const [status, setStatus] = useState<Status>('connecting');
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let attempt = 0;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(
        `${proto}://${location.host}/ws/boards/${encodeURIComponent(boardId)}`,
      );
      socket.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus('open');
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'error') setError(msg.message);
        else dispatch(msg);
      };
      ws.onclose = (e) => {
        socket.current = null;
        if (stopped) return;
        // 4401: sin sesión; 4404: no existe o no eres miembro. Reintentar no ayuda.
        if (e.code === 4401 || e.code === 4404) {
          setStatus('gone');
          return;
        }
        setStatus('reconnecting');
        retry = setTimeout(connect, backoff(attempt++));
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, [boardId]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socket.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setError('Sin conexión; reintentando…');
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  return { board: board as BoardSnapshot | null, status, error, send };
}

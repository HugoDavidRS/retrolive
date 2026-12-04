import { useSyncExternalStore } from 'react';

/** Enrutador mínimo con la History API: suficiente para cuatro pantallas. */
const listeners = new Set<() => void>();

export function navigate(path: string, replace = false): void {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  listeners.forEach((l) => l());
}

window.addEventListener('popstate', () => listeners.forEach((l) => l()));

export function usePath(): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => location.pathname,
  );
}

export type Route =
  | { name: 'home' }
  | { name: 'board'; id: string }
  | { name: 'join'; code: string }
  | { name: 'not-found' };

export function matchRoute(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  const board = /^\/b\/([\w-]{1,64})\/?$/.exec(path);
  if (board) return { name: 'board', id: board[1]! };
  const join = /^\/join\/([\w-]{1,64})\/?$/.exec(path);
  if (join) return { name: 'join', code: join[1]! };
  return { name: 'not-found' };
}

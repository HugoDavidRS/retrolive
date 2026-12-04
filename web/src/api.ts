import type { BoardSnapshot, BoardSummary, PublicUser } from '../../shared/protocol';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: Record<string, string[]>,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.code ?? 'error',
      data.message ?? 'Algo salió mal',
      data.issues,
    );
  }
  return data as T;
}

export const api = {
  me: () => request<PublicUser>('GET', '/api/me'),
  register: (name: string, email: string, password: string) =>
    request<PublicUser>('POST', '/api/auth/register', { name, email, password }),
  login: (email: string, password: string) =>
    request<PublicUser>('POST', '/api/auth/login', { email, password }),
  logout: () => request<void>('POST', '/api/auth/logout'),
  boards: () => request<BoardSummary[]>('GET', '/api/boards'),
  createBoard: (title: string, votesPerUser: number) =>
    request<{ id: string; inviteCode: string }>('POST', '/api/boards', { title, votesPerUser }),
  join: (code: string) => request<{ id: string }>('POST', '/api/boards/join', { code }),
  board: (id: string) => request<BoardSnapshot>('GET', `/api/boards/${encodeURIComponent(id)}`),
};

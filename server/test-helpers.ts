import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import type { ServerMessage } from '../shared/protocol.js';
import { buildApp, type AppOptions } from './app.js';
import { openDb } from './db.js';

/** Parámetros de scrypt baratos para que las pruebas no tarden. */
export const FAST_HASH = { N: 2 ** 10, r: 8, p: 1 };

export async function testApp(extra: Partial<AppOptions> = {}) {
  const app = await buildApp({ db: openDb(':memory:'), passwordParams: FAST_HASH, ...extra });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { app, port, base: `http://127.0.0.1:${port}` };
}

let counter = 0;

/** Registra un usuario y devuelve su cookie de sesión. */
export async function signUp(app: FastifyInstance, name = `Persona ${++counter}`) {
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}.${counter}@ejemplo.com`;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { name, email, password: 'contraseña-segura' },
  });
  if (res.statusCode !== 201) throw new Error(`registro falló: ${res.body}`);
  const cookie = res.cookies[0]!;
  return {
    user: res.json() as { id: string; name: string },
    cookie: `${cookie.name}=${cookie.value}`,
    email,
  };
}

export async function createBoard(app: FastifyInstance, cookie: string, title = 'Retro sprint 12') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/boards',
    headers: { cookie },
    payload: { title, votesPerUser: 2 },
  });
  return res.json() as { id: string; inviteCode: string };
}

export async function join(app: FastifyInstance, cookie: string, code: string) {
  return app.inject({
    method: 'POST',
    url: '/api/boards/join',
    headers: { cookie },
    payload: { code },
  });
}

/** Cliente WebSocket de prueba que guarda los mensajes y permite esperar uno por tipo. */
export class TestClient {
  readonly received: ServerMessage[] = [];
  private waiters: { type: string; resolve: (m: ServerMessage) => void }[] = [];
  closeCode: number | undefined;

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as ServerMessage;
      const i = this.waiters.findIndex((w) => w.type === msg.type);
      if (i >= 0) this.waiters.splice(i, 1)[0]!.resolve(msg);
      else this.received.push(msg);
    });
    ws.on('close', (code) => (this.closeCode = code));
  }

  static open(port: number, boardId: string, cookie?: string, origin = `http://127.0.0.1:${port}`) {
    const headers: Record<string, string> = { origin };
    if (cookie) headers.cookie = cookie;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/boards/${boardId}`, { headers });
    return new TestClient(ws);
  }

  /** Espera el siguiente mensaje de ese tipo (o toma uno ya recibido). */
  next<T extends ServerMessage['type']>(
    type: T,
    timeoutMs = 2000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const i = this.received.findIndex((m) => m.type === type);
    if (i >= 0)
      return Promise.resolve(this.received.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no llegó "${type}"`)), timeoutMs);
      this.waiters.push({
        type,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as Extract<ServerMessage, { type: T }>);
        },
      });
    });
  }

  send(msg: unknown) {
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  closed(): Promise<number> {
    if (this.closeCode !== undefined) return Promise.resolve(this.closeCode);
    return new Promise((resolve) => this.ws.once('close', (code) => resolve(code)));
  }

  /** Descarta lo recibido hasta ahora. */
  drain() {
    this.received.length = 0;
  }

  close() {
    this.ws.close();
  }
}

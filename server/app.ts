import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { ScryptOptions } from 'node:crypto';
import { existsSync } from 'node:fs';
import { z, ZodError } from 'zod';
import { authRoutes, SESSION_COOKIE } from './auth/routes.js';
import { SessionStore } from './auth/sessions.js';
import { BoardRepo } from './boards/repo.js';
import { boardRoutes } from './boards/routes.js';
import { BoardService } from './boards/service.js';
import type { Db } from './db.js';
import { DomainError } from './errors.js';
import { Hub, MAX_MESSAGE_BYTES } from './realtime/hub.js';
import { TokenBucket } from './realtime/rate-limit.js';

export interface AppOptions {
  db: Db;
  /** Carpeta con el frontend compilado; si no existe, solo se sirve la API. */
  webRoot?: string;
  secureCookies?: boolean;
  /** Orígenes extra permitidos además del propio host (por ejemplo, el servidor de Vite). */
  allowedOrigins?: string[];
  passwordParams?: ScryptOptions;
  /** Intentos seguidos de login/registro por IP antes de frenar (luego 1 cada 6 s). */
  authBurst?: number;
  now?: () => Date;
  logger?: boolean;
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; " +
    "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

declare module 'fastify' {
  interface FastifyInstance {
    hub: Hub;
  }
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 16 * 1024, trustProxy: true });
  const now = opts.now ?? (() => new Date());
  const sessions = new SessionStore(opts.db, now);
  const boards = new BoardService(new BoardRepo(opts.db), now);
  const hub = new Hub(boards, app.log);
  app.decorate('hub', hub);

  await app.register(cookie);

  // La sesión se resuelve en la raíz para que la vean todas las rutas, incluido el WebSocket.
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    req.user = sessions.userFor(req.cookies[SESSION_COOKIE]);
  });
  sessions.purgeExpired();
  const purge = setInterval(() => sessions.purgeExpired(), 3_600_000);
  purge.unref();
  await app.register(websocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });

  const sameOrigin = (req: FastifyRequest) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (opts.allowedOrigins?.includes(origin)) return true;
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  };

  // Defensa contra CSRF y contra que otra página abra el WebSocket con la cookie del usuario.
  app.addHook('onRequest', async (req, reply) => {
    const unsafe = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
    const upgrade = req.headers.upgrade?.toLowerCase() === 'websocket';
    if ((unsafe || upgrade) && !sameOrigin(req)) {
      return reply.code(403).send({ code: 'forbidden', message: 'Origen no permitido' });
    }
  });

  app.addHook('onSend', async (_req, reply) => {
    reply.headers(SECURITY_HEADERS);
  });

  // Límite de intentos de inicio de sesión y registro por IP: 10 seguidos y luego 1 cada 6 s.
  const authBuckets = new Map<string, TokenBucket>();
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST' || !/^\/api\/auth\/(login|register)$/.test(req.url)) return;
    let bucket = authBuckets.get(req.ip);
    if (!bucket) {
      if (authBuckets.size > 10_000) authBuckets.clear();
      authBuckets.set(req.ip, (bucket = new TokenBucket(opts.authBurst ?? 10, 1 / 6)));
    }
    if (!bucket.take()) {
      return reply
        .code(429)
        .send({ code: 'rate-limited', message: 'Demasiados intentos; espera un poco' });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        code: 'invalid-request',
        message: 'Datos no válidos',
        issues: z.flattenError(err).fieldErrors,
      });
    }
    if (err instanceof DomainError) {
      return reply.code(err.status).send({ code: err.code, message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.code(status).send({ code: 'invalid-request', message: 'Petición no válida' });
    }
    req.log.error({ err }, 'Error no controlado');
    return reply.code(500).send({ code: 'internal', message: 'Error inesperado' });
  });

  await app.register(authRoutes, {
    db: opts.db,
    sessions,
    secureCookies: opts.secureCookies ?? false,
    ...(opts.passwordParams ? { passwordParams: opts.passwordParams } : {}),
  });
  await app.register(boardRoutes, { boards, hub });

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/ws/boards/:id', { websocket: true }, (socket, req) => {
    const { id } = req.params as { id: string };
    if (!req.user) return socket.close(4401, 'Sin sesión');
    try {
      hub.connect(socket, req.user, id);
    } catch (err) {
      socket.close(4404, err instanceof DomainError ? err.message : 'Error');
    }
  });

  if (opts.webRoot && existsSync(opts.webRoot)) {
    await app.register(fastifyStatic, { root: opts.webRoot, wildcard: false });
    // Rutas del frontend (SPA): todo lo que no es API ni archivo devuelve index.html.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/ws/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ code: 'not-found', message: 'Ruta no encontrada' });
    });
  }

  hub.start();
  app.addHook('onClose', async () => {
    clearInterval(purge);
    hub.stop();
  });
  return app;
}

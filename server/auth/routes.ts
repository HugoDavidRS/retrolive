import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ScryptOptions } from 'node:crypto';
import { Credentials, Registration, type PublicUser } from '../../shared/protocol.js';
import type { Db } from '../db.js';
import { DomainError } from '../errors.js';
import { shortId } from '../ids.js';
import { hashPassword, verifyPassword } from './password.js';
import type { SessionStore } from './sessions.js';

export const SESSION_COOKIE = 'retrolive_session';

declare module 'fastify' {
  interface FastifyRequest {
    user: PublicUser | null;
  }
}

export interface AuthOptions {
  db: Db;
  sessions: SessionStore;
  secureCookies: boolean;
  passwordParams?: ScryptOptions;
}

// Hash de relleno: si el correo no existe se verifica igual contra él, para que el tiempo de
// respuesta no revele qué correos están registrados.
let dummyHash: Promise<string> | undefined;

export async function authRoutes(app: FastifyInstance, opts: AuthOptions) {
  const { db, sessions } = opts;
  dummyHash ??= hashPassword('relleno-para-tiempo-constante', opts.passwordParams);

  const startSession = (reply: FastifyReply, userId: string) => {
    const { token, expiresAt } = sessions.create(userId);
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: opts.secureCookies,
      expires: expiresAt,
    });
  };

  app.post('/api/auth/register', async (req, reply) => {
    const body = Registration.parse(req.body);
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email);
    if (exists) throw new DomainError('conflict', 'Ya existe una cuenta con ese correo');
    const user: PublicUser = { id: shortId(), name: body.name, email: body.email };
    const hash = await hashPassword(body.password, opts.passwordParams);
    // Dos registros simultáneos con el mismo correo pasan ambos la comprobación de arriba mientras
    // corre scrypt; la restricción UNIQUE decide y quien pierde recibe el mismo 409.
    try {
      db.prepare(
        'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(user.id, user.email, user.name, hash, new Date().toISOString());
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new DomainError('conflict', 'Ya existe una cuenta con ese correo');
      }
      throw err;
    }
    startSession(reply, user.id);
    return reply.code(201).send(user);
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = Credentials.parse(req.body);
    const row = db
      .prepare('SELECT id, name, email, password_hash AS hash FROM users WHERE email = ?')
      .get(body.email) as (PublicUser & { hash: string }) | undefined;
    const ok = await verifyPassword(body.password, row?.hash ?? (await dummyHash!));
    if (!row || !ok) throw new DomainError('unauthorized', 'Correo o contraseña incorrectos');
    startSession(reply, row.id);
    return { id: row.id, name: row.name, email: row.email } satisfies PublicUser;
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) sessions.destroy(token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/me', async (req) => requireUser(req));
}

const SQLITE_CONSTRAINT_UNIQUE = 2067;

function isUniqueViolation(err: unknown): boolean {
  return (err as { errcode?: number } | null)?.errcode === SQLITE_CONSTRAINT_UNIQUE;
}

export function requireUser(req: FastifyRequest): PublicUser {
  if (!req.user) throw new DomainError('unauthorized', 'Inicia sesión para continuar');
  return req.user;
}

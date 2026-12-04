import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openDb } from '../db.js';
import { signUp, testApp } from '../test-helpers.js';
import { SessionStore } from './sessions.js';

let app: FastifyInstance;
afterEach(() => app?.close());

describe('registro e inicio de sesión', () => {
  it('registra, devuelve el usuario y deja una cookie httpOnly', async () => {
    ({ app } = await testApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: ' Ana ', email: 'ANA@Ejemplo.com', password: 'una-contraseña' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Ana', email: 'ana@ejemplo.com' });
    expect(res.json()).not.toHaveProperty('password_hash');
    const cookie = res.cookies[0]!;
    expect(cookie).toMatchObject({
      name: 'retrolive_session',
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });

    const me = await app.inject({
      url: '/api/me',
      headers: { cookie: `${cookie.name}=${cookie.value}` },
    });
    expect(me.json()).toMatchObject({ name: 'Ana' });
  });

  it('no permite dos cuentas con el mismo correo (sin importar mayúsculas)', async () => {
    ({ app } = await testApp());
    const payload = { name: 'Ana', email: 'ana@ejemplo.com', password: 'una-contraseña' };
    await app.inject({ method: 'POST', url: '/api/auth/register', payload });
    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { ...payload, email: 'Ana@EJEMPLO.com' },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('conflict');
  });

  it('si llegan registros simultáneos con el mismo correo, uno gana y los demás reciben 409', async () => {
    ({ app } = await testApp({ authBurst: 100 }));
    const payload = { name: 'Ana', email: 'ana@ejemplo.com', password: 'una-contraseña' };
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        app.inject({ method: 'POST', url: '/api/auth/register', payload }),
      ),
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
  });

  it('valida los datos y responde 400 con los campos con error', async () => {
    ({ app } = await testApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: '', email: 'no-es-correo', password: 'corta' },
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().issues).sort()).toEqual(['email', 'name', 'password']);
  });

  it('inicia sesión con la contraseña correcta y da el mismo error si el correo o la contraseña fallan', async () => {
    ({ app } = await testApp());
    const { email } = await signUp(app, 'Beto');
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'contraseña-segura' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.cookies[0]?.name).toBe('retrolive_session');

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'otra-contraseña' },
    });
    const unknownEmail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'nadie@ejemplo.com', password: 'otra-contraseña' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
  });

  it('cerrar sesión invalida la cookie', async () => {
    ({ app } = await testApp());
    const { cookie } = await signUp(app);
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(out.statusCode).toBe(204);
    const me = await app.inject({ url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('sin sesión, la API responde 401', async () => {
    ({ app } = await testApp());
    const res = await app.inject({ url: '/api/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('unauthorized');
  });

  it('limita los intentos de inicio de sesión por IP', async () => {
    ({ app } = await testApp());
    const attempt = () =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'x@ejemplo.com', password: 'contraseña-mala' },
      });
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await attempt()).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('rechaza peticiones que cambian datos desde otro origen (CSRF)', async () => {
    ({ app } = await testApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { origin: 'https://sitio-malicioso.example', host: 'localhost:3000' },
      payload: { name: 'X', email: 'x@ejemplo.com', password: 'una-contraseña' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('manda cabeceras de seguridad', async () => {
    ({ app } = await testApp());
    const res = await app.inject({ url: '/api/health' });
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });
});

describe('SessionStore', () => {
  it('guarda solo el hash del token y expira las sesiones', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO users VALUES ('u1', 'a@b.c', 'Ana', 'x', '2026-01-01')").run();
    let now = new Date('2026-12-01T00:00:00Z');
    const store = new SessionStore(db, () => now);
    const { token } = store.create('u1');

    const { token_hash: stored } = db.prepare('SELECT token_hash FROM sessions').get() as {
      token_hash: string;
    };
    expect(stored).not.toBe(token);
    expect(store.userFor(token)?.name).toBe('Ana');
    expect(store.userFor('token-inventado')).toBeNull();
    expect(store.userFor(undefined)).toBeNull();

    now = new Date('2026-12-16T00:00:00Z');
    expect(store.userFor(token)).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });

  it('purga sesiones vencidas', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO users VALUES ('u1', 'a@b.c', 'Ana', 'x', '2026-01-01')").run();
    let now = new Date('2026-12-01T00:00:00Z');
    const store = new SessionStore(db, () => now);
    store.create('u1');
    store.create('u1');
    now = new Date('2027-01-01T00:00:00Z');
    expect(store.purgeExpired()).toBe(2);
  });
});

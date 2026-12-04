import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { openDb } from './db.js';

const here = dirname(fileURLToPath(import.meta.url));
const dbFile = resolve(process.env.DATABASE_FILE ?? 'data/retrolive.db');
mkdirSync(dirname(dbFile), { recursive: true });

const app = await buildApp({
  db: openDb(dbFile),
  webRoot: resolve(here, '../web'),
  secureCookies: process.env.SECURE_COOKIES === 'true',
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
  ...(process.env.AUTH_BURST ? { authBurst: Number(process.env.AUTH_BURST) } : {}),
  logger: true,
});

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.log.info({ signal }, 'Cerrando');
    void app.close().then(() => process.exit(0));
  });
}

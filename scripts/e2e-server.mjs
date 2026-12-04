// Arranca el servidor compilado con una base de datos temporal para las pruebas e2e.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), 'retrolive-e2e-')), 'e2e.db');
process.env.PORT ??= '4310';
process.env.HOST ??= '127.0.0.1';
// Todas las personas de las pruebas vienen de la misma IP: se sube el límite de registros.
process.env.AUTH_BURST ??= '1000';
await import('../dist/server/main.js');

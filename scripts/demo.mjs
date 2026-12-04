// Genera las capturas y el GIF del README: dos personas en la misma retro, lado a lado.
// Uso: npm run build && node scripts/demo.mjs   (requiere ffmpeg en el PATH para el GIF)
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4320;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = 'docs/img';
const W = 960;
const H = 700;
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), 'retrolive-demo-'));
const server = spawn(
  process.execPath,
  ['--disable-warning=ExperimentalWarning', 'dist/server/main.js'],
  {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATABASE_FILE: join(tmp, 'demo.db'),
    },
    stdio: 'ignore',
  },
);
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {
    await new Promise((r) => setTimeout(r, 100));
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();
const scheme = process.env.SCHEME ?? 'light';
const videoDir = join(tmp, 'video');

async function personContext(name, record) {
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: { width: W, height: H },
    deviceScaleFactor: record ? 1 : 2,
    colorScheme: scheme,
    ...(record
      ? { recordVideo: { dir: join(videoDir, name), size: { width: W, height: H } } }
      : {}),
  });
  const res = await ctx.request.post('/api/auth/register', {
    data: {
      name,
      email: `${name.toLowerCase()}@ejemplo.com`.replace('@', `.${Date.now()}@`),
      password: 'contraseña-segura',
    },
  });
  if (!res.ok()) throw new Error(await res.text());
  return ctx;
}

async function type(page, label, text) {
  const box = page.getByLabel(label);
  await box.click();
  await box.pressSequentially(text, { delay: 35 });
  await box.press('Enter');
}

async function run({ record }) {
  const anaCtx = await personContext('Ana', record);
  const betoCtx = await personContext('Beto', record);
  const caroCtx = await personContext('Caro', false);
  const board = await (
    await anaCtx.request.post('/api/boards', {
      data: { title: 'Retro sprint 14', votesPerUser: 3 },
    })
  ).json();
  await betoCtx.request.post('/api/boards/join', { data: { code: board.inviteCode } });
  await caroCtx.request.post('/api/boards/join', { data: { code: board.inviteCode } });

  const ana = await anaCtx.newPage();
  const beto = await betoCtx.newPage();
  const caro = await caroCtx.newPage();
  await Promise.all([ana, beto, caro].map((p) => p.goto(`/b/${board.id}`)));
  await Promise.all([ana, beto].map((p) => p.getByText('En vivo').waitFor()));
  await wait(600);

  const shots = async (name) => {
    if (record) return;
    await ana.screenshot({ path: join(tmp, `${name}-a.png`) });
    await beto.screenshot({ path: join(tmp, `${name}-b.png`) });
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      join(tmp, `${name}-a.png`),
      '-i',
      join(tmp, `${name}-b.png`),
      '-filter_complex',
      '[0][1]hstack=inputs=2',
      join(OUT, `${name}.png`),
    ]);
  };

  await type(beto, 'Nueva tarjeta en Por mejorar', 'Demasiadas juntas largas');
  await type(ana, 'Nueva tarjeta en Salió bien', 'Despliegues sin sustos');
  await type(caro, 'Nueva tarjeta en Por mejorar', 'Revisiones de código lentas');
  await type(beto, 'Nueva tarjeta en Salió bien', 'Buen pairing en el módulo de pagos');
  await ana.getByRole('button', { name: '5 min' }).click();
  await wait(900);
  await shots('escribir');

  await ana.getByRole('list', { name: 'Fases' }).getByRole('button', { name: 'Votar' }).click();
  await wait(700);
  await beto
    .getByRole('region', { name: /^Por mejorar/ })
    .getByRole('button', { name: /Votar/ })
    .first()
    .click();
  await wait(300);
  await ana
    .getByRole('region', { name: /^Por mejorar/ })
    .getByRole('button', { name: /Votar/ })
    .first()
    .click();
  await caro
    .getByRole('region', { name: /^Por mejorar/ })
    .getByRole('button', { name: /Votar/ })
    .first()
    .click();
  await beto
    .getByRole('region', { name: /^Salió bien/ })
    .getByRole('button', { name: /Votar/ })
    .first()
    .click();
  await wait(900);
  await shots('votar');

  await ana.getByRole('list', { name: 'Fases' }).getByRole('button', { name: 'Discutir' }).click();
  await wait(700);
  await type(beto, 'Nueva tarjeta en Acciones', 'Juntas de 15 min con agenda previa');
  await type(ana, 'Nueva tarjeta en Acciones', 'Revisar PRs antes de las 12:00');
  await wait(1500);
  await shots('discutir');

  await Promise.all([anaCtx.close(), betoCtx.close(), caroCtx.close()]);
}

try {
  await run({ record: false });
  if (process.env.GIF !== '0') {
    await run({ record: true });
    const [a, b] = ['Ana', 'Beto'].map((n) => join(videoDir, n, readdirSync(join(videoDir, n))[0]));
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      a,
      '-i',
      b,
      '-filter_complex',
      '[0][1]hstack=inputs=2,fps=12,scale=1400:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4',
      join(OUT, 'demo.gif'),
    ]);
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
console.log('Listo: docs/img');

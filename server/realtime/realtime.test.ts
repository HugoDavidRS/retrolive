import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, join, signUp, testApp, TestClient } from '../test-helpers.js';

let app: FastifyInstance;
const clients: TestClient[] = [];
afterEach(async () => {
  clients.splice(0).forEach((c) => c.close());
  await app?.close();
});

async function setup() {
  const t = await testApp();
  app = t.app;
  const ana = await signUp(app, 'Ana');
  const beto = await signUp(app, 'Beto');
  const board = await createBoard(app, ana.cookie);
  await join(app, beto.cookie, board.inviteCode);
  const open = (cookie?: string, origin?: string) => {
    const c = TestClient.open(t.port, board.id, cookie, origin);
    clients.push(c);
    return c;
  };
  return { ...t, ana, beto, board, open };
}

describe('WebSocket del tablero', () => {
  it('al conectar llega el tablero completo y los demás ven que entraste', async () => {
    const { open, ana, beto } = await setup();
    const a = open(ana.cookie);
    const snap = await a.next('snapshot');
    expect(snap.board).toMatchObject({
      title: 'Retro sprint 12',
      phase: 'write',
      isFacilitator: true,
      votesLeft: 2,
    });
    await a.next('presence');

    const b = open(beto.cookie);
    await b.next('snapshot');
    const presence = await a.next('presence');
    expect(presence.members).toEqual([
      { id: ana.user.id, name: 'Ana', online: true },
      { id: beto.user.id, name: 'Beto', online: true },
    ]);

    b.close();
    const left = await a.next('presence');
    expect(left.members.find((m) => m.name === 'Beto')?.online).toBe(false);
  });

  it('una tarjeta nueva llega al instante: completa a su autor y oculta a los demás', async () => {
    const { open, ana, beto } = await setup();
    const a = open(ana.cookie);
    const b = open(beto.cookie);
    await Promise.all([a.next('snapshot'), b.next('snapshot')]);

    b.send({ type: 'card.add', column: 'to-improve', text: 'Demasiadas juntas' });
    const [paraBeto, paraAna] = await Promise.all([
      b.next('card.upserted'),
      a.next('card.upserted'),
    ]);
    expect(paraBeto.card).toMatchObject({ text: 'Demasiadas juntas', mine: true, hidden: false });
    expect(paraAna.card).toMatchObject({
      id: paraBeto.card.id,
      text: null,
      hidden: true,
      mine: false,
    });
  });

  it('al cambiar de fase todos reciben el tablero de nuevo con las tarjetas reveladas', async () => {
    const { open, ana, beto } = await setup();
    const a = open(ana.cookie);
    const b = open(beto.cookie);
    await Promise.all([a.next('snapshot'), b.next('snapshot')]);
    b.send({ type: 'card.add', column: 'went-well', text: 'Buen pairing' });
    await a.next('card.upserted');

    a.send({ type: 'phase.set', phase: 'vote' });
    const snap = await a.next('snapshot');
    expect(snap.board.phase).toBe('vote');
    expect(snap.board.cards[0]).toMatchObject({ text: 'Buen pairing', hidden: false });
    expect((await b.next('snapshot')).board.phase).toBe('vote');
  });

  it('los votos solo le llegan a quien vota', async () => {
    const { open, ana, beto } = await setup();
    const a = open(ana.cookie);
    const b = open(beto.cookie);
    await Promise.all([a.next('snapshot'), b.next('snapshot')]);
    a.send({ type: 'card.add', column: 'went-well', text: 'Deploy diario' });
    const { card } = await b.next('card.upserted');
    a.send({ type: 'phase.set', phase: 'vote' });
    await Promise.all([a.next('snapshot'), b.next('snapshot')]);
    a.drain();

    b.send({ type: 'vote.toggle', cardId: card.id });
    expect((await b.next('votes.left')).votesLeft).toBe(1);
    expect((await b.next('card.upserted')).card.votedByMe).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(a.received).toEqual([]);
  });

  it('el temporizador se comparte con todos', async () => {
    const { open, ana, beto } = await setup();
    const a = open(ana.cookie);
    const b = open(beto.cookie);
    await Promise.all([a.next('snapshot'), b.next('snapshot')]);
    a.send({ type: 'timer.start', minutes: 3 });
    const timer = await b.next('timer');
    const ms = new Date(timer.endsAt!).getTime() - Date.now();
    expect(ms).toBeGreaterThan(170_000);
    expect(ms).toBeLessThanOrEqual(180_000);
  });

  it('responde con un error claro a mensajes no válidos o prohibidos, sin cerrar la conexión', async () => {
    const { open, beto } = await setup();
    const b = open(beto.cookie);
    await b.next('snapshot');

    b.send('esto no es json');
    expect((await b.next('error')).code).toBe('invalid-message');
    b.send({ type: 'card.add', column: 'inventada', text: 'x' });
    expect((await b.next('error')).code).toBe('invalid-message');
    b.send({ type: 'card.add', column: 'went-well', text: 'x'.repeat(281) });
    expect((await b.next('error')).code).toBe('invalid-message');
    b.send({ type: 'phase.set', phase: 'vote' });
    expect((await b.next('error')).code).toBe('forbidden');
    b.send({ type: 'ping' });
    await b.next('pong');
  });

  it('limita la cantidad de mensajes por conexión', async () => {
    const { open, ana } = await setup();
    const a = open(ana.cookie);
    await a.next('snapshot');
    for (let i = 0; i < 25; i++) a.send({ type: 'ping' });
    expect((await a.next('error')).code).toBe('rate-limited');
  });

  it('cierra la conexión sin sesión, para quien no es miembro y desde otro origen', async () => {
    const { open, port, board } = await setup();
    const sinSesion = open();
    expect(await sinSesion.closed()).toBe(4401);

    const caro = await signUp(app, 'Caro');
    const ajena = open(caro.cookie);
    expect(await ajena.closed()).toBe(4404);

    const ana = await signUp(app, 'Intrusa');
    await join(app, ana.cookie, board.inviteCode);
    const otroOrigen = TestClient.open(port, board.id, ana.cookie, 'https://malicioso.example');
    clients.push(otroOrigen);
    const code = await new Promise<string>((resolve) => {
      otroOrigen.ws.on('unexpected-response', (_req, res) => resolve(String(res.statusCode)));
      otroOrigen.ws.on('error', () => resolve('error'));
    });
    expect(code).toBe('403');
  });

  it('si alguien se une por enlace, los conectados lo ven en la lista', async () => {
    const { open, ana, board } = await setup();
    const a = open(ana.cookie);
    await a.next('snapshot');
    await a.next('presence');
    const caro = await signUp(app, 'Caro');
    await join(app, caro.cookie, board.inviteCode);
    const presence = await a.next('presence');
    expect(presence.members.map((m) => m.name)).toContain('Caro');
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicUser } from '../../shared/protocol.js';
import { openDb, type Db } from '../db.js';
import { BoardRepo } from './repo.js';
import { BoardService } from './service.js';

let db: Db;
let service: BoardService;
let now: Date;
const ana: PublicUser = { id: 'ana', name: 'Ana', email: 'ana@ejemplo.com' };
const beto: PublicUser = { id: 'beto', name: 'Beto', email: 'beto@ejemplo.com' };
const caro: PublicUser = { id: 'caro', name: 'Caro', email: 'caro@ejemplo.com' };

function addUser(u: PublicUser) {
  db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?)').run(
    u.id,
    u.email,
    u.name,
    'x',
    '2026-01-01',
  );
}

beforeEach(() => {
  db = openDb(':memory:');
  [ana, beto, caro].forEach(addUser);
  now = new Date('2026-12-04T10:00:00Z');
  service = new BoardService(new BoardRepo(db), () => now);
});

function boardWithBeto() {
  const board = service.create(ana, { title: 'Retro', votesPerUser: 2 });
  service.join(beto, board.inviteCode);
  return board;
}

const addCard = (
  user: PublicUser,
  boardId: string,
  text = 'Buen ritmo',
  column = 'went-well' as const,
) => {
  now = new Date(now.getTime() + 1000);
  const [change] = service.apply(user, boardId, { type: 'card.add', column, text });
  return (change as { cardId: string }).cardId;
};

describe('tableros y miembros', () => {
  it('quien crea el tablero es facilitador y miembro', () => {
    const board = service.create(ana, { title: 'Retro', votesPerUser: 5 });
    expect(service.list(ana)).toEqual([
      expect.objectContaining({
        id: board.id,
        title: 'Retro',
        isFacilitator: true,
        members: 1,
        cards: 0,
      }),
    ]);
    expect(board.inviteCode).toMatch(/^[2-9a-z]{8}$/);
  });

  it('unirse con el código es idempotente y un código falso es "no encontrado"', () => {
    const board = boardWithBeto();
    service.join(beto, board.inviteCode);
    expect(service.list(beto)[0]).toMatchObject({ members: 2, isFacilitator: false });
    expect(() => service.join(beto, 'codigo-falso')).toThrow(
      expect.objectContaining({ code: 'not-found' }),
    );
  });

  it('quien no es miembro no puede ver ni tocar el tablero (y no sabe si existe)', () => {
    const board = boardWithBeto();
    expect(() => service.snapshot(board.id, caro.id, new Set())).toThrow(
      expect.objectContaining({ code: 'not-found' }),
    );
    expect(() => service.apply(caro, board.id, { type: 'ping' })).toThrow(
      expect.objectContaining({ code: 'not-found' }),
    );
  });
});

describe('visibilidad por fase', () => {
  it('al escribir, cada quien ve sus tarjetas y las de los demás ocultas', () => {
    const board = boardWithBeto();
    addCard(ana, board.id, 'Despliegues sin sustos');
    addCard(beto, board.id, 'Muchas juntas', 'to-improve' as never);

    const deBeto = service.snapshot(board.id, beto.id, new Set());
    expect(deBeto.cards).toEqual([
      expect.objectContaining({ text: null, hidden: true, mine: false, votes: null }),
      expect.objectContaining({ text: 'Muchas juntas', hidden: false, mine: true }),
    ]);
  });

  it('al votar se ve todo el texto pero no los totales; al discutir, sí', () => {
    const board = boardWithBeto();
    const card = addCard(ana, board.id);
    service.apply(ana, board.id, { type: 'phase.set', phase: 'vote' });
    service.apply(beto, board.id, { type: 'vote.toggle', cardId: card });

    expect(service.cardView(card, ana.id)).toMatchObject({
      text: 'Buen ritmo',
      votes: null,
      votedByMe: false,
    });
    expect(service.cardView(card, beto.id)).toMatchObject({ votedByMe: true });

    service.apply(ana, board.id, { type: 'phase.set', phase: 'discuss' });
    expect(service.cardView(card, ana.id)).toMatchObject({ votes: 1 });
  });
});

describe('reglas de tarjetas', () => {
  it('solo el autor edita, y solo mientras se escribe', () => {
    const board = boardWithBeto();
    const card = addCard(ana, board.id);
    expect(() =>
      service.apply(beto, board.id, { type: 'card.edit', cardId: card, text: 'x' }),
    ).toThrow(expect.objectContaining({ code: 'forbidden' }));
    service.apply(ana, board.id, {
      type: 'card.edit',
      cardId: card,
      text: 'Buen ritmo de entregas',
    });
    expect(service.cardView(card, ana.id)?.text).toBe('Buen ritmo de entregas');

    service.apply(ana, board.id, { type: 'phase.set', phase: 'vote' });
    expect(() =>
      service.apply(ana, board.id, { type: 'card.edit', cardId: card, text: 'y' }),
    ).toThrow(expect.objectContaining({ code: 'wrong-phase' }));
  });

  it('al discutir solo se agregan acciones', () => {
    const board = boardWithBeto();
    service.apply(ana, board.id, { type: 'phase.set', phase: 'discuss' });
    expect(() => addCard(beto, board.id)).toThrow(expect.objectContaining({ code: 'wrong-phase' }));
    const action = addCard(beto, board.id, 'Juntas de 15 min', 'actions' as never);
    service.apply(beto, board.id, { type: 'card.edit', cardId: action, text: 'Juntas de 10 min' });
    expect(service.cardView(action, ana.id)?.text).toBe('Juntas de 10 min');
  });

  it('no se puede agregar al votar', () => {
    const board = boardWithBeto();
    service.apply(ana, board.id, { type: 'phase.set', phase: 'vote' });
    expect(() => addCard(beto, board.id)).toThrow(expect.objectContaining({ code: 'wrong-phase' }));
  });

  it('quien facilita puede borrar cualquier tarjeta; los demás solo las suyas', () => {
    const board = boardWithBeto();
    const deAna = addCard(ana, board.id);
    const deBeto = addCard(beto, board.id);
    expect(() => service.apply(beto, board.id, { type: 'card.delete', cardId: deAna })).toThrow(
      expect.objectContaining({ code: 'forbidden' }),
    );
    service.apply(ana, board.id, { type: 'phase.set', phase: 'discuss' });
    expect(service.apply(ana, board.id, { type: 'card.delete', cardId: deBeto })).toEqual([
      { kind: 'card-deleted', cardId: deBeto },
    ]);
  });

  it('una tarjeta de otro tablero es "no encontrada"', () => {
    const board = boardWithBeto();
    const otro = service.create(beto, { title: 'Otro', votesPerUser: 1 });
    const card = addCard(beto, otro.id);
    expect(() => service.apply(ana, board.id, { type: 'card.delete', cardId: card })).toThrow(
      expect.objectContaining({ code: 'not-found' }),
    );
  });
});

describe('votos', () => {
  it('cada quien tiene un presupuesto de votos; votar otra vez lo quita', () => {
    const board = boardWithBeto();
    const [a, b, c] = [
      addCard(ana, board.id, 'a'),
      addCard(ana, board.id, 'b'),
      addCard(ana, board.id, 'c'),
    ];
    expect(() => service.apply(beto, board.id, { type: 'vote.toggle', cardId: a })).toThrow(
      expect.objectContaining({ code: 'wrong-phase' }),
    );
    service.apply(ana, board.id, { type: 'phase.set', phase: 'vote' });
    service.apply(beto, board.id, { type: 'vote.toggle', cardId: a });
    service.apply(beto, board.id, { type: 'vote.toggle', cardId: b });
    expect(service.votesLeft(board.id, beto.id)).toBe(0);
    expect(() => service.apply(beto, board.id, { type: 'vote.toggle', cardId: c })).toThrow(
      expect.objectContaining({ code: 'no-votes-left' }),
    );
    service.apply(beto, board.id, { type: 'vote.toggle', cardId: a });
    expect(service.votesLeft(board.id, beto.id)).toBe(1);
  });
});

describe('fases y temporizador', () => {
  it('solo quien facilita cambia de fase o usa el temporizador', () => {
    const board = boardWithBeto();
    for (const msg of [
      { type: 'phase.set', phase: 'vote' },
      { type: 'timer.start', minutes: 5 },
      { type: 'timer.stop' },
    ] as const) {
      expect(() => service.apply(beto, board.id, msg)).toThrow(
        expect.objectContaining({ code: 'forbidden' }),
      );
    }
  });

  it('el temporizador vence solo y se apaga al cerrar el tablero', () => {
    const board = boardWithBeto();
    expect(service.apply(ana, board.id, { type: 'timer.start', minutes: 5 })).toEqual([
      { kind: 'timer', endsAt: expect.any(String) },
    ]);
    expect(service.snapshot(board.id, beto.id, new Set()).timerEndsAt).toBe(
      '2026-12-04T10:05:00.000Z',
    );
    now = new Date('2026-12-04T10:06:00Z');
    expect(service.snapshot(board.id, beto.id, new Set()).timerEndsAt).toBeNull();

    service.apply(ana, board.id, { type: 'timer.start', minutes: 1 });
    expect(service.apply(ana, board.id, { type: 'phase.set', phase: 'closed' })).toEqual([
      { kind: 'phase' },
      { kind: 'timer', endsAt: null },
    ]);
  });

  it('un tablero cerrado es de solo lectura, pero se puede reabrir', () => {
    const board = boardWithBeto();
    service.apply(ana, board.id, { type: 'phase.set', phase: 'closed' });
    expect(() => addCard(ana, board.id)).toThrow(expect.objectContaining({ code: 'wrong-phase' }));
    expect(service.apply(ana, board.id, { type: 'phase.set', phase: 'closed' })).toEqual([]);
    service.apply(ana, board.id, { type: 'phase.set', phase: 'write' });
    expect(addCard(ana, board.id)).toBeTruthy();
  });
});

describe('exportar a Markdown', () => {
  it('ordena por votos, marca acciones como pendientes y no incluye autores', () => {
    const board = boardWithBeto();
    addCard(ana, board.id, 'Poco voto');
    const top = addCard(beto, board.id, 'Muy\nvotada');
    service.apply(ana, board.id, { type: 'phase.set', phase: 'vote' });
    expect(() => service.exportMarkdown(board.id, ana.id)).toThrow(
      expect.objectContaining({ code: 'wrong-phase' }),
    );
    service.apply(ana, board.id, { type: 'vote.toggle', cardId: top });
    service.apply(ana, board.id, { type: 'phase.set', phase: 'discuss' });
    addCard(beto, board.id, 'Revisar tablero cada lunes', 'actions' as never);

    const md = service.exportMarkdown(board.id, beto.id);
    expect(md).toContain('# Retro');
    expect(md.indexOf('Muy votada (1 👍)')).toBeLessThan(md.indexOf('Poco voto (0 👍)'));
    expect(md).toContain('- [ ] Revisar tablero cada lunes');
    expect(md).toContain('## Por mejorar\n\n_(vacío)_');
    expect(md).not.toMatch(/Ana|Beto/);
  });
});

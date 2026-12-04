import { describe, expect, it } from 'vitest';
import type { BoardSnapshot, CardView } from '../../shared/protocol';
import { backoff, columnCards, formatRemaining, reduceBoard } from './board-state';

const card = (id: string, extra: Partial<CardView> = {}): CardView => ({
  id,
  column: 'went-well',
  text: id,
  hidden: false,
  mine: false,
  votedByMe: false,
  votes: null,
  createdAt: '2026-12-04T10:00:00Z',
  ...extra,
});

const board: BoardSnapshot = {
  id: 'b',
  title: 'Retro',
  phase: 'write',
  isFacilitator: true,
  facilitatorId: 'u',
  inviteCode: 'abc',
  votesPerUser: 3,
  votesLeft: 3,
  timerEndsAt: null,
  members: [],
  cards: [card('a')],
};

describe('reduceBoard', () => {
  it('agrega, reemplaza y borra tarjetas sin mutar el estado anterior', () => {
    const added = reduceBoard(board, { type: 'card.upserted', card: card('b') })!;
    expect(added.cards.map((c) => c.id)).toEqual(['a', 'b']);
    const edited = reduceBoard(added, {
      type: 'card.upserted',
      card: card('a', { text: 'nuevo' }),
    })!;
    expect(edited.cards[0]?.text).toBe('nuevo');
    expect(added.cards[0]?.text).toBe('a');
    expect(
      reduceBoard(edited, { type: 'card.deleted', cardId: 'a' })!.cards.map((c) => c.id),
    ).toEqual(['b']);
  });

  it('actualiza votos, presencia y temporizador; un snapshot reemplaza todo', () => {
    let s = reduceBoard(board, { type: 'votes.left', votesLeft: 1 })!;
    s = reduceBoard(s, { type: 'presence', members: [{ id: 'u', name: 'Ana', online: true }] })!;
    s = reduceBoard(s, { type: 'timer', endsAt: '2026-12-04T10:05:00Z' })!;
    expect(s).toMatchObject({
      votesLeft: 1,
      timerEndsAt: '2026-12-04T10:05:00Z',
      members: [{ name: 'Ana' }],
    });
    expect(reduceBoard(s, { type: 'snapshot', board })).toBe(board);
    expect(reduceBoard(s, { type: 'pong' })).toBe(s);
    expect(reduceBoard(null, { type: 'pong' })).toBeNull();
  });
});

describe('columnCards', () => {
  it('al discutir ordena por votos', () => {
    const b = {
      ...board,
      phase: 'discuss' as const,
      cards: [card('x', { votes: 1 }), card('y', { votes: 4 })],
    };
    expect(columnCards(b, 'went-well').map((c) => c.id)).toEqual(['y', 'x']);
    expect(columnCards({ ...b, phase: 'vote' }, 'went-well').map((c) => c.id)).toEqual(['x', 'y']);
  });
});

describe('utilidades', () => {
  it('backoff crece hasta 10 s', () => {
    expect(backoff(0, () => 0.5)).toBe(500);
    expect(backoff(3, () => 0.5)).toBe(4000);
    expect(backoff(20, () => 0.5)).toBe(10_000);
  });

  it('formatRemaining muestra m:ss y nunca negativo', () => {
    expect(formatRemaining(65_000)).toBe('1:05');
    expect(formatRemaining(400)).toBe('0:01');
    expect(formatRemaining(-5)).toBe('0:00');
  });
});

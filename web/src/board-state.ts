import type { BoardSnapshot, CardView, ServerMessage } from '../../shared/protocol';

/** Estado del tablero en el navegador: se arma solo con lo que manda el servidor. */
export function reduceBoard(board: BoardSnapshot | null, msg: ServerMessage): BoardSnapshot | null {
  if (msg.type === 'snapshot') return msg.board;
  if (!board) return board;
  switch (msg.type) {
    case 'card.upserted':
      return { ...board, cards: upsert(board.cards, msg.card) };
    case 'card.deleted':
      return { ...board, cards: board.cards.filter((c) => c.id !== msg.cardId) };
    case 'votes.left':
      return { ...board, votesLeft: msg.votesLeft };
    case 'presence':
      return { ...board, members: msg.members };
    case 'timer':
      return { ...board, timerEndsAt: msg.endsAt };
    default:
      return board;
  }
}

function upsert(cards: CardView[], card: CardView): CardView[] {
  const i = cards.findIndex((c) => c.id === card.id);
  if (i === -1) return [...cards, card];
  const next = cards.slice();
  next[i] = card;
  return next;
}

/** Tarjetas de una columna; al discutir, las más votadas primero. */
export function columnCards(board: BoardSnapshot, column: CardView['column']): CardView[] {
  const cards = board.cards.filter((c) => c.column === column);
  if (board.phase === 'discuss' || board.phase === 'closed') {
    return cards.slice().sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
  }
  return cards;
}

/** Espera antes de reconectar: 0.5 s, 1 s, 2 s... hasta 10 s, con algo de azar. */
export function backoff(attempt: number, random = Math.random): number {
  const base = Math.min(10_000, 500 * 2 ** attempt);
  return Math.round(base * (0.8 + random() * 0.4));
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

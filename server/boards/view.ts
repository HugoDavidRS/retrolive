import type { CardView, Column, Phase } from '../../shared/protocol.js';

export interface CardRow {
  id: string;
  boardId: string;
  authorId: string;
  column: Column;
  text: string;
  createdAt: string;
  votes: number;
}

/**
 * Qué ve un usuario de una tarjeta según la fase:
 * - escribir: solo sus propias tarjetas con texto; las demás llegan ocultas (sin texto);
 * - votar: todo el texto visible, pero sin totales, para no arrastrar el voto;
 * - discutir/cerrado: texto y totales de votos (las acciones no se votan, no muestran total).
 * El autor nunca se expone a los demás: las retros son anónimas.
 */
export function viewCard(
  card: CardRow,
  phase: Phase,
  viewerId: string,
  votedByMe: boolean,
): CardView {
  const mine = card.authorId === viewerId;
  const hidden = phase === 'write' && !mine;
  const showTotals = (phase === 'discuss' || phase === 'closed') && card.column !== 'actions';
  return {
    id: card.id,
    column: card.column,
    text: hidden ? null : card.text,
    hidden,
    mine,
    votedByMe,
    votes: showTotals ? card.votes : null,
    createdAt: card.createdAt,
  };
}

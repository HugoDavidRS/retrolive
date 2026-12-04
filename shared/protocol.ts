/**
 * Contrato entre el navegador y el servidor. Los mensajes del cliente se validan con zod en el
 * servidor; los del servidor son tipos de TypeScript compartidos por ambos lados.
 */
import { z } from 'zod';

export const COLUMNS = ['went-well', 'to-improve', 'actions'] as const;
export type Column = (typeof COLUMNS)[number];

export const PHASES = ['write', 'vote', 'discuss', 'closed'] as const;
export type Phase = (typeof PHASES)[number];

export const MAX_CARD_LENGTH = 280;
export const MAX_TIMER_MINUTES = 30;

const cardText = z.string().trim().min(1).max(MAX_CARD_LENGTH);
const id = z.string().min(1).max(64);

/** Mensajes que el cliente puede mandar por el WebSocket. */
export const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('card.add'), column: z.enum(COLUMNS), text: cardText }),
  z.object({ type: z.literal('card.edit'), cardId: id, text: cardText }),
  z.object({ type: z.literal('card.delete'), cardId: id }),
  z.object({ type: z.literal('vote.toggle'), cardId: id }),
  z.object({ type: z.literal('phase.set'), phase: z.enum(PHASES) }),
  z.object({
    type: z.literal('timer.start'),
    minutes: z.number().int().min(1).max(MAX_TIMER_MINUTES),
  }),
  z.object({ type: z.literal('timer.stop') }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

/**
 * Una tarjeta tal como la ve un usuario concreto. En la fase de escritura las tarjetas de los
 * demás llegan ocultas (sin texto) para no influir; los votos totales solo se ven al discutir.
 */
export interface CardView {
  id: string;
  column: Column;
  text: string | null;
  hidden: boolean;
  mine: boolean;
  votedByMe: boolean;
  votes: number | null;
  createdAt: string;
}

export interface Member {
  id: string;
  name: string;
  online: boolean;
}

export interface BoardSnapshot {
  id: string;
  title: string;
  phase: Phase;
  isFacilitator: boolean;
  facilitatorId: string;
  inviteCode: string;
  votesPerUser: number;
  votesLeft: number;
  timerEndsAt: string | null;
  members: Member[];
  cards: CardView[];
}

/** Mensajes que el servidor manda por el WebSocket. */
export type ServerMessage =
  | { type: 'snapshot'; board: BoardSnapshot }
  | { type: 'card.upserted'; card: CardView }
  | { type: 'card.deleted'; cardId: string }
  | { type: 'votes.left'; votesLeft: number }
  | { type: 'presence'; members: Member[] }
  | { type: 'timer'; endsAt: string | null }
  | { type: 'error'; code: ErrorCode; message: string }
  | { type: 'pong' };

export type ErrorCode =
  'invalid-message' | 'not-found' | 'forbidden' | 'wrong-phase' | 'no-votes-left' | 'rate-limited';

/** Cuerpos de la API HTTP. */
export const Credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(128),
});

export const Registration = Credentials.extend({
  name: z.string().trim().min(1).max(40),
});

export const NewBoard = z.object({
  title: z.string().trim().min(1).max(80),
  votesPerUser: z.number().int().min(1).max(10).default(5),
});

export interface PublicUser {
  id: string;
  name: string;
  email: string;
}

export interface BoardSummary {
  id: string;
  title: string;
  phase: Phase;
  isFacilitator: boolean;
  cards: number;
  members: number;
  createdAt: string;
}

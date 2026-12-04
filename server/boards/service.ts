import type {
  BoardSnapshot,
  BoardSummary,
  CardView,
  ClientMessage,
  Phase,
  PublicUser,
} from '../../shared/protocol.js';
import { DomainError } from '../errors.js';
import { shortId } from '../ids.js';
import type { BoardRepo, BoardRow } from './repo.js';
import { viewCard, type CardRow } from './view.js';

/**
 * Lo que cambió tras aplicar un mensaje. El hub de tiempo real lo traduce a mensajes para cada
 * conexión, porque cada usuario ve las tarjetas de forma distinta (ver `viewCard`).
 */
export type Change =
  | { kind: 'card'; cardId: string }
  | { kind: 'card-deleted'; cardId: string }
  | { kind: 'vote'; cardId: string; userId: string }
  | { kind: 'phase' }
  | { kind: 'timer'; endsAt: string | null };

export class BoardService {
  constructor(
    private readonly repo: BoardRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  create(user: PublicUser, input: { title: string; votesPerUser: number }): BoardRow {
    const board: BoardRow = {
      id: shortId(),
      title: input.title,
      facilitatorId: user.id,
      inviteCode: shortId(8),
      phase: 'write',
      votesPerUser: input.votesPerUser,
      timerEndsAt: null,
      createdAt: this.now().toISOString(),
    };
    this.repo.transaction(() => {
      this.repo.insertBoard(board);
      this.repo.addMember(board.id, user.id, board.createdAt);
    });
    return board;
  }

  list(user: PublicUser): BoardSummary[] {
    return this.repo.summariesFor(user.id);
  }

  /** Une al usuario con el código de invitación. Es idempotente. */
  join(user: PublicUser, inviteCode: string): BoardRow {
    const board = this.repo.boardByInvite(inviteCode);
    if (!board) throw new DomainError('not-found', 'El enlace de invitación no es válido');
    this.repo.addMember(board.id, user.id, this.now().toISOString());
    return board;
  }

  /** Tablero del que el usuario es miembro; si no lo es, responde "no encontrado" sin filtrar nada. */
  boardFor(userId: string, boardId: string): BoardRow {
    const board = this.repo.board(boardId);
    if (!board || !this.repo.isMember(boardId, userId)) {
      throw new DomainError('not-found', 'Tablero no encontrado');
    }
    return board;
  }

  snapshot(boardId: string, viewerId: string, online: ReadonlySet<string>): BoardSnapshot {
    const board = this.boardFor(viewerId, boardId);
    const voted = this.repo.votedCardIds(boardId, viewerId);
    return {
      id: board.id,
      title: board.title,
      phase: board.phase,
      isFacilitator: board.facilitatorId === viewerId,
      facilitatorId: board.facilitatorId,
      inviteCode: board.inviteCode,
      votesPerUser: board.votesPerUser,
      votesLeft: board.votesPerUser - voted.size,
      timerEndsAt: this.activeTimer(board),
      members: this.members(boardId, online),
      cards: this.repo
        .cards(boardId)
        .map((c) => viewCard(c, board.phase, viewerId, voted.has(c.id))),
    };
  }

  members(boardId: string, online: ReadonlySet<string>) {
    return this.repo.members(boardId).map((m) => ({ ...m, online: online.has(m.id) }));
  }

  cardView(cardId: string, viewerId: string): CardView | null {
    const card = this.repo.card(cardId);
    const board = card && this.repo.board(card.boardId);
    if (!card || !board) return null;
    return viewCard(card, board.phase, viewerId, this.repo.hasVote(cardId, viewerId));
  }

  votesLeft(boardId: string, userId: string): number {
    const board = this.repo.board(boardId);
    return board ? board.votesPerUser - this.repo.votesUsed(boardId, userId) : 0;
  }

  /** Aplica un mensaje del cliente con todas las reglas de permisos y fases. */
  apply(user: PublicUser, boardId: string, msg: ClientMessage): Change[] {
    return this.repo.transaction(() => {
      const board = this.boardFor(user.id, boardId);
      const facilitator = board.facilitatorId === user.id;
      if (board.phase === 'closed' && msg.type !== 'phase.set' && msg.type !== 'ping') {
        throw new DomainError('wrong-phase', 'El tablero está cerrado');
      }

      switch (msg.type) {
        case 'ping':
          return [];

        case 'card.add': {
          const allowed =
            board.phase === 'write' || (board.phase === 'discuss' && msg.column === 'actions');
          if (!allowed) {
            throw new DomainError(
              'wrong-phase',
              board.phase === 'discuss'
                ? 'Al discutir solo se agregan acciones'
                : 'Las tarjetas se agregan en la fase de escritura',
            );
          }
          const id = shortId(12);
          this.repo.insertCard({
            id,
            boardId,
            authorId: user.id,
            column: msg.column,
            text: msg.text,
            createdAt: this.now().toISOString(),
          });
          return [{ kind: 'card', cardId: id }];
        }

        case 'card.edit': {
          const card = this.ownCard(board, msg.cardId, user.id);
          this.assertEditable(board.phase, card);
          this.repo.updateCardText(card.id, msg.text, this.now().toISOString());
          return [{ kind: 'card', cardId: card.id }];
        }

        case 'card.delete': {
          const card = this.cardOf(board, msg.cardId);
          if (!facilitator) {
            if (card.authorId !== user.id) {
              throw new DomainError('forbidden', 'Solo puedes borrar tus tarjetas');
            }
            this.assertEditable(board.phase, card);
          }
          this.repo.deleteCard(card.id);
          return [{ kind: 'card-deleted', cardId: card.id }];
        }

        case 'vote.toggle': {
          if (board.phase !== 'vote') {
            throw new DomainError('wrong-phase', 'Solo se vota en la fase de votación');
          }
          const card = this.cardOf(board, msg.cardId);
          if (this.repo.hasVote(card.id, user.id)) {
            this.repo.removeVote(card.id, user.id);
          } else {
            if (this.repo.votesUsed(boardId, user.id) >= board.votesPerUser) {
              throw new DomainError('no-votes-left', 'Ya usaste todos tus votos');
            }
            this.repo.addVote(boardId, card.id, user.id);
          }
          return [{ kind: 'vote', cardId: card.id, userId: user.id }];
        }

        case 'phase.set': {
          this.assertFacilitator(facilitator);
          if (msg.phase === board.phase) return [];
          this.repo.setPhase(boardId, msg.phase);
          const changes: Change[] = [{ kind: 'phase' }];
          if (msg.phase === 'closed' && board.timerEndsAt) {
            this.repo.setTimer(boardId, null);
            changes.push({ kind: 'timer', endsAt: null });
          }
          return changes;
        }

        case 'timer.start': {
          this.assertFacilitator(facilitator);
          const endsAt = new Date(this.now().getTime() + msg.minutes * 60_000).toISOString();
          this.repo.setTimer(boardId, endsAt);
          return [{ kind: 'timer', endsAt }];
        }

        case 'timer.stop': {
          this.assertFacilitator(facilitator);
          this.repo.setTimer(boardId, null);
          return [{ kind: 'timer', endsAt: null }];
        }
      }
    });
  }

  /** Exporta el tablero en Markdown (texto y votos visibles, sin autores). */
  exportMarkdown(boardId: string, viewerId: string): string {
    const board = this.boardFor(viewerId, boardId);
    if (board.phase !== 'discuss' && board.phase !== 'closed') {
      throw new DomainError('wrong-phase', 'Se exporta al discutir o al cerrar el tablero');
    }
    const titles = { 'went-well': 'Salió bien', 'to-improve': 'Por mejorar', actions: 'Acciones' };
    const cards = this.repo.cards(boardId);
    const lines = [`# ${board.title}`, '', `_${board.createdAt.slice(0, 10)}_`, ''];
    for (const [col, title] of Object.entries(titles)) {
      lines.push(`## ${title}`, '');
      const items = cards.filter((c) => c.column === col).sort((a, b) => b.votes - a.votes);
      if (items.length === 0) lines.push('_(vacío)_');
      for (const c of items) {
        const text = c.text.replace(/\s+/g, ' ');
        lines.push(col === 'actions' ? `- [ ] ${text}` : `- ${text} (${c.votes} 👍)`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  private activeTimer(board: BoardRow): string | null {
    return board.timerEndsAt && new Date(board.timerEndsAt) > this.now() ? board.timerEndsAt : null;
  }

  private cardOf(board: BoardRow, cardId: string): CardRow {
    const card = this.repo.card(cardId);
    if (!card || card.boardId !== board.id)
      throw new DomainError('not-found', 'Tarjeta no encontrada');
    return card;
  }

  private ownCard(board: BoardRow, cardId: string, userId: string): CardRow {
    const card = this.cardOf(board, cardId);
    if (card.authorId !== userId)
      throw new DomainError('forbidden', 'Solo puedes editar tus tarjetas');
    return card;
  }

  private assertEditable(phase: Phase, card: CardRow): void {
    const ok = phase === 'write' || (phase === 'discuss' && card.column === 'actions');
    if (!ok) throw new DomainError('wrong-phase', 'Esta tarjeta ya no se puede modificar');
  }

  private assertFacilitator(isFacilitator: boolean): void {
    if (!isFacilitator) throw new DomainError('forbidden', 'Solo quien facilita puede hacer esto');
  }
}

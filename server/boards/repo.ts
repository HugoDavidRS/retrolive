import type { BoardSummary, Phase } from '../../shared/protocol.js';
import { transaction, type Db } from '../db.js';
import type { CardRow } from './view.js';

export interface BoardRow {
  id: string;
  title: string;
  facilitatorId: string;
  inviteCode: string;
  phase: Phase;
  votesPerUser: number;
  timerEndsAt: string | null;
  createdAt: string;
}

const BOARD_COLUMNS = `id, title, facilitator_id AS facilitatorId, invite_code AS inviteCode, phase,
  votes_per_user AS votesPerUser, timer_ends_at AS timerEndsAt, created_at AS createdAt`;

const CARD_COLUMNS = `c.id, c.board_id AS boardId, c.author_id AS authorId, c.col AS "column",
  c.text, c.created_at AS createdAt,
  (SELECT COUNT(*) FROM votes v WHERE v.card_id = c.id) AS votes`;

/** Acceso a datos de tableros con consultas preparadas. Sin reglas de negocio. */
export class BoardRepo {
  constructor(private readonly db: Db) {}

  transaction<T>(fn: () => T): T {
    return transaction(this.db, fn);
  }

  insertBoard(b: BoardRow): void {
    this.db
      .prepare(
        `INSERT INTO boards (id, title, facilitator_id, invite_code, phase, votes_per_user, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(b.id, b.title, b.facilitatorId, b.inviteCode, b.phase, b.votesPerUser, b.createdAt);
  }

  board(id: string): BoardRow | undefined {
    return this.db.prepare(`SELECT ${BOARD_COLUMNS} FROM boards WHERE id = ?`).get(id) as
      BoardRow | undefined;
  }

  boardByInvite(code: string): BoardRow | undefined {
    return this.db
      .prepare(`SELECT ${BOARD_COLUMNS} FROM boards WHERE invite_code = ?`)
      .get(code) as BoardRow | undefined;
  }

  setPhase(id: string, phase: Phase): void {
    this.db.prepare('UPDATE boards SET phase = ? WHERE id = ?').run(phase, id);
  }

  setTimer(id: string, endsAt: string | null): void {
    this.db.prepare('UPDATE boards SET timer_ends_at = ? WHERE id = ?').run(endsAt, id);
  }

  addMember(boardId: string, userId: string, at: string): void {
    this.db
      .prepare('INSERT OR IGNORE INTO members (board_id, user_id, joined_at) VALUES (?, ?, ?)')
      .run(boardId, userId, at);
  }

  isMember(boardId: string, userId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM members WHERE board_id = ? AND user_id = ?')
      .get(boardId, userId);
  }

  members(boardId: string): { id: string; name: string }[] {
    return this.db
      .prepare(
        `SELECT u.id, u.name FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.board_id = ? ORDER BY m.joined_at, u.name`,
      )
      .all(boardId) as { id: string; name: string }[];
  }

  summariesFor(userId: string): BoardSummary[] {
    const rows = this.db
      .prepare(
        `SELECT b.id, b.title, b.phase, b.facilitator_id = @userId AS isFacilitator,
                (SELECT COUNT(*) FROM cards c WHERE c.board_id = b.id) AS cards,
                (SELECT COUNT(*) FROM members x WHERE x.board_id = b.id) AS members,
                b.created_at AS createdAt
         FROM boards b JOIN members m ON m.board_id = b.id AND m.user_id = @userId
         ORDER BY b.created_at DESC`,
      )
      .all({ userId }) as (Omit<BoardSummary, 'isFacilitator'> & { isFacilitator: number })[];
    return rows.map((r) => ({ ...r, isFacilitator: r.isFacilitator === 1 }));
  }

  insertCard(c: Omit<CardRow, 'votes'>): void {
    this.db
      .prepare(
        `INSERT INTO cards (id, board_id, author_id, col, text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(c.id, c.boardId, c.authorId, c.column, c.text, c.createdAt, c.createdAt);
  }

  card(id: string): CardRow | undefined {
    return this.db.prepare(`SELECT ${CARD_COLUMNS} FROM cards c WHERE c.id = ?`).get(id) as
      CardRow | undefined;
  }

  cards(boardId: string): CardRow[] {
    return this.db
      .prepare(
        `SELECT ${CARD_COLUMNS} FROM cards c WHERE c.board_id = ? ORDER BY c.created_at, c.id`,
      )
      .all(boardId) as unknown as CardRow[];
  }

  updateCardText(id: string, text: string, at: string): void {
    this.db.prepare('UPDATE cards SET text = ?, updated_at = ? WHERE id = ?').run(text, at, id);
  }

  deleteCard(id: string): void {
    this.db.prepare('DELETE FROM cards WHERE id = ?').run(id);
  }

  votedCardIds(boardId: string, userId: string): Set<string> {
    const rows = this.db
      .prepare('SELECT card_id AS id FROM votes WHERE board_id = ? AND user_id = ?')
      .all(boardId, userId) as { id: string }[];
    return new Set(rows.map((r) => r.id));
  }

  hasVote(cardId: string, userId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM votes WHERE card_id = ? AND user_id = ?')
      .get(cardId, userId);
  }

  addVote(boardId: string, cardId: string, userId: string): void {
    this.db
      .prepare('INSERT INTO votes (card_id, user_id, board_id) VALUES (?, ?, ?)')
      .run(cardId, userId, boardId);
  }

  removeVote(cardId: string, userId: string): void {
    this.db.prepare('DELETE FROM votes WHERE card_id = ? AND user_id = ?').run(cardId, userId);
  }

  votesUsed(boardId: string, userId: string): number {
    return (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM votes WHERE board_id = ? AND user_id = ?')
        .get(boardId, userId) as { n: number }
    ).n;
  }
}

import { createHash } from 'node:crypto';
import type { Db } from '../db.js';
import { sessionToken } from '../ids.js';
import type { PublicUser } from '../../shared/protocol.js';

export const SESSION_DAYS = 14;

const sha256 = (token: string) => createHash('sha256').update(token).digest('base64url');

/**
 * Sesiones opacas guardadas en la base. En la cookie viaja el token; en la base solo su SHA-256,
 * así que una copia filtrada de la base no sirve para suplantar a nadie.
 */
export class SessionStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  create(userId: string): { token: string; expiresAt: Date } {
    const token = sessionToken();
    const expiresAt = new Date(this.now().getTime() + SESSION_DAYS * 86_400_000);
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(sha256(token), userId, expiresAt.toISOString());
    return { token, expiresAt };
  }

  userFor(token: string | undefined): PublicUser | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        `SELECT u.id, u.name, u.email, s.expires_at AS expiresAt
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .get(sha256(token)) as (PublicUser & { expiresAt: string }) | undefined;
    if (!row) return null;
    if (new Date(row.expiresAt) <= this.now()) {
      this.destroy(token);
      return null;
    }
    return { id: row.id, name: row.name, email: row.email };
  }

  destroy(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  purgeExpired(): number {
    return this.db
      .prepare('DELETE FROM sessions WHERE expires_at <= ?')
      .run(this.now().toISOString()).changes as number;
  }
}

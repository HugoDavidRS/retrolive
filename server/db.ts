import { DatabaseSync } from 'node:sqlite';

/** SQLite integrado en Node (`node:sqlite`): sin dependencias nativas que compilar. */
export type Db = DatabaseSync;

/** Ejecuta `fn` dentro de una transacción; si lanza, deshace todo. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Migraciones en orden. La posición en el arreglo es la versión: se guarda en `user_version` de
 * SQLite y solo se aplican las que faltan, dentro de una transacción.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  `,
  `
  CREATE TABLE boards (
    id             TEXT PRIMARY KEY,
    title          TEXT NOT NULL,
    facilitator_id TEXT NOT NULL REFERENCES users(id),
    invite_code    TEXT NOT NULL UNIQUE,
    phase          TEXT NOT NULL DEFAULT 'write'
                   CHECK (phase IN ('write', 'vote', 'discuss', 'closed')),
    votes_per_user INTEGER NOT NULL DEFAULT 5 CHECK (votes_per_user BETWEEN 1 AND 10),
    timer_ends_at  TEXT,
    created_at     TEXT NOT NULL
  );
  CREATE TABLE members (
    board_id  TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TEXT NOT NULL,
    PRIMARY KEY (board_id, user_id)
  );
  CREATE TABLE cards (
    id         TEXT PRIMARY KEY,
    board_id   TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    author_id  TEXT NOT NULL REFERENCES users(id),
    col        TEXT NOT NULL CHECK (col IN ('went-well', 'to-improve', 'actions')),
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX cards_board ON cards(board_id, created_at);
  CREATE TABLE votes (
    card_id  TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    PRIMARY KEY (card_id, user_id)
  );
  CREATE INDEX votes_board_user ON votes(board_id, user_id);
  `,
];

export function openDb(file: string): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(db: Db): number {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as {
    user_version: number;
  };
  const pending = MIGRATIONS.slice(current);
  transaction(db, () => {
    pending.forEach((sql, i) => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${current + i + 1}`);
    });
  });
  return MIGRATIONS.length;
}

import type { WebSocket } from 'ws';
import type { FastifyBaseLogger } from 'fastify';
import { ClientMessage, type PublicUser, type ServerMessage } from '../../shared/protocol.js';
import type { BoardService, Change } from '../boards/service.js';
import { DomainError } from '../errors.js';
import { TokenBucket } from './rate-limit.js';

interface Connection {
  socket: WebSocket;
  user: PublicUser;
  boardId: string;
  bucket: TokenBucket;
  alive: boolean;
}

export const MAX_MESSAGE_BYTES = 4 * 1024;

/**
 * Salas de tiempo real: una por tablero. El servidor es la única fuente de verdad: valida cada
 * mensaje, lo aplica en la base y manda a cada conexión su propia vista del cambio.
 */
export class Hub {
  private readonly rooms = new Map<string, Set<Connection>>();
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    private readonly boards: BoardService,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Comprueba cada 30 s que los sockets sigan vivos y cierra los que no respondieron. */
  start(intervalMs = 30_000): void {
    this.heartbeat = setInterval(() => {
      for (const conn of this.all()) {
        if (!conn.alive) {
          conn.socket.terminate();
          continue;
        }
        conn.alive = false;
        conn.socket.ping();
      }
    }, intervalMs);
    this.heartbeat.unref();
  }

  stop(): void {
    clearInterval(this.heartbeat);
    for (const conn of this.all()) conn.socket.close(1001, 'Servidor detenido');
  }

  connect(socket: WebSocket, user: PublicUser, boardId: string): void {
    // Lanza "no encontrado" si no es miembro; el llamador cierra el socket.
    const wasOnline = this.onlineUsers(boardId).has(user.id);
    const snapshot = this.boards.snapshot(
      boardId,
      user.id,
      new Set([...this.onlineUsers(boardId), user.id]),
    );
    const conn: Connection = { socket, user, boardId, bucket: new TokenBucket(20, 5), alive: true };
    let room = this.rooms.get(boardId);
    if (!room) this.rooms.set(boardId, (room = new Set()));
    room.add(conn);

    this.send(conn, { type: 'snapshot', board: snapshot });
    if (!wasOnline) this.broadcastPresence(boardId);

    socket.on('pong', () => (conn.alive = true));
    socket.on('message', (data, isBinary) => this.onMessage(conn, data, isBinary));
    socket.on('close', () => {
      room.delete(conn);
      if (room.size === 0) this.rooms.delete(boardId);
      if (!this.onlineUsers(boardId).has(user.id)) this.broadcastPresence(boardId);
    });
  }

  onlineUsers(boardId: string): Set<string> {
    return new Set([...(this.rooms.get(boardId) ?? [])].map((c) => c.user.id));
  }

  /** Alguien se unió por HTTP: los conectados actualizan la lista de miembros. */
  membersChanged(boardId: string): void {
    this.broadcastPresence(boardId);
  }

  connections(boardId: string): number {
    return this.rooms.get(boardId)?.size ?? 0;
  }

  private onMessage(conn: Connection, data: unknown, isBinary: boolean): void {
    conn.alive = true;
    if (!conn.bucket.take()) {
      return this.error(conn, new DomainError('rate-limited', 'Vas muy rápido; espera un momento'));
    }
    const raw = Buffer.isBuffer(data) ? data : Buffer.concat(data as Buffer[]);
    if (isBinary || raw.length > MAX_MESSAGE_BYTES) {
      return this.error(conn, new DomainError('invalid-message', 'Mensaje no válido'));
    }
    let msg: ClientMessage;
    try {
      msg = ClientMessage.parse(JSON.parse(raw.toString('utf8')));
    } catch {
      return this.error(conn, new DomainError('invalid-message', 'Mensaje no válido'));
    }
    if (msg.type === 'ping') return this.send(conn, { type: 'pong' });

    try {
      const changes = this.boards.apply(conn.user, conn.boardId, msg);
      for (const change of changes) this.publish(conn.boardId, change);
    } catch (err) {
      if (err instanceof DomainError) return this.error(conn, err);
      this.log.error({ err, boardId: conn.boardId }, 'Error al aplicar un mensaje');
      this.send(conn, { type: 'error', code: 'invalid-message', message: 'Error inesperado' });
    }
  }

  private publish(boardId: string, change: Change): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    for (const conn of room) {
      switch (change.kind) {
        case 'card': {
          const card = this.boards.cardView(change.cardId, conn.user.id);
          if (card) this.send(conn, { type: 'card.upserted', card });
          break;
        }
        case 'card-deleted':
          this.send(conn, { type: 'card.deleted', cardId: change.cardId });
          break;
        case 'vote':
          // Los votos son privados mientras se vota: solo le llegan a quien votó.
          if (conn.user.id === change.userId) {
            const card = this.boards.cardView(change.cardId, conn.user.id);
            if (card) this.send(conn, { type: 'card.upserted', card });
            this.send(conn, {
              type: 'votes.left',
              votesLeft: this.boards.votesLeft(boardId, conn.user.id),
            });
          }
          break;
        case 'phase':
          // Cambia la visibilidad de todo: cada quien recibe su tablero completo de nuevo.
          this.send(conn, {
            type: 'snapshot',
            board: this.boards.snapshot(boardId, conn.user.id, this.onlineUsers(boardId)),
          });
          break;
        case 'timer':
          this.send(conn, { type: 'timer', endsAt: change.endsAt });
          break;
      }
    }
  }

  private broadcastPresence(boardId: string): void {
    const room = this.rooms.get(boardId);
    if (!room) return;
    const members = this.boards.members(boardId, this.onlineUsers(boardId));
    for (const conn of room) this.send(conn, { type: 'presence', members });
  }

  private error(conn: Connection, err: DomainError): void {
    const code = err.code === 'unauthorized' || err.code === 'conflict' ? 'forbidden' : err.code;
    this.send(conn, { type: 'error', code, message: err.message });
  }

  private send(conn: Connection, msg: ServerMessage): void {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(JSON.stringify(msg));
  }

  private *all(): Iterable<Connection> {
    for (const room of this.rooms.values()) yield* room;
  }
}

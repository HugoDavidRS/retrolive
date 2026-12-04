import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  COLUMNS,
  MAX_CARD_LENGTH,
  PHASES,
  type BoardSnapshot,
  type CardView,
  type ClientMessage,
  type Column,
  type PublicUser,
} from '../../shared/protocol';
import { columnCards, formatRemaining } from './board-state';
import { COLUMN_LABELS, PHASE_HINTS, PHASE_LABELS } from './labels';
import { useBoard, type Status } from './use-board';

type Send = (msg: ClientMessage) => void;

export function BoardScreen({ boardId, user }: { boardId: string; user: PublicUser }) {
  const { board, status, error, send } = useBoard(boardId);

  if (status === 'gone')
    return <p className="center muted">Este tablero no existe o no eres miembro.</p>;
  if (!board) return <p className="center muted">Conectando…</p>;

  return (
    <div className="board">
      <BoardHeader board={board} status={status} send={send} user={user} />
      {error && (
        <p className="toast" role="alert">
          {error}
        </p>
      )}
      <div className="columns">
        {COLUMNS.map((col) => (
          <ColumnView key={col} board={board} column={col} send={send} />
        ))}
      </div>
    </div>
  );
}

function BoardHeader({
  board,
  status,
  send,
  user,
}: {
  board: BoardSnapshot;
  status: Status;
  send: Send;
  user: PublicUser;
}) {
  const [copied, setCopied] = useState(false);
  const inviteUrl = `${location.origin}/join/${board.inviteCode}`;
  const online = board.members.filter((m) => m.online);

  const copy = async () => {
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <header className="board-header">
      <div className="title-row">
        <h1>{board.title}</h1>
        <span className={`status status-${status}`} role="status">
          {status === 'open' ? 'En vivo' : 'Reconectando…'}
        </span>
      </div>

      <ol className="phases" aria-label="Fases">
        {PHASES.map((p) => (
          <li key={p}>
            <button
              className={p === board.phase ? 'phase-step current' : 'phase-step'}
              aria-current={p === board.phase ? 'step' : undefined}
              disabled={!board.isFacilitator || p === board.phase}
              onClick={() => send({ type: 'phase.set', phase: p })}
            >
              {PHASE_LABELS[p]}
            </button>
          </li>
        ))}
      </ol>
      <p className="hint">
        {PHASE_HINTS[board.phase]}
        {board.phase === 'vote' && (
          <strong className="votes-left">
            {' '}
            Te quedan {board.votesLeft} de {board.votesPerUser} votos.
          </strong>
        )}
      </p>

      <div className="toolbar">
        <Timer board={board} send={send} />
        <ul className="people" aria-label="Personas en el tablero">
          {board.members.map((m) => (
            <li
              key={m.id}
              className={m.online ? 'online' : 'offline'}
              title={m.online ? 'Conectado' : 'Desconectado'}
            >
              <span className="avatar" aria-hidden="true">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              {m.name}
              {m.id === board.facilitatorId && <span className="badge">facilita</span>}
              {m.id === user.id && <span className="muted"> (tú)</span>}
            </li>
          ))}
        </ul>
        <span className="muted">{online.length} en línea</span>
        <button onClick={copy}>{copied ? '¡Enlace copiado!' : 'Copiar invitación'}</button>
        {(board.phase === 'discuss' || board.phase === 'closed') && (
          <a className="button" href={`/api/boards/${board.id}/export.md`} download>
            Exportar .md
          </a>
        )}
      </div>
    </header>
  );
}

function Timer({ board, send }: { board: BoardSnapshot; send: Send }) {
  const [now, setNow] = useState(() => Date.now());
  const endsAt = board.timerEndsAt ? new Date(board.timerEndsAt).getTime() : null;

  useEffect(() => {
    if (!endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [endsAt]);

  const remaining = endsAt ? endsAt - now : 0;
  const running = endsAt !== null && remaining > 0;

  return (
    <div className="timer" aria-live="polite">
      {running ? (
        <span className={remaining < 30_000 ? 'clock urgent' : 'clock'}>
          ⏱ {formatRemaining(remaining)}
        </span>
      ) : endsAt ? (
        <span className="clock done">⏱ ¡Tiempo!</span>
      ) : null}
      {board.isFacilitator && board.phase !== 'closed' && (
        <>
          {[3, 5, 10].map((m) => (
            <button
              key={m}
              className="small"
              onClick={() => send({ type: 'timer.start', minutes: m })}
            >
              {m} min
            </button>
          ))}
          {running && (
            <button className="small" onClick={() => send({ type: 'timer.stop' })}>
              Detener
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ColumnView({ board, column, send }: { board: BoardSnapshot; column: Column; send: Send }) {
  const cards = columnCards(board, column);
  const canAdd = board.phase === 'write' || (board.phase === 'discuss' && column === 'actions');
  const label = COLUMN_LABELS[column];

  return (
    <section className={`column column-${column}`} aria-labelledby={`col-${column}`}>
      <h2 id={`col-${column}`}>
        {label.title} <span className="count">{cards.length}</span>
      </h2>
      {canAdd && <NewCard column={column} placeholder={label.placeholder} send={send} />}
      <ul className="cards">
        {cards.map((card) => (
          <CardItem key={card.id} card={card} board={board} send={send} />
        ))}
      </ul>
    </section>
  );
}

function NewCard({
  column,
  placeholder,
  send,
}: {
  column: Column;
  placeholder: string;
  send: Send;
}) {
  const [text, setText] = useState('');
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return;
    send({ type: 'card.add', column, text: text.trim() });
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <form className="new-card" onSubmit={submit}>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        placeholder={placeholder}
        maxLength={MAX_CARD_LENGTH}
        rows={2}
        aria-label={`Nueva tarjeta en ${COLUMN_LABELS[column].title}`}
      />
      <button className="small primary" disabled={!text.trim()}>
        Agregar
      </button>
    </form>
  );
}

function CardItem({ card, board, send }: { card: CardView; board: BoardSnapshot; send: Send }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.text ?? '');
  const editable =
    card.mine &&
    (board.phase === 'write' || (board.phase === 'discuss' && card.column === 'actions'));
  const deletable = editable || (board.isFacilitator && board.phase !== 'closed');

  if (card.hidden) {
    return (
      <li className="card hidden-card" aria-label="Tarjeta de otra persona, oculta hasta votar">
        <span className="blur" aria-hidden="true">
          ●●●● ●●● ●●●●●
        </span>
      </li>
    );
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim() && draft.trim() !== card.text)
      send({ type: 'card.edit', cardId: card.id, text: draft.trim() });
    setEditing(false);
  };

  return (
    <li className={`card${card.mine ? ' mine' : ''}${card.votedByMe ? ' voted' : ''}`}>
      {editing ? (
        <form onSubmit={save} className="edit">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_CARD_LENGTH}
            rows={3}
            aria-label="Editar tarjeta"
            autoFocus
          />
          <button className="small primary">Guardar</button>
          <button type="button" className="small" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </form>
      ) : (
        <p>{card.text}</p>
      )}
      <div className="card-actions">
        {board.phase === 'vote' && (
          <button
            className={card.votedByMe ? 'small vote on' : 'small vote'}
            aria-pressed={card.votedByMe}
            onClick={() => send({ type: 'vote.toggle', cardId: card.id })}
            disabled={!card.votedByMe && board.votesLeft === 0}
          >
            👍 {card.votedByMe ? 'Votada' : 'Votar'}
          </button>
        )}
        {card.votes !== null && (
          <span className="votes" aria-label={`${card.votes} votos`}>
            👍 {card.votes}
          </span>
        )}
        {card.mine && <span className="muted small-text">tuya</span>}
        {editable && !editing && (
          <button
            className="small link"
            onClick={() => {
              setDraft(card.text ?? '');
              setEditing(true);
            }}
          >
            Editar
          </button>
        )}
        {deletable && !editing && (
          <button
            className="small link danger"
            onClick={() => send({ type: 'card.delete', cardId: card.id })}
            aria-label="Borrar tarjeta"
          >
            Borrar
          </button>
        )}
      </div>
    </li>
  );
}

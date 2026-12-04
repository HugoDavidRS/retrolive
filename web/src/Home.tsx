import { useEffect, useState, type FormEvent } from 'react';
import type { BoardSummary } from '../../shared/protocol';
import { api } from './api';
import { PHASE_LABELS } from './labels';
import { navigate } from './router';

export function Home() {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.boards().then(setBoards, (e: Error) => setError(e.message));
  }, []);

  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      const { id } = await api.createBoard(String(form.get('title')), Number(form.get('votes')));
      navigate(`/b/${id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const join = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget).get('code')).trim();
    const code = raw.split('/join/').pop() ?? raw;
    try {
      const { id } = await api.join(code);
      navigate(`/b/${id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="home">
      <section className="panel">
        <h2>Nueva retrospectiva</h2>
        <form className="row" onSubmit={create}>
          <input
            name="title"
            placeholder="Retro sprint 14"
            required
            maxLength={80}
            aria-label="Título"
          />
          <label className="inline">
            Votos por persona
            <select name="votes" defaultValue="5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button className="primary">Crear tablero</button>
        </form>
        <form className="row" onSubmit={join}>
          <input
            name="code"
            placeholder="Código o enlace de invitación"
            required
            aria-label="Código de invitación"
          />
          <button>Unirme</button>
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section>
        <h2>Tus tableros</h2>
        {boards === null && <p className="muted">Cargando…</p>}
        {boards?.length === 0 && (
          <p className="muted">Todavía no tienes tableros. Crea uno o únete con un enlace.</p>
        )}
        <ul className="board-list">
          {boards?.map((b) => (
            <li key={b.id}>
              <a
                href={`/b/${b.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/b/${b.id}`);
                }}
              >
                <strong>{b.title}</strong>
                <span className={`phase phase-${b.phase}`}>{PHASE_LABELS[b.phase]}</span>
                <span className="muted">
                  {b.cards} tarjetas · {b.members} {b.members === 1 ? 'persona' : 'personas'}
                  {b.isFacilitator && ' · facilitas tú'}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

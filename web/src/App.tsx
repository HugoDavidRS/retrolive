import { useEffect, useState } from 'react';
import type { PublicUser } from '../../shared/protocol';
import { api } from './api';
import { AuthScreen } from './AuthScreen';
import { BoardScreen } from './BoardScreen';
import { Home } from './Home';
import { JoinScreen } from './JoinScreen';
import { matchRoute, navigate, usePath } from './router';

export function App() {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const route = matchRoute(usePath());

  useEffect(() => {
    api.me().then(setUser, () => setUser(null));
  }, []);

  if (user === undefined) return <div className="center muted">Cargando…</div>;
  if (user === null) return <AuthScreen onAuth={setUser} />;

  const logout = async () => {
    await api.logout();
    setUser(null);
    navigate('/', true);
  };

  return (
    <>
      <header className="topbar">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          <img src="/favicon.svg" alt="" width="24" height="24" />
          retrolive
        </a>
        <span className="who">
          {user.name}
          <button className="link" onClick={logout}>
            Salir
          </button>
        </span>
      </header>
      <main>
        {route.name === 'home' && <Home />}
        {route.name === 'board' && <BoardScreen key={route.id} boardId={route.id} user={user} />}
        {route.name === 'join' && <JoinScreen code={route.code} />}
        {route.name === 'not-found' && <p className="center muted">Esta página no existe.</p>}
      </main>
    </>
  );
}

import { useState, type FormEvent } from 'react';
import type { PublicUser } from '../../shared/protocol';
import { api, ApiError } from './api';

export function AuthScreen({ onAuth }: { onAuth: (u: PublicUser) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setBusy(true);
    setError(null);
    try {
      onAuth(
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(String(form.get('name')), email, password),
      );
    } catch (err) {
      if (err instanceof ApiError && err.issues) {
        const fields = { name: 'nombre', email: 'correo', password: 'contraseña (mínimo 8)' };
        const bad = Object.keys(err.issues).map((k) => fields[k as keyof typeof fields] ?? k);
        setError(`Revisa: ${bad.join(', ')}`);
      } else {
        setError(err instanceof Error ? err.message : 'Algo salió mal');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-intro">
        <img src="/favicon.svg" alt="" width="48" height="48" />
        <h1>retrolive</h1>
        <p>
          Retrospectivas de equipo en tiempo real: escriban sin influirse, voten en privado y salgan
          con acciones claras.
        </p>
      </div>
      <form
        className="panel"
        onSubmit={submit}
        aria-label={mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
      >
        <h2>{mode === 'login' ? 'Inicia sesión' : 'Crea tu cuenta'}</h2>
        {mode === 'register' && (
          <label>
            Nombre
            <input name="name" autoComplete="name" required maxLength={40} />
          </label>
        )}
        <label>
          Correo
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Contraseña
          <input
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={8}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {mode === 'login' ? 'Entrar' : 'Crear cuenta'}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError(null);
          }}
        >
          {mode === 'login' ? '¿No tienes cuenta? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}
        </button>
      </form>
    </div>
  );
}

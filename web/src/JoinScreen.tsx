import { useEffect, useState } from 'react';
import { api } from './api';
import { navigate } from './router';

export function JoinScreen({ code }: { code: string }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.join(code).then(
      ({ id }) => navigate(`/b/${id}`, true),
      (e: Error) => setError(e.message),
    );
  }, [code]);
  return <p className="center muted">{error ?? 'Uniéndote al tablero…'}</p>;
}

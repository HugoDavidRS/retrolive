import type { Column, Phase } from '../../shared/protocol';

export const PHASE_LABELS: Record<Phase, string> = {
  write: 'Escribir',
  vote: 'Votar',
  discuss: 'Discutir',
  closed: 'Cerrado',
};

export const PHASE_HINTS: Record<Phase, string> = {
  write: 'Escribe tus tarjetas. Las de los demás se ven ocultas hasta pasar a votar.',
  vote: 'Vota las tarjetas que más importan. Tus votos son privados.',
  discuss: 'Revisen las más votadas y anoten acciones concretas.',
  closed: 'Tablero cerrado: solo lectura. Puedes exportarlo en Markdown.',
};

export const COLUMN_LABELS: Record<Column, { title: string; placeholder: string }> = {
  'went-well': { title: 'Salió bien', placeholder: '¿Qué funcionó?' },
  'to-improve': { title: 'Por mejorar', placeholder: '¿Qué nos frenó?' },
  actions: { title: 'Acciones', placeholder: 'Acción concreta y con responsable' },
};

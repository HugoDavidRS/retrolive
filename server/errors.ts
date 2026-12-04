import type { ErrorCode } from '../shared/protocol.js';

/** Error de dominio con un código estable que el cliente puede interpretar. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode | 'unauthorized' | 'conflict',
    message: string,
  ) {
    super(message);
  }

  get status(): number {
    switch (this.code) {
      case 'unauthorized':
        return 401;
      case 'forbidden':
        return 403;
      case 'not-found':
        return 404;
      case 'conflict':
      case 'wrong-phase':
      case 'no-votes-left':
        return 409;
      case 'rate-limited':
        return 429;
      default:
        return 400;
    }
  }
}

import { randomBytes } from 'node:crypto';

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
// Mayor múltiplo de 31 que cabe en un byte: los bytes por encima se descartan para no sesgar.
const LIMIT = 256 - (256 % ALPHABET.length);

/** Identificador corto y legible (sin 0/o, 1/l/i) para URLs y códigos de invitación. */
export function shortId(length = 10): string {
  let out = '';
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < LIMIT && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

/** Token de sesión: 32 bytes aleatorios en base64url. */
export function sessionToken(): string {
  return randomBytes(32).toString('base64url');
}

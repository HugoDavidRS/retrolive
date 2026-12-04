import { describe, expect, it } from 'vitest';
import { sessionToken, shortId } from './ids.js';

describe('identificadores', () => {
  it('shortId usa solo caracteres sin ambigüedad y no se repite', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => shortId()));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^[2-9a-hjkmnp-z]{10}$/);
  });

  it('sessionToken tiene 256 bits', () => {
    expect(Buffer.from(sessionToken(), 'base64url')).toHaveLength(32);
  });
});

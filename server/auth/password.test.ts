import { describe, expect, it } from 'vitest';
import { FAST_HASH } from '../test-helpers.js';
import { hashPassword, verifyPassword } from './password.js';

describe('contraseñas con scrypt', () => {
  it('verifica la contraseña correcta y rechaza otra', async () => {
    const hash = await hashPassword('caballo-bateria-grapa', FAST_HASH);
    expect(hash).toMatch(/^scrypt\$1024\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(await verifyPassword('caballo-bateria-grapa', hash)).toBe(true);
    expect(await verifyPassword('caballo-bateria-grapA', hash)).toBe(false);
  });

  it('usa una sal distinta cada vez', async () => {
    const [a, b] = await Promise.all([
      hashPassword('igual', FAST_HASH),
      hashPassword('igual', FAST_HASH),
    ]);
    expect(a).not.toBe(b);
  });

  it('normaliza Unicode: la misma contraseña escrita con acento compuesto o separado', async () => {
    const hash = await hashPassword('contraseña', FAST_HASH);
    expect(await verifyPassword('contraseña', hash)).toBe(true);
  });

  it('rechaza hashes con formato desconocido', async () => {
    expect(await verifyPassword('x', 'bcrypt$2b$10$abc')).toBe(false);
    expect(await verifyPassword('x', '')).toBe(false);
  });
});

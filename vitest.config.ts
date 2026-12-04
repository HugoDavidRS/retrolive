import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/**/*.test.ts', 'shared/**/*.test.ts', 'web/**/*.test.ts'],
    environment: 'node',
    // node:sqlite todavía avisa que es experimental en Node 22; el aviso no aporta en las pruebas.
    execArgv: ['--disable-warning=ExperimentalWarning'],
    coverage: {
      provider: 'v8',
      include: ['server/**/*.ts', 'shared/**/*.ts', 'web/src/board-state.ts'],
      exclude: ['**/*.test.ts', 'server/main.ts', 'server/test-helpers.ts'],
      thresholds: { lines: 85, functions: 85, branches: 75 },
    },
  },
});

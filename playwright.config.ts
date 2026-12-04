import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de punta a punta contra el build de producción (`npm run build`), con una base de datos
 * nueva en cada corrida. Cada prueba abre varias ventanas para comprobar el tiempo real.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4310', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning scripts/e2e-server.mjs',
    url: 'http://localhost:4310/api/health',
    reuseExistingServer: false,
  },
});

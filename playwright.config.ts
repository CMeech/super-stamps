import { defineConfig } from '@playwright/test';

import { localOrigin } from './scripts/local-fixture.mjs';

const localDev = process.env.PLAYWRIGHT_LOCAL_DEV === '1';

export default defineConfig({
  use: { baseURL: localDev ? localOrigin : 'http://localhost:4173' },
  webServer: localDev
    ? undefined
    : {
        command: 'vite build && vite preview',
        port: 4173
      },
  testDir: 'tests/e2e'
});

import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'tests/e2e',
  use:{baseURL:'http://127.0.0.1:3100',channel:process.env.PLAYWRIGHT_CHANNEL || undefined},
  webServer:{command:'pnpm db:migrate && pnpm dev --port 3100',url:'http://127.0.0.1:3100',reuseExistingServer:false,timeout:120000,env:{DATABASE_PATH:'./data/e2e.sqlite',PUBLIC_ORIGIN:'http://127.0.0.1:3100'}},
});

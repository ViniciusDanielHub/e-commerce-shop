import { defineConfig, devices } from "@playwright/test";

// Precisa de PostgreSQL, Redis e Temporal no ar (docker compose up -d --wait postgres pgbouncer redis temporal).
// Os serviços sobem num processo só, sem Kafka (scripts/all-in-one.ts), e a loja em modo produção.
export default defineConfig({
  testDir: "tests/e2e",
  // os testes compram do mesmo estoque e dividem o limite por IP: um por vez
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://localhost:3000",
    locale: "pt-BR",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [
    {
      command: "pnpm exec tsx scripts/all-in-one.ts",
      url: "http://localhost:4000/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { PAYMENT_PROVIDER: "fake", AUTH_RATE_LIMIT_MAX: "100", RATE_LIMIT_MAX: "2000" },
    },
    {
      command: "pnpm --filter @shop/web build && pnpm --filter @shop/web start",
      url: "http://localhost:3000",
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
    },
  ],
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  // a primeira execução baixa as imagens e constrói a do PgBouncer
  test: { include: ["tests/integration/*.test.ts"], testTimeout: 60_000, hookTimeout: 300_000 },
});

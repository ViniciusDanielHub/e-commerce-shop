import { defineConfig } from "vitest/config";

// `pnpm test`: unitários, saga e contratos. Integração (Docker) e e2e têm comandos próprios.
export default defineConfig({ test: { include: ["tests/*.test.ts", "tests/contract/*.test.ts"] } });

import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { toNodeHandler } from "better-auth/node";
import { bearer, jwt } from "better-auth/plugins";
import pg from "pg";

export async function createAuthHandler(cfg: { baseURL: string; secret: string; databaseUrl: string; webUrl: string }) {
  const options = {
    baseURL: cfg.baseURL,
    secret: cfg.secret,
    database: new pg.Pool({ connectionString: cfg.databaseUrl }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    trustedOrigins: [cfg.webUrl],
    advanced: { ipAddress: { ipAddressHeaders: ["x-client-ip"] } },
    plugins: [bearer(), jwt()],
  };
  await (await getMigrations(options)).runMigrations();
  return toNodeHandler(betterAuth(options));
}

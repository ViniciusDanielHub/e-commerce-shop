import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Authenticate } from "../application/authorize.ts";

/** Troca o token de sessão por um JWT curto e valida a assinatura. */
export function identitySession(identity: string, internalToken: string): Authenticate {
  const jwks = createRemoteJWKSet(new URL(`${identity}/api/auth/jwks`), { headers: { "x-internal-token": internalToken } });
  return async (session) => {
    if (!session) return null;
    const res = await fetch(`${identity}/api/auth/token`, { headers: { authorization: session, "x-internal-token": internalToken } });
    if (!res.ok) return null;
    const { token } = (await res.json()) as { token: string };
    const { sub, email } = (await jwtVerify(token, jwks)).payload;
    return sub ? { id: sub, email: String(email) } : null;
  };
}

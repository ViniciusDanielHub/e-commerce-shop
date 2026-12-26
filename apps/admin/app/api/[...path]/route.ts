import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

const gateway = process.env.GATEWAY_URL ?? "http://localhost:4000";

/** BFF: o token de sessão fica num cookie httpOnly, fora do alcance do JavaScript. */
async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.map(encodeURIComponent).join("/");
  const jar = await cookies();
  const headers: Record<string, string> = { origin: process.env.WEB_URL ?? "http://localhost:3000" /* origem confiável no identity */ };
  for (const h of ["content-type", "idempotency-key", "cf-connecting-ip"]) if (req.headers.get(h)) headers[h] = req.headers.get(h)!;
  const session = jar.get("admin_session")?.value;
  if (session) headers.authorization = `Bearer ${session}`;

  const target = path.startsWith("auth/") ? `/api/${path}` : `/v1/${path}`;
  const res = await fetch(gateway + target, {
    method: req.method, headers, cache: "no-store",
    body: req.method === "GET" ? undefined : await req.arrayBuffer(), // bytes intactos (upload de imagem)
  });
  const token = res.headers.get("set-auth-token");
  if (token) jar.set("admin_session", token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 604800 });
  if (path.startsWith("auth/")) {
    const body = await res.json().catch(() => ({}));
    return Response.json(res.ok ? { ok: true } : { message: body.message }, { status: res.status });
  }
  return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };

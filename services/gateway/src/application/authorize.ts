export type User = { id: string; email: string };
export type Authenticate = (authorization: string | undefined) => Promise<User | null>;
export type Access = boolean | "admin";

/** Quem pode passar: rota pública, usuário logado ou administrador. */
export async function authorize(authenticate: Authenticate, admins: Set<string>, access: Access, authorization?: string) {
  if (!access) return { ok: true as const };
  const user = await authenticate(authorization);
  if (!user) return { ok: false as const, status: 401, message: "faça login" };
  if (access === "admin" && !admins.has(user.id))
    return { ok: false as const, status: 403, message: `sem permissão. Para liberar, inclua ${user.id} em ADMIN_USER_IDS` };
  return { ok: true as const, user };
}

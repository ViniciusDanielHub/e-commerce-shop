/** Porta: responde se uma funcionalidade está ligada (opcionalmente para um usuário). */
export type Flags = (flag: string, fallback: boolean, userId?: string) => Promise<boolean>;

/** Flags da loja. Precisam existir em `infra/k8s/base/flags.json` (há um teste). */
export const FLAGS = ["checkout", "search", "recommendations"] as const;
export type FlagName = (typeof FLAGS)[number];

/** Estado de todas as flags para um usuário (ou visitante); o frontend usa para esconder o que está desligado. */
export async function features(flags: Flags, userId?: string) {
  return Object.fromEntries(await Promise.all(FLAGS.map(async (f) => [f, await flags(f, true, userId)] as const))) as Record<FlagName, boolean>;
}

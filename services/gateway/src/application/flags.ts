/** Porta: responde se uma funcionalidade está ligada (opcionalmente para um usuário). */
export type Flags = (flag: string, fallback: boolean, userId?: string) => Promise<boolean>;

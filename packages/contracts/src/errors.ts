/** Erros de negócio, sem dependência de framework. A plataforma converte em resposta HTTP. */
const STATUS = { not_found: 404, conflict: 409, unsupported: 415, invalid: 422, internal: 500, unavailable: 503 } as const;
export type ErrorKind = keyof typeof STATUS;

export class AppError extends Error {
  constructor(message: string, public kind: ErrorKind) { super(message); }
  get statusCode() { return STATUS[this.kind]; }
}

export const kindOfStatus = (status: number): ErrorKind =>
  (Object.keys(STATUS) as ErrorKind[]).find((k) => STATUS[k] === status) ?? "internal";

import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";

/**
 * IP real do cliente. `header` (ex.: cf-connecting-ip) só deve ser configurado quando a única entrada
 * pública é o proxy que o sobrescreve; sem isso, qualquer um forjaria o IP e furaria o limite.
 */
export function clientIp(req: FastifyRequest, header?: string): string {
  const value = header ? req.headers[header.toLowerCase()] : undefined;
  return typeof value === "string" && isIP(value) ? value : req.ip;
}

import type { Mailer } from "../application/ports.ts";

export const consoleMailer: Mailer = async ({ to, subject }) => console.log(`[e-mail] para ${to}: ${subject}`);

export const resendMailer = (apiKey: string, from: () => string): Mailer => async ({ to, subject, text, key }) => {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({ from: from(), to, subject, text }),
  });
  if (!res.ok) throw new Error(`e-mail ${res.status}`);
};

import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

/** Sem prefixo na URL: cookie escolhido pelo usuário, senão o idioma do navegador. */
export default getRequestConfig(async () => {
  const saved = (await cookies()).get("locale")?.value;
  const browser = (await headers()).get("accept-language")?.toLowerCase().startsWith("en") ? "en" : "pt-BR";
  const locale = saved === "en" || saved === "pt-BR" ? saved : browser;
  return { locale, messages: (await import(`../messages/${locale}.json`)).default };
});

// Prepara o cofre (OpenBao ou Vault) e grava os segredos da loja. Pode rodar de novo.
//   BAO_ADDR=http://127.0.0.1:8200 BAO_TOKEN=... node scripts/vault-setup.mjs
// Os valores vão pela entrada padrão do CLI, nunca em argumentos (que aparecem no `ps`).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const production = fileURLToPath(new URL("../infra/k8s/overlays/production/", import.meta.url));
const dir = process.env.SECRETS_DIR ?? production;
const CLI = process.env.VAULT_CLI ?? "bao";
// Valor literal, como no `kubectl --from-env-file`: "#" e aspas fazem parte do segredo.
const parse = (text) => Object.fromEntries(text.split(/\r?\n/)
  .filter((l) => l.includes("=") && !l.trimStart().startsWith("#"))
  .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1)]));
const run = (args, input) => execFileSync(CLI, args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });

// lê os arquivos antes de mexer no cofre, para falhar cedo
const secrets = [["app", "secrets.env"], ["pgbouncer", "pgbouncer.env"]].map(([path, file]) => {
  const full = `${dir.replace(/\/$/, "")}/${file}`;
  if (!existsSync(full)) throw new Error(`Falta ${full} (copie de ${file.replace(".env", ".example.env")})`);
  return [path, parse(readFileSync(full, "utf8"))];
});
const required = { app: ["INTERNAL_TOKEN", "BETTER_AUTH_SECRET", "DATABASE_URL_ORDER"], pgbouncer: ["DB_HOST", "DB_USER", "DB_PASSWORD"] };
for (const [path, values] of secrets) {
  const empty = required[path].filter((k) => !values[k]);
  if (empty.length) throw new Error(`Preencha: ${empty.join(", ")}`);
}

const has = (args, name) => name in JSON.parse(run([...args, "-format=json"]));
if (!has(["secrets", "list"], "secret/")) run(["secrets", "enable", "-path=secret", "kv-v2"]);
if (!has(["auth", "list"], "kubernetes/")) run(["auth", "enable", "kubernetes"]);
// Dentro do cluster o cofre usa a própria ServiceAccount e a CA do pod. Cofre fora do cluster:
// informe KUBERNETES_HOST e KUBERNETES_CA_CERT (caminho do certificado da API).
const ca = process.env.KUBERNETES_CA_CERT;
run(["write", "auth/kubernetes/config", `kubernetes_host=${process.env.KUBERNETES_HOST ?? "https://kubernetes.default.svc"}`,
  ...(ca ? [`kubernetes_ca_cert=@${ca}`, "disable_local_ca_jwt=true"] : [])]);
run(["policy", "write", "shop-read", "-"], 'path "secret/data/shop/*" { capabilities = ["read"] }\n');
run(["write", "auth/kubernetes/role/shop", "bound_service_account_names=eso-shop", "bound_service_account_namespaces=shop",
  "token_policies=shop-read", "token_ttl=1h"]);
for (const [path, values] of secrets) {
  run(["kv", "put", `secret/shop/${path}`, "-"], JSON.stringify(values));
  console.log(`secret/shop/${path}: ${Object.keys(values).length} chaves gravadas`);
}

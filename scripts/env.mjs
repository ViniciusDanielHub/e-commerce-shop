// Cria o .env a partir do .env.example e acrescenta o que faltar. Nunca altera valores existentes.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const env = file(".env");
const example = readFileSync(file(".env.example"), "utf8");
const key = (line) => line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/)?.[1];

if (!existsSync(env)) {
  writeFileSync(env, example, { mode: 0o600 });
  console.log(".env criado");
} else {
  const current = readFileSync(env, "utf8");
  const have = new Set(current.split("\n").map(key));
  const missing = example.split("\n").filter((line) => key(line) && !have.has(key(line)));
  if (missing.length) {
    appendFileSync(env, `${current === "" || current.endsWith("\n") ? "" : "\n"}${missing.join("\n")}\n`);
    console.log(`.env atualizado: ${missing.map(key).join(", ")}`);
  }
}

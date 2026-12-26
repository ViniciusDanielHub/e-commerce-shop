import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const services = fileURLToPath(new URL("../services", import.meta.url));
const ALLOWED: Record<string, string[]> = {
  domain: ["domain"],
  application: ["domain", "application"],
  infrastructure: ["domain", "application", "infrastructure"],
  presentation: ["domain", "application", "presentation"],
};
/** Bibliotecas que as camadas de dentro podem usar. `import type` de contracts é livre. */
const INNER = /^(node:|@shop\/contracts\/errors$)/;

const files = readdirSync(services, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.includes("node_modules"));

describe("clean architecture", () => {
  it("cada camada só importa o que está dentro dela", () => {
    const broken: string[] = [];
    for (const file of files) {
      const [service, , layer] = file.split(sep);
      if (!ALLOWED[layer!]) continue; // main.ts
      const source = readFileSync(join(services, file), "utf8");
      for (const m of source.matchAll(/^(?:import|export)\s+(type\s+)?(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)) {
        const [, typeOnly, target] = m as unknown as [string, string | undefined, string];
        if (target.startsWith(".")) {
          const to = relative(services, resolve(services, dirname(file), target)).split(sep);
          if (to[0] !== service || !ALLOWED[layer!]!.includes(to[2]!)) broken.push(`${file} -> ${target}`);
        } else if ((layer === "domain" || layer === "application") && !INNER.test(target) && !(typeOnly && target === "@shop/contracts")) {
          broken.push(`${file} -> ${target}`);
        }
      }
    }
    expect(files.length).toBeGreaterThan(30);
    expect(broken).toEqual([]);
  });
});

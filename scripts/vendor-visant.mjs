// Traz as peças vanilla do registry Visant (porta /e/, sem build) pra ui/vendor/.
// O Atlas não tem bundler: a peça entra como arquivo, gerado na fonte, nunca editado aqui.
// Uso: npm run vendor                          (baixa de https://ui.visantlabs.com/e/)
//      npm run vendor -- --de <pasta public/e>  (cópia local do registry, antes de publicar)
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const PECAS = ["kanban", "segmented"]; // o que o Atlas usa
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const i = process.argv.indexOf("--de"), local = i > 0 ? process.argv[i + 1] : null;
const destino = join(RAIZ, "ui", "vendor");
mkdirSync(destino, { recursive: true });
for (const p of PECAS) {
  const txt = local ? readFileSync(join(local, `${p}.js`), "utf8") : await (await fetch(`https://ui.visantlabs.com/e/${p}.js`)).text();
  if (!/customElements\.define\("visant-/.test(txt)) throw new Error(`${p}: não parece uma peça do registry`);
  writeFileSync(join(destino, `visant-${p}.js`), txt);
  console.log(`vendor: visant-${p}.js (${txt.length} bytes)${local ? " de " + local : ""}`);
}

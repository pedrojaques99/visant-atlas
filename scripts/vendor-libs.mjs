// Copia as libs de terceiros da página (grafo e arrastar) do node_modules pra ui/vendor/, servidas pelo próprio Atlas.
// Sem CDN no script-src: a CSP da página só aceita script do próprio Atlas. Versões fixas no package.json (devDependencies);
// os arquivos copiados ficam no git (a imagem e o npm start não precisam rodar isto). Trocar versão: npm i -D <lib>@x && npm run vendor:libs.
// --conferir: só confere se ui/vendor bate com o node_modules (o teste usa).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "./lugar.mjs";

// ordem importa na página: d3-force (UMD) precisa de dispatch, quadtree e timer antes
export const LIBS = [
  ["force-graph/dist/force-graph.min.js", "force-graph.min.js"],
  ["d3-dispatch/dist/d3-dispatch.min.js", "d3-dispatch.min.js"],
  ["d3-quadtree/dist/d3-quadtree.min.js", "d3-quadtree.min.js"],
  ["d3-timer/dist/d3-timer.min.js", "d3-timer.min.js"],
  ["d3-force/dist/d3-force.min.js", "d3-force.min.js"],
  ["sortablejs/modular/sortable.esm.js", "sortable.esm.js"],
  ["tinykeys/dist/tinykeys.mjs", "tinykeys.mjs"], // atalhos de teclado (paleta, ajuda)
  ["@leeoniya/ufuzzy/dist/uFuzzy.mjs", "uFuzzy.mjs"], // busca aproximada da paleta (ESM, sem dependência)
  ["marked/lib/marked.esm.js", "marked.esm.js"], // Markdown das notas (segundo cérebro)
  ["dompurify/dist/purify.es.mjs", "purify.es.mjs"], // limpa o HTML do Markdown antes de entrar na página
];

const semCR = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n"); // o git pode trocar o fim de linha no checkout
export function conferirLibs() {
  return LIBS.filter(([de, para]) => { const a = join(RAIZ, "node_modules", de), b = join(RAIZ, "ui", "vendor", para); return !existsSync(a) || !existsSync(b) || semCR(a) !== semCR(b); }).map(([, p]) => p);
}

if (process.argv[1]?.endsWith("vendor-libs.mjs")) {
  if (process.argv.includes("--conferir")) { const ruins = conferirLibs(); if (ruins.length) { console.error(`ui/vendor fora de sincronia: ${ruins.join(", ")} (npm run vendor:libs)`); process.exit(1); } console.log("ui/vendor confere."); }
  else for (const [de, para] of LIBS) { writeFileSync(join(RAIZ, "ui", "vendor", para), readFileSync(join(RAIZ, "node_modules", de))); console.log(`vendor: ${para} ← ${de}`); }
}

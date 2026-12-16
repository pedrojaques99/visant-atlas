// Reagrupa um mapa de referências já importado, sem chamar a Visant: o que está em "sem nicho" vai pra série do nome
// do arquivo (3+ da mesma série viram um nicho) e o título que era nome de arquivo fica legível. Guarda cópia antes.
//   ATLAS_DIR=<pasta> node scripts/reagrupar-referencias.mjs [--mapa referencias] [--aplicar]
// Sem --aplicar só mostra o que mudaria.
import { readFileSync, writeFileSync, renameSync, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ws } from "./lugar.mjs";
import { agruparSemNicho, tituloDeArquivo } from "./sugerir-refs.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MAPA = arg("--mapa", "referencias"), APLICAR = process.argv.includes("--aplicar");
const arq = join(ws().dados, `${MAPA}.json`);
if (!existsSync(arq)) { console.error(`não achei ${arq}`); process.exit(1); }
const m = JSON.parse(readFileSync(arq, "utf8"));
const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const SEM = "nicho-sem-nicho", hubDe = new Map(m.arestas.filter((a) => a.para.startsWith("nicho-")).map((a) => [a.de, a.para]));
const soltos = m.nos.filter((n) => n.tipo === "referencia" && hubDe.get(n.id) === SEM);
let titulos = 0;
for (const n of soltos) { n._nicho = "sem nicho"; if (!n.imgTags && /preview|[_-]|m[ée]dia|\.(jpe?g|png|webp)$/i.test(n.titulo)) { const t = tituloDeArquivo(n.original || n.titulo); if (t !== n.titulo) { n.titulo = t; titulos++; } } }
const agrupadas = agruparSemNicho(soltos), novos = new Map();
for (const n of soltos) {
  if (n._nicho !== "sem nicho") { const id = `nicho-${slug(n._nicho)}`; novos.set(id, n._nicho); m.arestas.find((a) => a.de === n.id && a.para === SEM).para = id; }
  delete n._nicho;
}
for (const [id, titulo] of novos) if (!m.nos.some((n) => n.id === id)) { m.nos.push({ id, tipo: "projeto", titulo, texto: "" }); m.arestas.push({ de: id, para: "raiz", tipo: "de" }); }
for (const [id] of novos) { const h = m.nos.find((n) => n.id === id); h.texto = `${m.arestas.filter((a) => a.para === id).length} referências.`; }
console.log(`${MAPA}: ${soltos.length} sem nicho → ${agrupadas} em ${novos.size} séries (${[...novos.values()].slice(0, 8).join(", ")}…), ${soltos.length - agrupadas} continuam soltas; ${titulos} títulos limpos`);
if (!APLICAR) { console.log("(só mostrando: rode com --aplicar pra gravar)"); process.exit(0); }
const copia = `${arq}.antes-reagrupar-${Date.now()}`; copyFileSync(arq, copia);
writeFileSync(arq + ".tmp", JSON.stringify(m, null, 2)); renameSync(arq + ".tmp", arq);
console.log(`gravado. cópia de antes: ${copia}`);

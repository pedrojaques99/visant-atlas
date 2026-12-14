// Leitura das imagens do mapa: a paleta de cada uma (local, de graça) e, com a conta da Visant, descrição + tags de estilo.
// Tudo fica em dados/_imagens.json, por caminho da imagem (/midia/...), junto da impressão digital do arquivo:
// a imagem trocada é lida de novo, a mesma nunca é lida (nem cobrada) duas vezes. O arquivo da imagem não é tocado.
//   npm run imagens            → paletas de todas as imagens que faltam
//   POST /api/imagens/ler      → descrição e tags com a IA da Visant (crédito de quem pede), as que faltam
import * as fs from "node:fs";
import { readFileSync, writeFileSync, existsSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ws } from "./lugar.mjs";

export const arqImagens = () => join(ws().dados, "_imagens.json");
export const lerImagens = () => { try { return JSON.parse(readFileSync(arqImagens(), "utf8")); } catch { return {}; } };
const gravar = (d) => { writeFileSync(arqImagens() + ".tmp", JSON.stringify(d, null, 2)); renameSync(arqImagens() + ".tmp", arqImagens()); };

/** Caminho no disco de uma imagem do mapa, ou null (externa, inválida, fora da pasta de mídia). */
export function arquivoDe(img) {
  if (typeof img !== "string" || !img.startsWith("/midia/") || img.includes("..")) return null;
  const f = join(ws().midia, decodeURIComponent(img.slice("/midia/".length)));
  return existsSync(f) && statSync(f).isFile() ? f : null;
}
const digital = (f) => createHash("sha1").update(readFileSync(f)).digest("hex").slice(0, 16);

/** Todas as imagens locais citadas nos mapas: [{ img, titulo, tipo, marca }]. */
export function imagensDosMapas(mapas) {
  const vistas = new Map();
  for (const m of mapas) for (const n of m.nos || []) if (n.img && arquivoDe(n.img) && !vistas.has(n.img)) vistas.set(n.img, { img: n.img, titulo: n.titulo, tipo: n.tipo, marca: m.marca || n.marca });
  return [...vistas.values()];
}

/** Paleta local: até 6 cores, da mais presente pra menos. */
export async function paletaDe(f) {
  const { default: sharp } = await import("sharp");
  const { Vibrant } = await import("node-vibrant/node");
  const buf = await sharp(f).resize(256, 256, { fit: "inside" }).png().toBuffer();
  const p = await Vibrant.from(buf).getPalette();
  return Object.values(p).filter(Boolean).sort((a, b) => b.population - a.population).slice(0, 6).map((s) => s.hex);
}

/** Preenche as paletas que faltam (ou de imagem que mudou). Devolve quantas leu. */
export async function lerPaletas(lista) {
  const d = lerImagens(); let n = 0;
  for (const { img } of lista) {
    const f = arquivoDe(img), h = digital(f), x = d[img];
    if (x?.digital === h && x.cores) continue;
    d[img] = { ...(x?.digital === h ? x : {}), digital: h, cores: await paletaDe(f) }; n++;
  }
  if (n) gravar(d);
  return n;
}

export const TAGS = ["estilo", "categoria", "material", "clima", "tecnica"];
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["descricao", ...TAGS],
  properties: {
    descricao: { type: "string", description: "uma frase, em português, do que a imagem mostra" },
    estilo: { type: "array", items: { type: "string" }, description: "2 a 4 estilos visuais (ex.: minimalista, editorial, brutalista, artesanal, retrô)" },
    categoria: { type: "string", description: "o que a peça é (ex.: logotipo, embalagem, fotografia de produto, interior, tipografia, paleta, post, papelaria)" },
    material: { type: "array", items: { type: "string" }, description: "materiais ou texturas visíveis (ex.: madeira, papel, metal, tecido); vazio se não houver" },
    clima: { type: "array", items: { type: "string" }, description: "1 a 3 climas (ex.: quente, sóbrio, lúdico, luxuoso)" },
    tecnica: { type: "array", items: { type: "string" }, description: "técnicas visuais (ex.: fotografia, ilustração, 3D, colagem, tipografia); vazio se não houver" },
  },
};
const limpa = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((s) => String(s).toLowerCase().trim()).filter((s) => s && s.length < 40).slice(0, 5);

/**
 * Descreve e classifica as imagens que ainda não têm tags, com a IA da Visant e o token de quem pediu.
 * `token()`: o Bearer da conta (escopo generate). Para no primeiro erro de crédito/sessão; devolve { lidas, faltam, erro? }.
 */
export async function lerTags(lista, token, { api = process.env.VISANT_API || "https://api.visantlabs.com", limite = 60 } = {}) {
  const base = api.replace(/\/$/, ""), d = lerImagens(); let lidas = 0;
  const pendentes = lista.filter(({ img }) => { const x = d[img]; return !(x?.tags && x.digital === digital(arquivoDe(img))); });
  const { default: sharp } = await import("sharp");
  for (const it of pendentes.slice(0, limite)) {
    const f = arquivoDe(it.img), h = digital(f);
    const buf = await sharp(f).resize(1024, 1024, { fit: "inside" }).jpeg({ quality: 82 }).toBuffer();
    const auth = { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${await token()}` };
    const r1 = await fetch(`${base}/api/ai/describe-image`, { method: "POST", headers: auth, body: JSON.stringify({ image: { base64: buf.toString("base64"), mimeType: "image/jpeg" } }) });
    if (r1.status === 401 || r1.status === 403) return { lidas, faltam: pendentes.length - lidas, erro: "semSessao" };
    if (r1.status === 402) return { lidas, faltam: pendentes.length - lidas, erro: "semCreditos" };
    if (!r1.ok) return { lidas, faltam: pendentes.length - lidas, erro: `describe ${r1.status}` };
    const { description = "" } = await r1.json();
    const prompt = `Classifique esta imagem de um projeto de branding pelas palavras da descrição. Responda em português, palavras curtas e minúsculas.\nNo mapa ela se chama "${it.titulo}" (${it.tipo}).\nDescrição: ${String(description).slice(0, 4000)}`;
    const r2 = await fetch(`${base}/api/ai/json`, { method: "POST", headers: auth, body: JSON.stringify({ prompt, schema: SCHEMA, temperature: 0.2 }) });
    if (r2.status === 402) return { lidas, faltam: pendentes.length - lidas, erro: "semCreditos" };
    if (!r2.ok) return { lidas, faltam: pendentes.length - lidas, erro: `json ${r2.status}` };
    const j = (await r2.json()).json || {};
    const atual = lerImagens()[it.img] || {};
    d[it.img] = { ...(atual.digital === h ? atual : {}), digital: h, descricao: String(j.descricao || "").slice(0, 300),
      tags: Object.fromEntries(TAGS.map((k) => [k, limpa(j[k])])), em: new Date().toISOString().slice(0, 10) };
    gravar(d); lidas++;
  }
  return { lidas, faltam: Math.max(0, pendentes.length - lidas) };
}

/** Junta o que foi lido em cada nó com imagem: `imgCores`, `imgTags` ({ estilo: [...], ... }), `imgDescricao`. Pura. */
export function aplicarImagens(mapa, d = lerImagens()) {
  return { ...mapa, nos: mapa.nos.map((n) => {
    const x = n.img && d[n.img]; if (!x) return n;
    return { ...n, ...(x.cores && { imgCores: x.cores }), ...(x.tags && { imgTags: x.tags }), ...(x.descricao && { imgDescricao: x.descricao }) };
  }) };
}

/** Os mapas do workspace (dados/<slug>.json), cada um com a marca no campo `marca`. */
export function mapasDoWorkspace() {
  return fs.readdirSync(ws().dados).filter((f) => f.endsWith(".json") && !f.startsWith("_"))
    .map((f) => { try { const m = JSON.parse(readFileSync(join(ws().dados, f), "utf8")); return { ...m, marca: m.marca || f.slice(0, -5) }; } catch { return null; } })
    .filter((m) => Array.isArray(m?.nos));
}

import { fileURLToPath } from "node:url";
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const lista = imagensDosMapas(mapasDoWorkspace());
  const n = await lerPaletas(lista);
  const d = lerImagens(), comTags = lista.filter(({ img }) => d[img]?.tags).length;
  console.log(`imagens: ${lista.length} no mapa · ${n} paletas novas · ${comTags} com tags (as tags vêm da IA da Visant: "Ler imagens" no Atlas, com a sua conta)`);
}

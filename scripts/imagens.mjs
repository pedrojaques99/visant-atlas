// Leitura das imagens do mapa: a paleta de cada uma (local, de graça) e, com a conta da Visant, descrição + tags de estilo.
// Tudo fica em dados/_imagens.json, por caminho da imagem (/midia/...), junto da impressão digital do arquivo:
// a imagem trocada é lida de novo, a mesma nunca é lida (nem cobrada) duas vezes. O arquivo da imagem não é tocado.
//   npm run imagens            → paletas de todas as imagens que faltam
//   npm run imagens -- --tags  → descrição e tags com o Claude Code da máquina (a assinatura de quem usa, sem API)
//   POST /api/mapa/<slug>/imagens/ler → o mesmo pelo Atlas: local usa o Claude Code; na nuvem, a IA da Visant (crédito da conta)
import { baixarImagem } from "./link.mjs";
import { anotar } from "./uso.mjs";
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

/** Bytes da imagem de um nó: o arquivo da mídia, ou a URL https (até 25 MB, 15 s). */
export async function bytesDe(img) {
  const f = arquivoDe(img); if (f) return readFileSync(f);
  if (!/^https:\/\//.test(img || "")) throw Object.assign(new Error("imagem inválida"), { codigo: "imagemInvalida" });
  return baixarImagem(img, { permitirLocal: process.env.ATLAS_LINK_LOCAL === "1" && process.env.ATLAS_MODO !== "nuvem" }); // nunca endereço interno (o link pode ter vindo de og:image de terceiro)
}
/** Troca as tags de uma imagem (edição à mão): só os eixos conhecidos, até 12 por eixo, sem repetir. Devolve as tags gravadas. */
export function editarTags(img, tags) {
  const d = lerImagens(), x = d[img] || {};
  const novas = Object.fromEntries(TAGS.map((k) => [k, [...new Set((Array.isArray(tags?.[k]) ? tags[k] : x.tags?.[k] || []).map((t) => String(t).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 12)]));
  d[img] = { ...x, tags: novas, editadas: new Date().toISOString().slice(0, 10) }; gravar(d);
  return novas;
}
/** Paleta local: até 6 cores, da mais presente pra menos. */
export async function paletaDe(f) {
  const { default: sharp } = await import("sharp");
  const { Vibrant } = await import("node-vibrant/node");
  const buf = await sharp(f).resize(256, 256, { fit: "inside" }).png().toBuffer();
  const p = await Vibrant.from(buf).getPalette();
  return Object.values(p).filter(Boolean).sort((a, b) => b.population - a.population).map((s) => s.hex).filter((h, i, a) => a.indexOf(h) === i).slice(0, 6); // imagem chapada repete a mesma cor em vários papéis
}

/** Preenche as paletas que faltam (ou de imagem que mudou). Devolve quantas leu. */
export async function lerPaletas(lista) {
  const d = lerImagens(); let n = 0;
  for (const { img } of lista) {
    const f = arquivoDe(img), x = d[img];
    if (!f) { // remota (link colado): sem arquivo pra conferir a digital; lida uma vez
      if (x?.cores || !/^https:\/\//.test(img || "")) continue;
      try { d[img] = { ...x, cores: await paletaDe(await bytesDe(img)) }; n++; } catch { /* origem fora do ar: fica sem paleta */ }
      continue;
    }
    const h = digital(f);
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

/** Leitor pela IA da Visant (nuvem): describe-image + /api/ai/json com o token da conta (crédito de quem pede). */
/** O que o mapa já sabe da imagem, pra descrição da Visant reconhecer a peça (livro, mockup) em vez de descrever genérico. */
export const contextoDe = (it) => [it.titulo && `Título no mapa: "${String(it.titulo).slice(0, 200)}"`, it.tipo && `tipo de nó: ${it.tipo}`, it.marca && `marca: ${it.marca}`].filter(Boolean).join("; ").slice(0, 500);

export function leitorVisant(token, { api = process.env.VISANT_API || "https://api.visantlabs.com" } = {}) {
  const base = api.replace(/\/$/, "");
  return async (it, buf) => {
    const auth = { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${await token()}` };
    const r1 = await fetch(`${base}/api/ai/describe-image`, { method: "POST", headers: auth, body: JSON.stringify({ image: { base64: buf.toString("base64"), mimeType: "image/jpeg" }, context: contextoDe(it) }) });
    if (r1.status === 401 || r1.status === 403) throw Object.assign(new Error("sem sessão"), { codigo: "semSessao" });
    if (r1.status === 402) throw Object.assign(new Error("sem créditos"), { codigo: "semCreditos" });
    if (!r1.ok) throw Object.assign(new Error(`describe ${r1.status}`), { codigo: `describe ${r1.status}` });
    const d1 = await r1.json(), { description = "" } = d1;
    anotar({ provedor: "visant", modelo: d1.usage?.model, creditos: d1.usage?.credits ?? d1.creditsUsed, tokensIn: d1.usage?.inputTokens, tokensOut: d1.usage?.outputTokens });
    const prompt = `Classifique esta imagem de um projeto de branding pelas palavras da descrição. Responda em português, palavras curtas e minúsculas.\nNo mapa ela se chama "${it.titulo}" (${it.tipo}).\nDescrição: ${String(description).slice(0, 4000)}`;
    const r2 = await fetch(`${base}/api/ai/json`, { method: "POST", headers: auth, body: JSON.stringify({ prompt, schema: SCHEMA, temperature: 0.2 }) });
    if (r2.status === 402) throw Object.assign(new Error("sem créditos"), { codigo: "semCreditos" });
    if (!r2.ok) throw Object.assign(new Error(`json ${r2.status}`), { codigo: `json ${r2.status}` });
    const d2 = await r2.json(); anotar({ provedor: "visant", modelo: d2.usage?.model, creditos: d2.usage?.credits, tokensIn: d2.usage?.inputTokens, tokensOut: d2.usage?.outputTokens });
    return d2.json || {};
  };
}

/**
 * Pergunta ao Claude Code da máquina (local) e recebe JSON no schema: gasta a assinatura de quem usa (o login do `claude`),
 * sem chave de API. Roda `claude -p` numa pasta temporária só com os `arquivos` dados, sem MCP, skills nem configurações,
 * com a ferramenta Read e nada mais (--json-schema garante o formato). Sem shell: os argumentos vão inteiros.
 */
export async function claudeJson({ prompt, schema, arquivos = {}, sistema, bin = process.env.ATLAS_CLAUDE || "claude", modelo = process.env.ATLAS_CLAUDE_MODELO || "sonnet", prazo = 180000 }) {
  const { mkdtempSync, rmSync } = fs, { tmpdir } = await import("node:os"), { execFile } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "atlas-ia-"));
  try {
    for (const [nome, buf] of Object.entries(arquivos)) writeFileSync(join(dir, nome), buf);
    const args = ["-p", prompt, "--json-schema", JSON.stringify(schema), "--output-format", "json", "--tools", "Read", "--allowedTools", "Read",
      "--model", modelo, "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--system-prompt", sistema];
    const saida = await new Promise((ok, erro) => execFile(bin, args, { cwd: dir, timeout: prazo, maxBuffer: 8 << 20, windowsHide: true },
      (e, out) => (e && !out ? erro(Object.assign(new Error(e.code === "ENOENT" ? "Claude Code não encontrado" : e.message), { codigo: e.code === "ENOENT" ? "semClaude" : "claude" })) : ok(out))));
    const j = JSON.parse(saida);
    anotar({ provedor: "claude", modelo, usd: j.total_cost_usd, tokensIn: (j.usage?.input_tokens || 0) + (j.usage?.cache_read_input_tokens || 0), tokensOut: j.usage?.output_tokens }); // assinatura de quem usa: usd é o equivalente, não cobrança
    if (j.is_error) throw Object.assign(new Error(String(j.result || "erro do Claude").slice(0, 200)), { codigo: /log ?in|auth/i.test(j.result || "") ? "semSessao" : "claude" });
    return j.structured_output || JSON.parse(j.result || "{}");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Leitor de imagem pelo Claude Code da máquina (local). */
export function leitorClaude(opcoes = {}) {
  return (it, buf) => claudeJson({ ...opcoes, schema: SCHEMA, arquivos: { "imagem.jpg": buf }, sistema: "Você classifica imagens de projetos de branding.",
    prompt: `Leia a imagem imagem.jpg e classifique-a. No mapa ela se chama "${String(it.titulo).replace(/"/g, "'")}" (${it.tipo}). Responda em português, palavras curtas e minúsculas.` });
}

/** /api/ai/json da Visant com o token de quem pede (nuvem). */
export async function visantJson(token, { prompt, schema, api = process.env.VISANT_API || "https://api.visantlabs.com" }) {
  const r = await fetch(`${api.replace(/\/$/, "")}/api/ai/json`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${await token()}` }, body: JSON.stringify({ prompt, schema, temperature: 0.2 }) });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("sem sessão"), { codigo: "semSessao" });
  if (r.status === 402) throw Object.assign(new Error("sem créditos"), { codigo: "semCreditos" });
  if (!r.ok) throw Object.assign(new Error(`json ${r.status}`), { codigo: `json ${r.status}` });
  const d = await r.json(); anotar({ provedor: "visant", modelo: d.usage?.model, creditos: d.usage?.credits, tokensIn: d.usage?.inputTokens, tokensOut: d.usage?.outputTokens });
  return d.json || {};
}

/**
 * Descreve e classifica as imagens que ainda não têm tags com o `leitor` (leitorVisant ou leitorClaude).
 * Grava uma a uma (parar no meio não perde o que já foi lido); para no primeiro erro; devolve { lidas, faltam, erro? }.
 */
export async function lerTags(lista, leitor, { limite = 60, aoLer, forcar = false } = {}) {
  const d = lerImagens(); let lidas = 0;
  // remota (https, ex. biblioteca da Visant linkada) não tem arquivo pra conferir a digital: tag lida vale
  const pendentes = lista.filter(({ img }) => { const x = d[img], f = arquivoDe(img); return forcar || !(x?.tags && (!f || x.digital === digital(f))); });
  const { default: sharp } = await import("sharp");
  for (const it of pendentes.slice(0, limite)) {
    const orig = await bytesDe(it.img), h = createHash("sha1").update(orig).digest("hex").slice(0, 16);
    const buf = await sharp(orig).resize(1024, 1024, { fit: "inside" }).jpeg({ quality: 82 }).toBuffer();
    let j;
    try { j = await leitor(it, buf); } catch (e) { return { lidas, faltam: pendentes.length - lidas, erro: e.codigo || e.message }; }
    const atual = lerImagens()[it.img] || {};
    d[it.img] = { ...(atual.digital === h ? atual : {}), digital: h, descricao: String(j.descricao || "").slice(0, 300),
      tags: Object.fromEntries(TAGS.map((k) => [k, limpa(j[k])])), em: new Date().toISOString().slice(0, 10) };
    gravar(d); lidas++; aoLer?.(it, lidas, pendentes.length);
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
  if (process.argv.includes("--tags")) { // tags com o Claude Code da máquina (a sua assinatura)
    const r = await lerTags(lista, leitorClaude(), { aoLer: (it, i, t) => console.log(`  ${i}/${t} ${it.titulo}`) });
    if (r.erro) console.log(`parou: ${r.erro === "semClaude" ? "instale e entre no Claude Code (claude)" : r.erro}`);
  }
  const d = lerImagens(), comTags = lista.filter(({ img }) => d[img]?.tags).length;
  console.log(`imagens: ${lista.length} no mapa · ${n} paletas novas · ${comTags} com tags ${comTags < lista.length ? ' (tags: npm run imagens -- --tags, com o seu Claude Code)' : ''}`);
}

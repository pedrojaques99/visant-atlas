// Ida e volta de um workspace num zip (fflate). Uma regra só pra exportar (servidor e npm run exportar) e importar.
// O zip leva atlas.config.json, dados/*.json, midia/ (imagens) e docs/ (texto). Nunca leva sessões, convites
// (_acessos.json: hash de link e conta de quem aceitou) nem temporários; na importação eles ficam os do destino.
// Importar confere TUDO antes de escrever: caminho (zip-slip), lista de pastas e tipos, tamanho descomprimido
// declarado contra a cota (antes de inflar: zip bomb), JSON que abre. Depois grava numa pasta ao lado e troca
// de uma vez, guardando o workspace anterior em <raiz>.anterior (um só backup).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, existsSync, cpSync } from "node:fs";
import { join, relative, sep, dirname, normalize } from "node:path";
import { randomBytes } from "node:crypto";
import { zipSync, unzipSync } from "fflate";

const erro = (msg, status = 400) => Object.assign(new Error(msg), { status, codigo: "zipInvalido" });
const MAX_ARQUIVOS = 20000;
const IMAGEM = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const TEXTO = /\.(md|txt)$/i;
// do destino, nunca do zip: sessões de login, convites, temporários, segredos e lixo de sistema
const PULA = (rel) => {
  const nome = rel.split("/").at(-1);
  return /^sessoes/i.test(nome) || rel === "dados/_acessos.json" || /\.tmp$/i.test(nome) || /^\.env/i.test(nome)
    || /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(nome) || rel.startsWith("__MACOSX/");
};
/** O que o destino guarda do workspace atual na troca (o zip não traz). */
const PRESERVA = (rel) => /^sessoes/i.test(rel) || rel === "dados/_acessos.json";

/** "entra", "pula" (não vai no zip, sem erro) ou a razão da recusa. `rel` usa "/". */
export function classificar(rel) {
  if (PULA(rel)) return "pula";
  if (rel === "atlas.config.json") return "entra";
  const [topo, ...resto] = rel.split("/");
  if (topo === "dados" && resto.length === 1 && /\.json$/i.test(resto[0])) return "entra";
  if (topo === "midia" && resto.length >= 1 && IMAGEM.test(rel)) return "entra";
  if (topo === "docs" && resto.length >= 1 && TEXTO.test(rel)) return "entra";
  return `fora do formato do workspace: ${rel}`;
}

/** Nome de entrada seguro: relativo, sem "..", ".", NUL, "\", ":" nem caractere de controle. */
export function caminhoSeguro(nome) {
  if (typeof nome !== "string" || !nome || nome.length > 400) return false;
  if (/[\0\\:*?"<>|\x01-\x1f]/.test(nome) || nome.startsWith("/")) return false;
  return nome.split("/").every((s) => s && s !== "." && s !== "..");
}

/** Arquivos do workspace que vão no zip: { rel: Buffer }. `fora` recebe o que ficou de fora por não caber no formato. */
export function arquivosDoWorkspace(raiz, fora = []) {
  const arqs = {};
  const anda = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name), rel = relative(raiz, f).split(sep).join("/");
      if (e.isDirectory()) { if (!PULA(rel + "/x")) anda(f); continue; }
      const c = classificar(rel);
      if (c === "entra") arqs[rel] = readFileSync(f); else if (c !== "pula") fora.push(rel);
    }
  };
  anda(raiz); return arqs;
}
export const zipar = (raiz, fora) => zipSync(arquivosDoWorkspace(raiz, fora), { level: 6 });

/**
 * Confere e abre um zip de workspace. Nada é inflado antes de todas as entradas passarem (nome, formato, tamanho).
 * Devolve { rel: Uint8Array } só com o que entra. Erro com status 400 (formato) ou 413 (grande demais).
 */
export function lerZip(buf, { cota }) {
  const dados = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const entram = new Set();
  let total = 0, n = 0;
  // 1ª passada: só o diretório central (o filtro devolve false: nada é descomprimido)
  try {
    unzipSync(dados, { filter: (f) => {
      if (++n > MAX_ARQUIVOS) throw erro(`Zip com arquivos demais (máximo ${MAX_ARQUIVOS}).`);
      if (!caminhoSeguro(f.name.replace(/\/$/, ""))) throw erro(`Caminho recusado no zip: ${JSON.stringify(f.name.slice(0, 120))}`);
      if (f.name.endsWith("/")) return false; // pasta
      const c = classificar(f.name);
      if (c === "pula") return false;
      if (c !== "entra") throw erro(`Zip recusado: ${c}`);
      if (entram.has(f.name)) throw erro(`Arquivo repetido no zip: ${f.name}`);
      if (f.compression !== 0 && f.compression !== 8) throw erro(`Compressão não suportada em ${f.name}`);
      total += f.originalSize;
      if (total > cota) throw erro(`O workspace descomprimido passa do limite de ${(cota / 1e6).toFixed(0)} MB.`, 413);
      entram.add(f.name); return false;
    } });
  } catch (e) { if (e.codigo) throw e; throw erro("Isto não é um zip válido."); }
  if (!entram.has("atlas.config.json")) throw erro("O zip não tem atlas.config.json: não parece um workspace do Atlas.");
  // 2ª passada: infla só o que entra. O fflate infla cada um num buffer do tamanho declarado: mentir no cabeçalho não cresce memória.
  let arqs;
  try { arqs = unzipSync(dados, { filter: (f) => entram.has(f.name) }); }
  catch { throw erro("O zip está corrompido."); }
  for (const [rel, b] of Object.entries(arqs)) {
    if (!rel.endsWith(".json")) continue;
    try { JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b)); } catch { throw erro(`JSON inválido no zip: ${rel}`); }
  }
  return arqs;
}

/**
 * Troca o workspace `raiz` pelos `arquivos`. Grava numa pasta nova ao lado, copia o que o destino guarda (sessões,
 * convites), e troca com dois renames seguidos no mesmo tique (nenhum pedido roda no meio). O anterior vira
 * <raiz>.anterior (o backup anterior a esse sai). Devolve o caminho do backup.
 */
export function trocarWorkspace(raiz, arquivos) {
  raiz = normalize(raiz);
  const tmp = `${raiz}.importando-${randomBytes(6).toString("hex")}`, bak = `${raiz}.anterior`;
  try {
    mkdirSync(tmp, { recursive: true });
    for (const [rel, b] of Object.entries(arquivos)) {
      if (!caminhoSeguro(rel)) throw erro(`Caminho recusado: ${rel}`);
      const f = normalize(join(tmp, rel));
      if (!f.startsWith(tmp + sep)) throw erro(`Caminho recusado: ${rel}`);
      mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b);
    }
    if (existsSync(raiz)) {
      const anda = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = join(d, e.name), rel = relative(raiz, f).split(sep).join("/");
        if (e.isDirectory()) anda(f); else if (PRESERVA(rel)) { mkdirSync(dirname(join(tmp, rel)), { recursive: true }); cpSync(f, join(tmp, rel)); }
      } };
      anda(raiz);
    }
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
  rmSync(bak, { recursive: true, force: true });
  const tinha = existsSync(raiz);
  if (tinha) renameSync(raiz, bak);
  try { renameSync(tmp, raiz); }
  catch (e) { if (tinha) renameSync(bak, raiz); rmSync(tmp, { recursive: true, force: true }); throw e; }
  return tinha ? bak : null;
}

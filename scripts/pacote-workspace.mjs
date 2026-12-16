// Ida e volta de um workspace num zip. Uma regra só pra exportar (servidor e npm run exportar) e importar.
// O zip leva atlas.config.json, dados/*.json, midia/ (imagens) e docs/ (texto). Nunca leva sessões, convites
// (_acessos.json: hash de link e conta de quem aceitou) nem temporários; na importação eles ficam os do destino.
//
// Importar confere TUDO antes de escrever:
// - o zip é lido aqui (diretório central + cabeçalhos locais), não por biblioteca: offset repetido ou sobreposto,
//   zip64, criptografia e várias partes são recusados, e "guardado" (sem compressão) tem que ter tamanho = comprimido;
// - nome: relativo, sem "..", NUL, "\", ":", nome reservado do Windows, segmento terminando em ponto ou espaço;
//   comparado em minúsculas (no Windows _ACESSOS.json É _acessos.json); pasta e arquivo com o mesmo nome não;
// - formato: lista de pastas e tipos; em dados/, slug.json ou um dos arquivos _ conhecidos;
// - tamanho: a soma declarada contra a cota ANTES de inflar, e depois cada entrada inflada com teto no tamanho
//   declarado (zlib para assim que passa: maxOutputLength), conferindo tamanho real e CRC;
// - conteúdo: JSON que abre, e todo campo que vira src/href/style (img, logo, url, cor…) pela regra de ui/seguro.mjs.
// Depois grava numa pasta ao lado e troca de uma vez, guardando o workspace anterior em <raiz>.anterior (um só backup).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, existsSync, cpSync, statSync } from "node:fs";
import { join, relative, sep, dirname, normalize } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { inflateRawSync, crc32 } from "node:zlib";
import { zipSync } from "fflate";
import { CAMPOS, corValida, slugValido } from "../ui/seguro.mjs";

const erro = (msg, status = 400) => Object.assign(new Error(msg), { status, codigo: "zipInvalido" });
const MAX_ARQUIVOS = 20000;
const IMAGEM = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const TEXTO = /\.(md|txt)$/i;
/** Arquivos _ de dados/ que o Atlas lê (fora _acessos.json, que é do destino). */
export const DADOS_INTERNOS = ["_board.json", "_licoes.json", "_icones.json"];
const RESERVADO = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\..*)?$/i;
// do destino, nunca do zip: sessões de login, convites, temporários, segredos e lixo de sistema (em minúsculas)
const PULA = (rel) => {
  const r = rel.toLowerCase(), nome = r.split("/").at(-1);
  return nome.startsWith("sessoes") || r === "dados/_acessos.json" || nome.endsWith(".tmp") || nome.startsWith(".env")
    || r.startsWith(".cache/") // miniaturas geradas pelo servidor (scripts/miniatura.mjs): refeitas sob demanda
    || nome === ".nuvem-base.json" // o retrato da última sincronia com a nuvem é só desta máquina (scripts/nuvem-local.mjs)
    || ["._ds_store", ".ds_store", "thumbs.db", "desktop.ini"].includes(nome) || r.startsWith("__macosx/");
};
/** O que o destino guarda do workspace atual na troca (o zip não traz). */
const PRESERVA = (rel) => /^sessoes/i.test(rel) || rel.toLowerCase() === "dados/_acessos.json";

/** "entra", "pula" (não vai no zip, sem erro) ou a razão da recusa. `rel` usa "/". */
export function classificar(rel) {
  if (PULA(rel)) return "pula";
  if (rel === "atlas.config.json") return "entra";
  const [topo, ...resto] = rel.split("/");
  if (topo === "dados" && resto.length === 1 && (/^[a-z0-9-]+\.json$/.test(resto[0]) || DADOS_INTERNOS.includes(resto[0]))) return "entra";
  if (topo === "midia" && resto.length >= 1 && IMAGEM.test(rel)) return "entra";
  if (topo === "docs" && resto.length >= 1 && TEXTO.test(rel)) return "entra";
  return `fora do formato do workspace: ${rel}`;
}

/** Nome de entrada seguro: relativo, sem "..", ".", NUL, "\", ":", controle, nome reservado do Windows, nem segmento terminando em ponto/espaço. */
export function caminhoSeguro(nome) {
  if (typeof nome !== "string" || !nome || nome.length > 400) return false;
  if (/[\0\\:*?"<>|\x01-\x1f\x7f]/.test(nome) || nome.startsWith("/")) return false;
  return nome.split("/").every((s) => s && s !== "." && s !== ".." && !/[. ]$/.test(s) && !RESERVADO.test(s));
}

/** Anda no workspace e chama fn(rel, caminho) pra cada arquivo que vai no zip; `fora` recebe o que não cabe no formato. */
function percorre(raiz, fn, fora = []) {
  const anda = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name), rel = relative(raiz, f).split(sep).join("/");
      if (e.isSymbolicLink()) continue; // atalho/junção: não segue (EISDIR no hash e escrita fora do workspace)
      if (e.isDirectory()) { if (!PULA(rel + "/x")) anda(f); continue; }
      const c = classificar(rel);
      if (c === "entra") fn(rel, f); else if (c !== "pula") fora.push(rel);
    }
  };
  anda(raiz);
}
/** Arquivos do workspace que vão no zip: { rel: Buffer }. `fora` recebe o que ficou de fora por não caber no formato. */
export function arquivosDoWorkspace(raiz, fora = []) {
  const arqs = {};
  percorre(raiz, (rel, f) => { arqs[rel] = readFileSync(f); }, fora);
  return arqs;
}
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const hashes = new Map(); // caminho → { m: mtimeMs, c: ctimeMs, t: tamanho, h }: só relê o arquivo que mudou
/** { rel: sha256 } do mesmo conjunto de arquivos do zip. Barato: só lê o arquivo cujo mtime ou tamanho mudou. */
export function manifestoDoWorkspace(raiz) {
  const out = {};
  percorre(raiz, (rel, f) => {
    const st = statSync(f), m = hashes.get(f);
    if (m && m.m === st.mtimeMs && m.c === st.ctimeMs && m.t === st.size) return void (out[rel] = m.h);
    const h = sha256(readFileSync(f)); hashes.set(f, { m: st.mtimeMs, c: st.ctimeMs, t: st.size, h }); out[rel] = h;
  });
  return out;
}
export const zipar = (raiz, fora) => zipSync(arquivosDoWorkspace(raiz, fora), { level: 6 });

/** Entradas do zip pelo diretório central, com a área de dados de cada uma conferida no cabeçalho local. */
function entradas(buf) {
  const u16 = (o) => buf.readUInt16LE(o), u32 = (o) => buf.readUInt32LE(o), ruim = () => erro("Isto não é um zip válido.");
  if (buf.length < 22) throw ruim();
  let e = buf.length - 22; const min = Math.max(0, e - 0xffff);
  while (e >= min && u32(e) !== 0x06054b50) e--;
  if (e < min) throw ruim();
  if (e >= 20 && u32(e - 20) === 0x07064b50) throw erro("Zip64 não é aceito (um workspace não chega lá).");
  const n = u16(e + 10), tamCd = u32(e + 12), offCd = u32(e + 16);
  if (u16(e + 4) || u16(e + 6) || u16(e + 8) !== n) throw erro("Zip em várias partes não é aceito.");
  if (n > MAX_ARQUIVOS) throw erro(`Zip com arquivos demais (máximo ${MAX_ARQUIVOS}).`);
  if (offCd + tamCd > e) throw ruim();
  const lista = [];
  for (let i = 0, o = offCd; i < n; i++) {
    if (o + 46 > offCd + tamCd || u32(o) !== 0x02014b50) throw ruim();
    const flags = u16(o + 8), metodo = u16(o + 10), crc = u32(o + 16), comp = u32(o + 20), orig = u32(o + 24);
    const nl = u16(o + 28), xl = u16(o + 30), cl = u16(o + 32), off = u32(o + 42);
    const bnome = buf.subarray(o + 46, o + 46 + nl), nome = bnome.toString(flags & 0x800 ? "utf8" : "latin1");
    o += 46 + nl + xl + cl;
    if (o > offCd + tamCd) throw ruim();
    if (comp === 0xffffffff || orig === 0xffffffff || off === 0xffffffff) throw erro("Zip64 não é aceito (um workspace não chega lá).");
    if (flags & 1) throw erro(`Entrada cifrada no zip: ${nome}`);
    if (off + 30 > offCd || u32(off) !== 0x04034b50) throw ruim();
    const lnl = u16(off + 26), inicio = off + 30 + lnl + u16(off + 28), fim = inicio + comp;
    if (fim > offCd || !buf.subarray(off + 30, off + 30 + lnl).equals(bnome)) throw erro(`Cabeçalho local não confere com o diretório: ${nome}`);
    lista.push({ nome, metodo, crc, comp, orig, off, inicio, fim });
  }
  // cada entrada tem a sua área: offset repetido ou sobreposto (dados compartilhados entre entradas) não
  const ord = [...lista].sort((a, b) => a.off - b.off);
  for (let i = 1; i < ord.length; i++) if (ord[i].off < ord[i - 1].fim) throw erro(`Entradas do zip dividem os mesmos dados: ${ord[i - 1].nome} e ${ord[i].nome}`);
  return lista;
}

/** Confere os campos que viram src/href/style e o mapaInicial. Recusa dizendo arquivo e campo. */
// Números da ficha comercial (deals, contratos, propostas) que a tela formata: chegam como número ou nada.
const NUMEROS = new Set(["valor", "chance", "horas", "aberturas"]), FICHA = /(^|\.)(ficha|deals|propostas|jobs)(\[\d+\])*($|\.)/;
function conferirCampos(rel, obj) {
  const anda = (v, cam) => {
    if (Array.isArray(v)) return v.forEach((x, i) => anda(x, `${cam}[${i}]`));
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      const c = cam ? `${cam}.${k}` : k;
      if (k === "cores" && Array.isArray(x)) { x.forEach((cor, i) => { if (!corValida(cor)) throw erro(`${rel}: ${c}[${i}] não é uma cor (#hex ou oklch).`); }); continue; }
      if (NUMEROS.has(k) && x != null && FICHA.test(cam) && !Number.isFinite(x)) throw erro(`${rel}: ${c} tem que ser um número.`);
      if (CAMPOS[k] && x != null && x !== "" && !CAMPOS[k](x)) throw erro(`${rel}: ${c} tem um valor que não é permitido (${JSON.stringify(String(x).slice(0, 60))}).`);
      anda(x, c);
    }
  };
  anda(obj, "");
  if (rel === "dados/_icones.json") for (const [k, v] of Object.entries(obj || {})) if (!/^[a-z]+$/.test(k) || !/^[a-z0-9-]+$/.test(String(v))) throw erro(`dados/_icones.json: ${k} não é um ícone do catálogo.`);
  if (rel === "atlas.config.json" && obj.mapaInicial != null && !slugValido(obj.mapaInicial)) throw erro(`atlas.config.json: mapaInicial tem que ser um slug (a-z, 0-9, -).`);
}

/**
 * Confere e abre um zip de workspace. Devolve { rel: Buffer } só com o que entra.
 * Erro com status 400 (formato, caminho, campo) ou 413 (grande demais).
 */
export function lerZip(dados, { cota }) {
  const buf = Buffer.isBuffer(dados) ? dados : Buffer.from(dados.buffer ? dados : new Uint8Array(dados));
  const lista = entradas(buf);
  const arquivos = new Map(), pastas = new Set(); // em minúsculas: o que colide no Windows colide aqui
  let declarado = 0;
  for (const x of lista) {
    const pasta = x.nome.endsWith("/"), nome = pasta ? x.nome.slice(0, -1) : x.nome;
    if (!caminhoSeguro(nome)) throw erro(`Caminho recusado no zip: ${JSON.stringify(x.nome.slice(0, 120))}`);
    const baixo = nome.toLowerCase();
    const partes = baixo.split("/");
    for (let i = 1; i < partes.length; i++) pastas.add(partes.slice(0, i).join("/"));
    if (pasta) { pastas.add(baixo); continue; }
    if (x.metodo !== 0 && x.metodo !== 8) throw erro(`Compressão não suportada em ${nome}`);
    if (x.metodo === 0 && x.comp !== x.orig) throw erro(`Tamanho não confere em ${nome}`);
    const c = classificar(nome);
    if (c === "pula") continue;
    if (c !== "entra") throw erro(`Zip recusado: ${c}`);
    if (arquivos.has(baixo)) throw erro(`Arquivo repetido no zip: ${nome}`);
    arquivos.set(baixo, x);
    declarado += x.orig;
    if (declarado > cota) throw erro(`O workspace descomprimido passa do limite de ${(cota / 1e6).toFixed(1).replace(/\.0$/, "")} MB.`, 413);
  }
  for (const k of arquivos.keys()) if (pastas.has(k)) throw erro(`Pasta e arquivo com o mesmo nome no zip: ${k}`);
  if (!arquivos.has("atlas.config.json")) throw erro("O zip não tem atlas.config.json: não parece um workspace do Atlas.");
  // infla entrada por entrada, com teto no tamanho declarado: quem mente no cabeçalho para no teto
  const out = {}; let real = 0;
  for (const x of arquivos.values()) {
    const cru = buf.subarray(x.inicio, x.fim);
    let b;
    if (x.metodo === 0) b = Buffer.from(cru);
    else {
      try { b = inflateRawSync(cru, { maxOutputLength: Math.max(1, x.orig) }); }
      catch (e) { if (e.code === "ERR_BUFFER_TOO_LARGE" || e instanceof RangeError) throw erro(`${x.nome} descomprime maior do que o zip declara.`, 413); throw erro(`O zip está corrompido em ${x.nome}.`); }
    }
    if (b.length !== x.orig) throw erro(`${x.nome} descomprime maior do que o zip declara.`, 413);
    if ((crc32(b) >>> 0) !== x.crc) throw erro(`O zip está corrompido em ${x.nome} (CRC).`);
    real += b.length;
    if (real > cota) throw erro(`O workspace descomprimido passa do limite.`, 413);
    out[x.nome] = b;
  }
  for (const [rel, b] of Object.entries(out)) {
    if (!rel.endsWith(".json")) continue;
    let obj;
    try { obj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b)); } catch { throw erro(`JSON inválido no zip: ${rel}`); }
    conferirCampos(rel, obj);
  }
  return out;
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
      mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b, { flag: "wx" });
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

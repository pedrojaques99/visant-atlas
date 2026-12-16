// Visant Atlas: servidor. Node puro, sem dependências.
// npm run dev → http://localhost:5208 (dados em ATLAS_DIR, padrão ./workspace)
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, readdirSync, renameSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize, dirname, sep, relative, basename } from "node:path";
import { spawn } from "node:child_process";
import { gzipSync, brotliCompressSync, constants as ZC } from "node:zlib";
import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { zipar, lerZip, trocarWorkspace, manifestoDoWorkspace, sha256 } from "./scripts/pacote-workspace.mjs";
import { criarNuvemLocal } from "./scripts/nuvem-local.mjs";
import { criarSessaoMcp } from "./scripts/mcp-sessao.mjs";
import { RAIZ, NUVEM, ws, noWorkspace, semear, config } from "./scripts/lugar.mjs";
import { chamar, temCredencial, membrosComPessoa } from "./scripts/board-mcp.mjs";
import { gerarJson, iaPronta } from "./scripts/ia.mjs";
import { slugValido } from "./ui/seguro.mjs";
import { miniatura, LADOS } from "./scripts/miniatura.mjs";
import { EIXOS, eixoValido, eixoDoTexto, resumoArvore } from "./ui/direcao.mjs";
import { identificar, trocarToken, veMarca, lerAcessos, gravarAcessos, opcoesPrevia, cookie, origemLocal, COOKIE, COMO, WS, CONVITE } from "./scripts/identidade.mjs";
import { podarMapa, convidar, revogar, pessoaDoToken, pessoaDoSub } from "./scripts/acessos.mjs";
import { aplicarNotas, mudar as mudarNota, comentar, descomentar, chaveValida, marcaDaChave, mencoesDe } from "./scripts/notas.mjs";
import { sincronizar } from "./scripts/sync-board.mjs";
import { pastaNotas, lerCerebro, arquivosDoCerebro, aplicarCerebro, gravarNota, apagarNota, restaurarNota, idNota } from "./scripts/cerebro.mjs";
import { aplicarImagens, imagensDosMapas, mapasDoWorkspace, lerPaletas, lerTags, leitorVisant, leitorClaude, arqImagens, claudeJson, visantJson, editarTags, lerImagens } from "./scripts/imagens.mjs";
import { sugerir as sugerirRefs, tituloDeArquivo } from "./scripts/sugerir-refs.mjs";
import { soltar, guardar, IMAGENS } from "./scripts/soltar.mjs";
import { lerLink } from "./scripts/link.mjs";
import { medir, registrar, lerUso, resumoUso } from "./scripts/uso.mjs";
import { relacoesSugeridas, tipoLigacao } from "./scripts/relacoes.mjs";
import { criarEntrar } from "./scripts/entrar-visant.mjs";

const PORTA = process.env.PORT ? Number(process.env.PORT) : 5208; // 0 = porta livre (testes)
// Nuvem (ATLAS_MODO=nuvem): um workspace por conta da Visant em NUVEM_DIR/<hash do sub>, com limites por conta.
const NUVEM_DIR = NUVEM ? normalize(process.env.NUVEM_DIR || join(RAIZ, "nuvem")) : null;
const MB = (v, padrao) => (Number(v) || padrao) * 1e6;
const COTA = MB(process.env.ATLAS_COTA_MB, 50);               // tamanho de um workspace
const MAX_CORPO = NUVEM ? MB(process.env.ATLAS_MAX_UPLOAD_MB, 2) : Infinity; // corpo de um pedido
const TAXA = Number(process.env.ATLAS_TAXA_MIN) || 300;          // pedidos de API por conta por minuto
if (NUVEM) {
  for (const v of ["ATLAS_URL_PUBLICA", "ATLAS_SEGREDO"]) if (!process.env[v]) throw new Error(`ATLAS_MODO=nuvem precisa de ${v}`);
  if (process.env.ATLAS_PROXY_CONFIAVEL === "0") console.warn("Aviso: ATLAS_PROXY_CONFIAVEL=0 na nuvem: atrás de um proxy, o limite do login vê todo mundo com o IP do proxy.");
  if (process.env.ATLAS_SEGREDO.length < 32) throw new Error("ATLAS_SEGREDO precisa de pelo menos 32 caracteres aleatórios");
  if (!process.env.VISANT_ATLAS_CLIENT_SECRET) console.warn("Aviso: sem VISANT_ATLAS_CLIENT_SECRET, o acesso por token (MCP) fica desligado (503). O login pelo navegador funciona.");
  mkdirSync(NUVEM_DIR, { recursive: true });
}
// Entrar com Visant: no local é opcional (só mostra quem é) e as sessões ficam no workspace; na nuvem é a porta
// de entrada e as sessões ficam em NUVEM_DIR (a sessão é que diz qual workspace abrir). Nunca no git.
const entrar = criarEntrar({ arquivo: () => (NUVEM ? join(NUVEM_DIR, "_sessoes.json") : ws().sessoes) });

// A página: script só de arquivo do próprio Atlas (libs em ui/vendor), nada inline, nenhum iframe; dado que escapar do esc() não roda.
const CSP_PAGINA = { "content-security-policy": ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com", "img-src 'self' data: blob: https:", "connect-src 'self' https://unpkg.com", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "base-uri 'none'",
  "frame-ancestors 'none'", "form-action 'self'"].join("; "), "x-content-type-options": "nosniff", "referrer-policy": "same-origin" };
const MIDIA_SEGURA = { "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff" };
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
const arqMapa = (slug) => join(ws().dados, `${slug.replace(/[^a-z0-9-]/g, "")}.json`);
const lerMapa = (slug) => JSON.parse(readFileSync(arqMapa(slug), "utf8"));
// Geração do workspace: a importação troca a pasta inteira. Um pedido que leu antes, esperou (IA, board, corpo) e
// grava depois não pode escrever o mapa velho por cima do importado: conferir() dá 409 se a geração mudou.
const geracoes = new Map(), pedido = new AsyncLocalStorage();
const geracao = () => geracoes.get(ws().raiz) || 0;
function conferir() {
  const s = pedido.getStore();
  if (s && s.g !== geracao()) throw Object.assign(new Error("O workspace foi trocado por uma importação enquanto isto rodava. Nada foi gravado: tente de novo."), { status: 409, codigo: "workspaceTrocado" });
}
function gravarMapa(slug, mapa) { // grava atômico: nunca deixa JSON pela metade
  conferir();
  mapa.atualizado = new Date().toISOString();
  const tmp = arqMapa(slug) + ".tmp";
  writeFileSync(tmp, JSON.stringify(mapa, null, 2));
  renameSync(tmp, arqMapa(slug));
}
const hoje = () => new Date().toISOString().slice(0, 10);
const novoId = (pref, mapa) => { let i = 1; while (mapa.nos.some((n) => n.id === `${pref}-${i}`)) i++; return `${pref}-${i}`; };

const lerIcones = () => { try { return JSON.parse(readFileSync(join(ws().dados, "_icones.json"), "utf8")); } catch { return {}; } };
let _nomesIcones;
const nomesIcones = () => (_nomesIcones ||= new Set(JSON.parse(readFileSync(join(RAIZ, "ui", "icones.json"), "utf8")).icones.map(([n]) => n)));
const SEM_ACESSO = `<!DOCTYPE html><meta charset="utf-8"><title>Visant Atlas</title><body style="background:#0c0c0c;color:#ededed;font:15px/1.5 system-ui;display:grid;place-items:center;height:100vh;margin:0"><p>Open Atlas with your personal link. Ask the studio admin for one.<br><span style="opacity:.6">Abra o Atlas pelo seu link pessoal. Peça um ao admin do estúdio.</span></p>`;
// devolve true: `if (x) return json(...)` e `if (barrar()) return` param de verdade
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", ...(NUVEM && { "cache-control": "private, no-store", vary: "cookie, authorization" }) }); res.end(JSON.stringify(obj)); return true; };

// ---------- entrega: compressão + ETag (304) + cache em memória invalidado por mtime ----------
// A resposta pronta (bytes, br, gzip, etag) só é refeita quando algum arquivo de origem muda (mtime/tamanho) ou o dia vira.
const COMPRIMIVEL = /^(text\/|application\/json|image\/svg)/;
function pacote(buf, tipo) {
  const p = { buf, tipo, etag: `"${createHash("sha1").update(buf).digest("base64url").slice(0, 20)}"` };
  if (COMPRIMIVEL.test(tipo) && buf.length > 1024) { p.br = brotliCompressSync(buf, { params: { [ZC.BROTLI_PARAM_QUALITY]: 5 } }); p.gz = gzipSync(buf, { level: 6 }); }
  return p;
}
/** `publico`: igual pra todos (código da UI). Na nuvem o resto é do workspace: private + Vary: Cookie, nunca num cache compartilhado. */
function entregar(req, res, p, cache = "no-cache", publico = false, extra = {}) {
  const priv = NUVEM && !publico;
  const h = { "content-type": p.tipo, "cache-control": priv ? "private, no-cache" : cache, etag: p.etag, vary: priv ? "accept-encoding, cookie, authorization" : "accept-encoding", ...(p.tipo.startsWith("text/html") && CSP_PAGINA), ...extra };
  if (req.headers["if-none-match"] === p.etag) { res.writeHead(304, h); return res.end(); }
  const ae = req.headers["accept-encoding"] || ""; let corpo = p.buf;
  if (p.br && /\bbr\b/.test(ae)) { corpo = p.br; h["content-encoding"] = "br"; } else if (p.gz && /\bgzip\b/.test(ae)) { corpo = p.gz; h["content-encoding"] = "gzip"; }
  h["content-length"] = corpo.length; res.writeHead(200, h); res.end(corpo);
}
// um cache por workspace (na nuvem, conta nenhuma lê a resposta pronta de outra); o código da UI tem o seu
const memos = new Map(), memoUi = new Map();
function memo() {
  const k = ws().raiz; let m = memos.get(k);
  if (!m) { if (memos.size >= 500) memos.delete(memos.keys().next().value); memos.set(k, (m = new Map())); }
  return m;
}
const assinatura = (arqs) => arqs.map((f) => { try { const s = statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return "-"; } }).join("|");
const arqNotas = () => join(ws().dados, "_notas.json");
const lerNotas = () => { try { return JSON.parse(readFileSync(arqNotas(), "utf8")); } catch { return {}; } };
const gravarNotas = (n) => { writeFileSync(arqNotas() + ".tmp", JSON.stringify(n, null, 2)); renameSync(arqNotas() + ".tmp", arqNotas()); };
const todosDados = () => readdirSync(ws().dados).filter((f) => f.endsWith(".json")).sort().map((f) => join(ws().dados, f));
function cacheado(chave, arqs, gerar, tipo = "application/json; charset=utf-8", mm = memo()) {
  const sig = `${arqs.join(",")}#${assinatura(arqs)}#${hoje()}`, m = mm.get(chave);
  if (m?.sig === sig) return m.p;
  const v = gerar(), p = pacote(Buffer.isBuffer(v) ? v : Buffer.from(typeof v === "string" ? v : JSON.stringify(v)), tipo);
  mm.set(chave, { sig, p }); return p;
}
// conta bytes; passou do limite, para de ler (a resposta 413 sai com connection: close e o pedido é destruído)
const corpo = (req) => new Promise((ok, erro) => {
  const partes = []; let n = 0;
  const grande = (c) => {
    n += c.length; if (n <= MAX_CORPO) return partes.push(c);
    req.off("data", grande); req.pause();
    erro(Object.assign(new Error(`Envio grande demais (máximo ${MAX_CORPO / 1e6} MB).`), { status: 413, cortar: true }));
  };
  req.on("data", grande);
  req.on("end", () => { if (n > MAX_CORPO) return; const s = Buffer.concat(partes).toString("utf8"); try { ok(s ? JSON.parse(s) : {}); } catch (e) { erro(e); } });
});

/** Corpo cru (o zip da importação), com teto próprio (o limite de JSON é pequeno demais pra um workspace) e prazo
 *  total: quem manda devagar ou para no meio perde a conexão, sem segurar nada do servidor. */
const PRAZO_UPLOAD = Number(process.env.ATLAS_PRAZO_UPLOAD_MS) || 30_000;
const corpoBruto = (req, max, prazo = PRAZO_UPLOAD) => new Promise((ok, erro) => {
  const partes = []; let n = 0;
  const falha = (e) => { clearTimeout(relogio); req.off("data", pega); erro(e); };
  const relogio = setTimeout(() => { falha(Object.assign(new Error(`O envio do zip passou de ${prazo / 1000} s. Tente de novo.`), { status: 408 })); req.destroy(); }, prazo);
  const pega = (c) => {
    n += c.length; if (n <= max) return partes.push(c);
    req.pause();
    falha(Object.assign(new Error(`Zip grande demais (máximo ${(max / 1e6).toFixed(0)} MB).`), { status: 413, cortar: true }));
  };
  req.on("data", pega); req.on("error", falha); req.on("close", () => { if (!req.complete) falha(Object.assign(new Error("O envio caiu no meio."), { status: 400 })); });
  req.on("end", () => { clearTimeout(relogio); if (n <= max) ok(Buffer.concat(partes)); });
});

/** Adiciona um nó de decisão e as arestas pros alvos que existem no mapa. */
function inserirDecisao(mapa, d, autor) {
  const no = {
    id: novoId(d.classe === "fonte" ? "f" : "d", mapa), tipo: "decisao",
    classe: d.classe === "fonte" ? "fonte" : "gosto",
    titulo: String(d.titulo || "").slice(0, 80), oque: d.oque || "", porque: d.porque || "",
    quem: d.quem || "", quando: d.quando || hoje(), fonte: d.fonte || d.origem || "", trecho: d.trecho || "",
    alcance: d.alcance === "projeto" ? "projeto" : "marca", forca: d.forca === "restricao" ? "restricao" : "preferencia",
    status: d.status === "aberta" ? "aberta" : "vigente", registradoPor: autor, registradoEm: hoje(),
    ...(eixoValido(d.eixo) && { eixo: d.eixo }),
  };
  mapa.nos.push(no);
  // sugestão aceita: a decisão nova aponta pras decisões e referências de onde ela saiu
  for (const b of d.base || []) if (mapa.nos.some((n) => n.id === b)) mapa.arestas.push({ de: no.id, para: b, tipo: "vem de" });
  for (const alvo of d.alvos || []) if (mapa.nos.some((n) => n.id === alvo)) mapa.arestas.push({ de: no.id, para: alvo, tipo: d.relacao || "afeta" });
  return no;
}

/** IA lê a conversa colada e propõe decisões; nada entra no mapa sem confirmação. */
async function extrair(mapa, texto, origem) {
  const catalogo = mapa.nos.filter((n) => n.tipo !== "pessoa" && n.status !== "substituida").map((n) => `${n.id} | ${n.tipo}${n.classe ? "/" + n.classe : ""}${n.status === "aberta" ? " EM ABERTO" : ""} | ${n.titulo}${n.oque ? ": " + n.oque : ""}`).join("\n");
  const prompt = `Você registra DECISÕES de um projeto de design da marca ${mapa.marca}.
Leia a conversa abaixo (WhatsApp, call ou e-mail) e extraia só decisões reais: algo que foi escolhido, aprovado, elogiado como "é a nossa cara", recusado, definido como regra ou deixado em aberto pra alguém decidir.
Elogio a uma escolha também é decisão (aprovação): registre o que agradou e por quê.
Não invente: se não houver porquê na conversa, deixe "porque" vazio. Ignore cumprimentos e logística sem decisão.
classe: "gosto" (estética, tom, cor, forma, o que agrada ou não) ou "fonte" (qual arquivo, número ou documento manda).
forca: "restricao" (proibido ou obrigatório) ou "preferencia".
status: "aberta" se ainda falta alguém decidir; senão "vigente".
alvos: ids do catálogo que a decisão afeta (0 a 3), do mais específico pro mais geral: prefira a peça ou o elemento de marca (paleta, imagem, voz…) à raiz. Use só ids que existem.
resolve: se a conversa responde uma decisão que está EM ABERTO no catálogo, o id dela; senão vazio.
trecho: a frase original curta que prova a decisão.

Catálogo do mapa (id | tipo | título):
${catalogo}

Conversa (origem: ${origem || "não informada"}):
"""
${texto.slice(0, 30000)}
"""`;
  const S = (enumv) => (enumv ? { type: "string", enum: enumv } : { type: "string" });
  const item = { type: "object", additionalProperties: false, properties: {
    titulo: S(), oque: S(), porque: S(), quem: S(), classe: S(["gosto", "fonte"]), forca: S(["restricao", "preferencia"]),
    status: S(["vigente", "aberta"]), alcance: S(["marca", "projeto"]), alvos: { type: "array", items: S() }, trecho: S(), resolve: S(),
  } };
  item.required = Object.keys(item.properties); // estrito: todo campo vem, vazio quando não houver
  const saida = await gerarJson(prompt, { type: "object", additionalProperties: false, properties: { decisoes: { type: "array", items: item } }, required: ["decisoes"] });
  saida.decisoes ||= [];
  const ids = new Set(mapa.nos.map((n) => n.id));
  const abertas = new Set(mapa.nos.filter((n) => n.status === "aberta").map((n) => n.id));
  return saida.decisoes.map((d, k) => ({ ...d, alvos: (d.alvos || []).filter((a) => ids.has(a)), resolve: abertas.has(d.resolve) ? d.resolve : "", origem, pid: `p${Date.now().toString(36)}${k}` }));
}

/**
 * Sugestões pra árvore de direção de arte. Entram como pendentes (nada vira decisão sem alguém aceitar) e cada
 * uma cita de 1 a 3 nós que já existem: sugestão sem base é descartada, porque é a base que a torna defensável.
 */
const SUG_MAX = 50;
function pendentesSugestao(mapa, lista, via) {
  const ids = new Set(mapa.nos.filter((n) => n.tipo === "decisao" || n.tipo === "referencia").map((n) => n.id));
  const elementos = mapa.nos.filter((n) => n.tipo === "elemento");
  return lista.map((x, k) => {
    const base = [...new Set(x.base || [])].filter((b) => ids.has(b)).slice(0, 3);
    if (!base.length || !String(x.titulo || "").trim()) return null;
    const eixo = eixoValido(x.eixo) ? x.eixo : "conceito";
    const alvos = elementos.filter((e) => (e.eixo || eixoDoTexto(e.titulo)) === eixo).map((e) => e.id).slice(0, 1);
    return { pid: `s${Date.now().toString(36)}${k}`, origem: "sugestão", via, titulo: String(x.titulo).slice(0, 80), oque: x.oque || "", porque: x.porque || "", eixo, base, alvos,
      classe: "gosto", forca: x.forca === "restricao" ? "restricao" : "preferencia", status: "vigente", quem: "", trecho: "" };
  }).filter(Boolean);
}
async function sugerir(mapa, eixo) {
  const arv = resumoArvore(mapa);
  const recusadas = (mapa.recusadas || []).map((r) => `- ${r.titulo}`).join("\n") || "(nenhuma)";
  const prompt = `Você é diretor de arte da marca ${mapa.marca}. Abaixo está a árvore de direção de arte dela: por eixo, o que vale, o que é regra (proibido ou obrigatório), o que está em aberto e as referências. Cada item começa com o id.

Proponha ${eixo ? `2 sugestões pro eixo "${eixo}"` : "3 sugestões, de preferência nos eixos sem direção ou com pouca"} que sigam o que já foi aprovado: o próximo passo lógico, nunca um palpite solto.
Regras:
- base: de 1 a 3 ids de decisões ou referências da árvore que justificam a sugestão. Sem base, não sugira.
- Nunca contradiga uma regra nem repita algo que já vale ou que foi recusado.
- Seja concreto e aplicável numa peça (cor, peso, técnica, enquadramento, material), em uma frase.
- porque: como a sugestão sai da base, em uma frase.
- Escreva no mesmo idioma dos títulos da árvore.
- eixo: um de ${EIXOS.map((e) => e.id).join(", ")}.

Árvore:
${JSON.stringify(arv, null, 1)}

Já recusadas (não repetir):
${recusadas}`;
  const S = (enumv) => (enumv ? { type: "string", enum: enumv } : { type: "string" });
  const item = { type: "object", additionalProperties: false, properties: { titulo: S(), oque: S(), porque: S(), eixo: S(EIXOS.map((e) => e.id)), base: { type: "array", items: S() } } };
  item.required = Object.keys(item.properties);
  const saida = await gerarJson(prompt, { type: "object", additionalProperties: false, properties: { sugestoes: { type: "array", items: item } }, required: ["sugestoes"] });
  return pendentesSugestao(mapa, saida.sugestoes || [], "ia");
}

/** Ficha do board (cadastro, comercial, contratos, links) do cliente ligado a este mapa. */
const equipeDe = (slug) => { try { return lerBoard().clientes.find((c) => c.mapa === slug || c.id === slug)?.equipe || []; } catch { return []; } }; // equipe do projeto = Responsáveis das tasks no board (sync-board); o Atlas só espelha, não edita
const fichaDe = (slug) => { try { return lerBoard().clientes.find((c) => c.mapa === slug || c.id === slug)?.ficha; } catch { return undefined; } };
// URLs https que são imagem de nó num mapa (a lista que /api/mini aceita), relidas quando o mapa muda
const imagensRemotas = (slug) => {
  const f = slug === "agencia" ? null : arqMapa(slug), sig = f ? assinatura([f]) : "", m = memo().get(`remotas:${slug}`);
  if (m?.sig === sig) return m.v;
  let v = new Set(); try { if (f) v = new Set(lerMapa(slug).nos.map((n) => n.img).filter((x) => /^https:/.test(x || ""))); } catch {}
  memo().set(`remotas:${slug}`, { sig, v }); return v;
};
const slugDe = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** O mapa como a tela vê (notas, conceitos, leitura das imagens aplicados): base das relações sugeridas. */
const mapaCompleto = (slug) => aplicarImagens(aplicarNotas(aplicarCerebro(lerMapa(slug), lerCerebro(pastaNotas(ws().raiz, slug))), lerNotas(), slug));
// a biblioteca de referências do workspace: o mapa (que não é a própria marca) com mais nós "referencia", se tiver 50+
const bibliotecaPadrao = (slug) => {
  const c = memo().get("biblioteca"), sig = assinatura(todosDados());
  let lista = c?.sig === sig ? c.v : null;
  if (!lista) { lista = marcas().map((s) => { try { return [s, lerMapa(s).nos.filter((n) => n.tipo === "referencia").length]; } catch { return [s, 0]; } }).filter(([, k]) => k >= 50).sort((a, b) => b[1] - a[1]); memo().set("biblioteca", { sig, v: lista }); }
  return lista.find(([s]) => s !== slug)?.[0] || null;
};
const marcas = () => readdirSync(ws().dados).filter((f) => f.endsWith(".json") && !f.startsWith("_")).map((f) => f.slice(0, -5));

/** Mapa da agência: todas as marcas + demandas do board + lições. Ids ganham o prefixo da marca ("orla:d-sem-cliche"). */
const RAIZ_AGENCIA = () => { const { org } = config(); return { id: "agencia", tipo: "marca", raiz: true, agencia: true, titulo: org.nome, texto: org.resumo, ...(org.logo && { logo: org.logo }) }; };
function agencia() {
  const nos = [RAIZ_AGENCIA()];
  const arestas = [];
  const cores = {};
  for (const s of marcas()) {
    const mp = lerMapa(s);
    const cor = mp.cor || mp.nos.find((n) => n.cores)?.cores;
    cores[s] = cor;
    // "mesmo": um nó que é a própria organização ("agencia") ou uma pessoa do time ("p:<id>") se funde ao nó dela em vez de repetir.
    const ref = (id) => { const n = mp.nos.find((x) => x.id === id); return n?.mesmo || `${s}:${id}`; };
    for (const n of mp.nos.filter((n) => !n.mesmo)) nos.push({ ...n, id: `${s}:${n.id}`, marca: s, marcaNome: mp.marca, origem: { slug: s, id: n.id }, raiz: false, raizMarca: !!n.raiz, coresMarca: cor, logo: n.raiz ? mp.logo : undefined, ficha: n.raiz ? fichaDe(s) : undefined, ...(n.raiz && equipeDe(s).length ? { equipe: equipeDe(s) } : {}) });
    for (const a of mp.arestas) arestas.push({ de: ref(a.de), para: ref(a.para), tipo: a.tipo });
    arestas.push({ de: `${s}:raiz`, para: "agencia", tipo: "marca da casa" });
  }
  const board = JSON.parse(readFileSync(join(ws().dados, "_board.json"), "utf8"));
  const raizDe = (c) => (board.clientes.find((x) => x.id === c)?.mapa ? `${board.clientes.find((x) => x.id === c).mapa}:raiz` : `${c}:raiz`);
  for (const c of board.clientes.filter((c) => !c.mapa)) {
    nos.push({ id: `${c.id}:raiz`, tipo: "marca", raizMarca: true, semMapa: true, marca: c.id, marcaNome: c.nome, titulo: c.nome, texto: "Cliente com demanda aberta, ainda sem mapa de decisões.", cor: c.cor, logo: c.logo, ficha: c.ficha, ...(c.equipe?.length ? { equipe: c.equipe } : {}) });
    arestas.push({ de: `${c.id}:raiz`, para: "agencia", tipo: "cliente" });
  }
  for (const j of board.jobs) { nos.push({ id: j.id, tipo: "projeto", job: true, marca: j.cliente, titulo: j.titulo, texto: `Job no board · ${j.status}`, status: j.status, quando: j.data }); arestas.push({ de: j.id, para: raizDe(j.cliente), tipo: "de" }); }
  for (const p of board.pessoas) { nos.push({ id: `p:${p.id}`, tipo: "pessoa", time: true, pessoaId: p.id, titulo: p.nome, texto: p.papel, papel: p.papel, foto: p.foto }); if (p.papel === "dono") arestas.push({ de: `p:${p.id}`, para: "agencia", tipo: "dirige" }); }
  for (const c of board.clientes) for (const p of c.equipe || []) arestas.push({ de: `p:${p}`, para: raizDe(c.id), tipo: "equipe" });
  for (const t of board.tarefas) {
    nos.push({ id: t.id, tipo: "tarefa", marca: t.cliente, respNome: board.pessoas.find((p) => p.id === t.resp)?.nome, respFoto: board.pessoas.find((p) => p.id === t.resp)?.foto, titulo: t.titulo, estado: t.estado, prazo: t.prazo, resp: t.resp, url: t.url, atrasada: t.prazo < new Date().toISOString().slice(0, 10) });
    arestas.push({ de: t.id, para: t.liga || (t.cliente ? raizDe(t.cliente) : "agencia"), tipo: t.liga ? "executa" : "de" });
    if (t.liga && t.cliente) arestas.push({ de: t.id, para: raizDe(t.cliente), tipo: "de" });
    arestas.push({ de: `p:${t.resp}`, para: t.id, tipo: "faz" });
  }
  const arqLic = join(ws().dados, "_licoes.json"); // workspace novo ainda não tem lições: sem o arquivo, a lista de marcas quebrava
  const lic = existsSync(arqLic) ? JSON.parse(readFileSync(arqLic, "utf8")) : { licoes: [] };
  for (const l of lic.licoes || []) {
    if (l.status === "descartada") continue;
    nos.push({ id: `l:${l.id}`, tipo: "licao", licaoId: l.id, titulo: l.titulo, texto: l.texto, status: l.status, marcas: [...new Set(l.liga.map((r) => r.split(":")[0]))] });
    for (const r of l.liga) arestas.push({ de: `l:${l.id}`, para: r, tipo: "vem de" });
    arestas.push({ de: `l:${l.id}`, para: "agencia", tipo: "aprendizado" });
  }
  const ids = new Set(nos.map((n) => n.id));
  return { slug: "agencia", marca: config().org.nome, agencia: true, sincronizado: board.sincronizado, nos, arestas: arestas.filter((a) => ids.has(a.de) && ids.has(a.para)), pendentes: [] };
}

const lerBoard = () => JSON.parse(readFileSync(join(ws().dados, "_board.json"), "utf8"));
const tarefasDe = (slug, id) => lerBoard().tarefas.filter((t) => t.liga === `${slug}:${id}`);

/** Demandas do board entram no mapa da marca como nós (board: true), ligadas à decisão que executam. Só na leitura: nunca são gravadas no JSON da marca. */
function comDemandas(slug, mp) {
  const board = JSON.parse(readFileSync(join(ws().dados, "_board.json"), "utf8"));
  const clientes = new Set(board.clientes.filter((c) => c.mapa === slug || c.id === slug).map((c) => c.id));
  // "mesmo" uma pessoa do time: o nó do mapa veste o nome e a foto dela
  for (const n of mp.nos) { const pes = n.mesmo?.startsWith("p:") && board.pessoas.find((p) => `p:${p.id}` === n.mesmo); if (pes) Object.assign(n, { titulo: pes.nome, foto: pes.foto, time: true, papel: pes.papel }); }
  const cli = board.clientes.find((c) => c.mapa === slug || c.id === slug), r0 = mp.nos.find((n) => n.raiz);
  if (r0) { r0.ficha = cli?.ficha; if (cli?.equipe?.length) r0.equipe = cli.equipe; }
  const raiz = mp.nos.find((n) => n.raiz)?.id, ids = new Set(mp.nos.map((n) => n.id)), hoje = new Date().toISOString().slice(0, 10);
  for (const t of board.tarefas.filter((t) => clientes.has(t.cliente))) {
    const pes = board.pessoas.find((p) => p.id === t.resp);
    const alvo = t.liga?.startsWith(slug + ":") ? t.liga.slice(slug.length + 1) : raiz;
    mp.nos.push({ id: t.id, board: true, tipo: "tarefa", marca: slug, titulo: t.titulo, estado: t.estado, prazo: t.prazo, resp: t.resp, respNome: pes?.nome, respFoto: pes?.foto, url: t.url, atrasada: t.prazo < hoje });
    mp.arestas.push({ de: t.id, para: ids.has(alvo) ? alvo : raiz, tipo: alvo !== raiz ? "executa" : "de", board: true });
    if (pes && !ids.has(`p:${pes.id}`)) { mp.nos.push({ id: `p:${pes.id}`, board: true, time: true, tipo: "pessoa", pessoaId: pes.id, titulo: pes.nome, texto: pes.papel, papel: pes.papel, foto: pes.foto }); ids.add(`p:${pes.id}`); }
    if (pes) mp.arestas.push({ de: `p:${pes.id}`, para: t.id, tipo: "faz", board: true });
  }
  for (const id of cli?.equipe || []) { // integrantes do projeto: aparecem mesmo sem tarefa atribuída
    const pes = board.pessoas.find((p) => p.id === id); if (!pes || !raiz) continue;
    if (!ids.has(`p:${pes.id}`)) { mp.nos.push({ id: `p:${pes.id}`, board: true, time: true, tipo: "pessoa", pessoaId: pes.id, titulo: pes.nome, texto: pes.papel, papel: pes.papel, foto: pes.foto }); ids.add(`p:${pes.id}`); }
    mp.arestas.push({ de: `p:${pes.id}`, para: raiz, tipo: "equipe", board: true });
  }
  return mp;
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/api/saude" && req.method === "GET") return json(res, 200, { ok: true, modo: NUVEM ? "nuvem" : "local" });
    if (trocarToken(req, res, url, { nuvem: NUVEM })) return; // link pessoal (?t=) vira cookie antes de tudo, até antes de entrar
    return await (NUVEM ? nuvem(req, res, url) : atenderNaGeracao(req, res, url));
  } catch (e) {
    if (!e.status) console.error(e);
    if (e.cortar && !res.headersSent) { res.writeHead(413, { "content-type": "application/json; charset=utf-8", connection: "close" }); return res.end(JSON.stringify({ erro: e.message }), () => req.destroy()); }
    const disco = !e.status && typeof e.code === "string" && /^E[A-Z]+$/.test(e.code); // erro do sistema de arquivos: sem caminho absoluto na resposta
    if (!res.headersSent) json(res, e.status || 500, { erro: disco ? `Erro de disco (${e.code}).` : String(e.message || e), ...(e.codigo && { codigo: e.codigo }), ...(e.planos && { planos: e.planos }) }); else res.end();
  }
}).on("error", (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.error(`Port ${PORTA} is already in use (maybe Atlas is already running). Another port: PORT=5209 npm run dev`);
  process.exit(1);
}).listen(PORTA, function () { console.log(`Visant Atlas at http://localhost:${this.address().port} · ${NUVEM ? `nuvem, workspaces em ${NUVEM_DIR}` : `workspace ${ws().raiz}`}`); });

// ---------- nuvem: sessão → workspace ----------
/** Pasta do workspace de uma conta: hash do sub (o sub nunca vira nome de pasta). */
const idWorkspace = (sub) => createHash("sha256").update(String(sub)).digest("hex").slice(0, 32);
// a mesma página, marcada: data-fora (sem sessão → tela de entrar) ou data-convite (convite esperando o aceite)
const marcada = (attr) => () => readFileSync(join(RAIZ, "ui", "index.html"), "utf8").replace("<html lang=\"pt-BR\">", `<html lang="pt-BR" ${attr}>`);
const FORA = marcada("data-fora"), PEDE_ACEITE = marcada("data-convite");
const ORIGEM = NUVEM ? new URL(process.env.ATLAS_URL_PUBLICA).origin : null;
const SEGURO = NUVEM && ORIGEM.startsWith("https:") ? "; Secure" : "";
const apaga = (nome) => `${nome}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${SEGURO}`;
/** Convite que espera o aceite (cookie atlas_convite = "<workspace>.<token>"), se ainda vale. */
function conviteEsperando(req) {
  const [w, t] = String(cookie(req, CONVITE) || "").split(".");
  if (!/^[a-f0-9]{32}$/.test(w || "") || !t || !existsSync(join(NUVEM_DIR, w, "atlas.config.json"))) return null;
  return noWorkspace(join(NUVEM_DIR, w), () => {
    const a = lerAcessos(), pessoa = pessoaDoToken(a, t);
    return pessoa && { w, t, pessoa, dono: a.tokens[pessoa].sub, org: config().org.nome, cargo: a.cargos[a.pessoas[pessoa]?.cargo]?.nome || "" };
  });
}
/** /api/convite (o que é), /api/convite/aceitar (prende o token a esta conta e abre o workspace), /api/convite/recusar. */
function rotaConvite(req, res, p, conta) {
  const c = conviteEsperando(req), outraConta = c?.dono && c.dono !== conta.sub;
  if (p === "/api/convite/recusar" && req.method === "POST") { res.writeHead(204, { "set-cookie": apaga(CONVITE) }); return res.end(); }
  if (!c || outraConta) {
    res.writeHead(c ? 409 : 404, { "content-type": "application/json; charset=utf-8", "set-cookie": apaga(CONVITE) });
    return res.end(JSON.stringify({ erro: c ? "Este convite já foi aceito por outra conta." : "Convite inválido ou revogado." }));
  }
  if (p === "/api/convite" && req.method === "GET") return json(res, 200, { org: c.org, cargo: c.cargo });
  if (p === "/api/convite/aceitar" && req.method === "POST") {
    noWorkspace(join(NUVEM_DIR, c.w), () => { const a = lerAcessos(); a.tokens[c.pessoa].sub = conta.sub; gravarAcessos(a); });
    vistosWs.delete(conta.sub); // a lista de workspaces já mostra o novo
    const ano = `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${SEGURO}`;
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "set-cookie": [`${COOKIE}=${encodeURIComponent(c.t)}; ${ano}`, `${WS}=${c.w}; ${ano}`, apaga(CONVITE), apaga(COMO)] });
    return res.end(JSON.stringify({ ok: true }));
  }
  return json(res, 404, { erro: "não achei" });
}
/** Workspaces que a conta abre: o dela e os de convites que ela aceitou. Varre NUVEM_DIR (lembra por 30 s por conta). */
const vistosWs = new Map();
function workspacesDa(sub) {
  const c = vistosWs.get(sub); if (c && c.ate > Date.now()) return c.v;
  const meu = idWorkspace(sub), v = [{ id: meu, nome: "Meu workspace", meu: true }];
  for (const e of readdirSync(NUVEM_DIR, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === meu || !/^[a-f0-9]{32}$/.test(e.name) || !existsSync(join(NUVEM_DIR, e.name, "atlas.config.json"))) continue;
    const x = noWorkspace(join(NUVEM_DIR, e.name), () => { const a = lerAcessos(), pessoa = pessoaDoSub(a, sub); return pessoa && { id: e.name, nome: config().org?.nome || "Workspace", cargo: a.cargos[a.pessoas[pessoa]?.cargo]?.nome || "" }; });
    if (x) v.push(x);
  }
  if (vistosWs.size > 5000) vistosWs.clear();
  vistosWs.set(sub, { ate: Date.now() + 30000, v });
  return v;
}
const importando = new Set(); // raiz do workspace que está trocando agora (uma troca por workspace)
// Local: avisa das atualizações da nuvem (ATLAS_URL + o login do MCP). A URL vem só do ambiente, nunca de um pedido.
const nuvemLocal = NUVEM ? null : criarNuvemLocal({ url: process.env.ATLAS_URL, sessao: criarSessaoMcp(), raiz: () => ws().raiz, cota: COTA, intervalo: Number(process.env.ATLAS_NUVEM_INTERVALO_MS) || 30000 });
const taxas = new Map(); // sub → { ate, n }: janela fixa de um minuto
function dentroDaTaxa(sub) {
  const agora = Date.now(), t = taxas.get(sub);
  if (!t || t.ate < agora) { if (taxas.size > 10000) taxas.clear(); taxas.set(sub, { ate: agora + 60000, n: 1 }); return true; }
  return ++t.n <= TAXA;
}
/** Bytes do workspace e do backup da última importação (o backup conta na cota). */
const ocupado = (raiz) => tamanho(raiz) + (existsSync(raiz + ".anterior") ? tamanho(raiz + ".anterior") : 0);
function tamanho(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) t += e.isDirectory() ? tamanho(join(dir, e.name)) : statSync(join(dir, e.name)).size;
  return t;
}

/**
 * Modo nuvem: tudo, menos a página, a UI, a saúde e /api/auth/*, exige a sessão do Entrar com Visant.
 * A conta abre o workspace dela (criado do exemplo na primeira vez) e é dona dele. Com um convite aceito
 * (cookie atlas_w + o link pessoal atlas_t valendo lá), abre o workspace de quem convidou, com o cargo do convite.
 */
async function nuvem(req, res, url) {
  const p = url.pathname;
  // Agente (MCP, script): Authorization: Bearer <token da Visant> no lugar do cookie. Nesse caso cookie nenhum conta
  // (sessão, convite, prévia), e por isso o pedido não precisa do Origin: sem cookie, não há CSRF.
  const bearer = entrar.temBearer(req);
  if (bearer) delete req.headers.cookie;
  // CSRF: toda escrita com cookie vem da própria página (Origin igual ao endereço público)
  else if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin !== ORIGEM) return json(res, 403, { erro: "Origem não permitida.", codigo: "origem" });
  if (!bearer && p.startsWith("/api/auth/") && (await entrar.rota(req, res, url, { local: false }))) return;
  const conta = bearer ? await entrar.contaBearer(req) : entrar.conta(req);
  if (!conta && bearer) return json(res, 401, { erro: "Token da Visant inválido ou vencido. Entre de novo (npm run mcp:entrar).", codigo: "tokenInvalido" });
  if (!conta) {
    if (p.startsWith("/ui/") && p !== "/ui/index.html") return estatico(req, res, p);
    if (p !== "/" && p !== "/ui/" && p !== "/ui/index.html") return json(res, 401, { erro: "Entre com a sua conta da Visant.", codigo: "semSessao" });
    return entregar(req, res, cacheado("fora", [join(RAIZ, "ui", "index.html")], FORA, TIPOS[".html"], memoUi));
  }
  if (p.startsWith("/api/") && !dentroDaTaxa(conta.sub)) return json(res, 429, { erro: "Muitos pedidos. Espere um minuto.", codigo: "taxa" });
  if (p === "/api/convite" || p.startsWith("/api/convite/")) return rotaConvite(req, res, p, conta);
  // voltar pro meu workspace: esquece o workspace de convite (e a prévia)
  if (p === "/api/workspace/meu" && req.method === "POST") { res.writeHead(204, { "set-cookie": [apaga(WS), apaga(COOKIE), apaga(COMO)] }); return res.end(); }
  // trocar de workspace (freelancer com projetos próprios + o da agência): o seu e os de convites que esta conta aceitou
  if (p === "/api/workspaces" && req.method === "GET") return json(res, 200, { atual: idWorkspace(conta.sub), workspaces: workspacesDa(conta.sub) });
  if (p === "/api/workspace/abrir" && req.method === "POST") {
    const { w } = await corpo(req).catch(() => ({}));
    if (w === idWorkspace(conta.sub)) { res.writeHead(204, { "set-cookie": [apaga(WS), apaga(COOKIE), apaga(COMO)] }); return res.end(); }
    if (!workspacesDa(conta.sub).some((x) => x.id === w)) return json(res, 404, { erro: "Workspace não encontrado." });
    // sem o link pessoal no cookie a conta é reconhecida pelo convite que ela aceitou (o mesmo caminho do Bearer)
    res.writeHead(204, { "set-cookie": [`${WS}=${w}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${SEGURO}`, apaga(COOKIE), apaga(COMO)] }); return res.end();
  }
  if ((p === "/" || p === "/ui/index.html") && cookie(req, CONVITE)) return entregar(req, res, cacheado("convite", [join(RAIZ, "ui", "index.html")], PEDE_ACEITE, TIPOS[".html"], memoUi));
  // workspace de convite: pelo cookie atlas_w (tela) ou pelo cabeçalho X-Atlas-Workspace (Bearer)
  const meu = idWorkspace(conta.sub), outro = bearer ? String(req.headers["x-atlas-workspace"] || "") : cookie(req, WS);
  let raiz = join(NUVEM_DIR, meu), dono = true;
  // o workspace de quem convidou só abre com o convite aceito por esta conta: o link pessoal preso a ela (cookie atlas_t)
  // ou, sem ele (Bearer, ou trocou de workspace pelo menu), o convite que esta conta aceitou (o sub gravado no aceite)
  const porSub = bearer || !cookie(req, COOKIE);
  if (outro && outro !== meu && /^[a-f0-9]{32}$/.test(outro) && existsSync(join(NUVEM_DIR, outro, "atlas.config.json"))
    && noWorkspace(join(NUVEM_DIR, outro), () => !!identificar(req, { dono: false, sub: conta.sub, porSub }).q)) { raiz = join(NUVEM_DIR, outro); dono = false; }
  if (dono && !existsSync(join(raiz, "atlas.config.json"))) semear(raiz);
  const tokenVisant = () => entrar.tokenPara(req); // a IA cobra de quem pede (Bearer: token trocado pro Labs)
  return noWorkspace(raiz, () => atenderNaGeracao(req, res, url, { dono, sub: conta.sub, porSub }), { tokenVisant });
}

const atenderNaGeracao = (...a) => pedido.run({ g: geracao() }, () => atender(...a));
/** Responde dentro do workspace atual (ws()). `dono`: só na nuvem, diz se a conta é dona deste workspace. */
async function atender(req, res, url, { dono, sub, porSub } = {}) {
  const p = url.pathname;
  {
    // ---------- quem pede (scripts/identidade.mjs) ----------
    const { q, local, previa } = identificar(req, { dono, sub, porSub: !!porSub });
    const escrita = req.method !== "GET" && req.method !== "HEAD";
    if (!q && escrita) return json(res, 401, { erro: "Use o seu link pessoal do Atlas." });
    // na própria máquina, um POST de outro site (Origin de fora) não vira ação do dono
    if (!NUVEM && local && escrita && req.headers.origin && !origemLocal(req)) return json(res, 403, { erro: "Origem não permitida." });
    if (!q) {
      if (p.startsWith("/api/") || p.startsWith("/midia/")) return json(res, 401, { erro: "Use o seu link pessoal do Atlas." });
      if (!p.startsWith("/ui/") || p === "/ui/index.html") { res.writeHead(401, { "content-type": "text/html; charset=utf-8" }); return res.end(SEM_ACESSO); }
    }
    if (!NUVEM && p.startsWith("/api/auth/") && (await entrar.rota(req, res, url, { local }))) return;
    const board = () => { try { return lerBoard(); } catch { return { tarefas: [] }; } };
    const proibido = (perm) => !!perm && !q.permite.has(perm) && json(res, 403, { erro: `Seu acesso não permite isto (${perm}).` });
    // dono na máquina: resposta inteira do cache; qualquer outro: a mesma resposta podada pro que pode ver
    const euPessoa = (b) => q.pessoa || (local ? (b.pessoas || []).find((x) => x.papel === "dono")?.id || null : null); // o dono (na máquina ou entrado na nuvem) é a pessoa "dono" do board
    // uso e gasto (PLAN-uso.md): quem pediu, pelo nome do board quando há pessoa
    const usoMeta = (tipo, mapa, extra) => { const b = board(), id = euPessoa(b); return { tipo, mapa, quem: (b.pessoas || []).find((x) => x.id === id)?.nome || (() => { const c = entrar.conta(req); return c?.nome || c?.usuario; })() || id || q.nome || q.cargo, cargo: q.cargo, ...extra }; };
    const entregue = (slug, mp) => { const v = aplicarNotas(mp, lerNotas(), slug); return local ? v : podarMapa(v, q); };
    const servirMapa = (pk) => (local ? entregar(req, res, pk) : json(res, 200, podarMapa(JSON.parse(pk.buf), q)));
    if (req.method !== "GET" && req.method !== "HEAD") {
      memo().clear(); // qualquer escrita: o próximo GET recompõe
      if (NUVEM && p !== "/api/workspace/importar" && ocupado(ws().raiz) > COTA) return json(res, 507, { erro: `O workspace (com o backup da última importação) passou do limite de ${COTA / 1e6} MB. Apague mídia ou baixe o zip.`, codigo: "cota" });
      const slugEscrita = p.match(/^\/api\/mapa\/([a-z0-9-]+)\//)?.[1];
      if (slugEscrita && !veMarca(q, slugEscrita, board())) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      const perm = p === "/api/board/sincronizar" ? "sincronizar" : p.startsWith("/api/board/tarefa/") ? "moverTarefa" : p.startsWith("/api/licao/") ? "aprovarLicao" : p === "/api/icones" ? "editarIcones" : /\/abrir\//.test(p) ? null : slugEscrita ? "capturar" : null;
      if (proibido(perm)) return;
      if (/\/abrir\//.test(p) && (!local || NUVEM)) return json(res, 403, { erro: "Abrir arquivo só funciona na própria máquina." });
    }
    // API
    let m;
    if (p === "/api/board" && req.method === "GET") { const b = lerBoard(); return json(res, 200, { sincronizado: b.sincronizado, temToken: temCredencial() }); }
    if (p === "/api/board/sincronizar" && req.method === "POST") {
      if (!temCredencial()) return json(res, 400, { erro: "Falta BOARD_MCP_TOKEN no .env do visant-map" });
      try { return json(res, 200, await sincronizar({ antesDeGravar: conferir })); }
      // board fora do ar ou recusando: o mapa em cache continua valendo; a UI traduz o código
      catch (e) { if (e.codigo === "workspaceTrocado") throw e; console.error("sync do board falhou:", e.message); return json(res, 502, { erro: e.message, codigo: "boardFora" }); }
    }
    // quem sou e o que posso: a UI esconde o que o cargo não faz (o servidor barra de qualquer jeito)
    // Quadro: arrastar uma tarefa de coluna muda o status no board (Linear). O board só aceita estes quatro.
    if ((m = p.match(/^\/api\/board\/tarefa\/([\w-]+)\/estado$/)) && req.method === "POST") {
      const { para } = await corpo(req);
      const ESTADO = { review: "Em aprovação", doing: "Em progresso", scheduled: "Agendado", done: "Concluído" };
      if (!ESTADO[para]) return json(res, 400, { erro: "estado inválido" });
      const b = lerBoard(); const t = b.tarefas.find((x) => x.id === m[1]);
      if (!t) return json(res, 404, { erro: "tarefa não existe no board" });
      const marca = b.clientes.find((c) => c.id === t.cliente)?.mapa || t.cliente;
      if (marca && !veMarca(q, marca, b)) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      try {
        // o set_status só aceita o UUID; tarefa de sync antigo só tem o identificador (ABC-123): resolve e guarda
        if (!t.uid) t.uid = (await chamar("tasks_get", { issue: t.id }))?.id;
        if (!t.uid) throw new Error(`o board não achou ${t.id}`);
        await chamar("tasks_set_status", { issue_ids: [t.uid], status: para });
      }
      catch (e) { return json(res, 502, { erro: e.message, codigo: "boardFora" }); }
      const antes = t.estado; t.estado = ESTADO[para];
      conferir(); const tmp = join(ws().dados, "_board.json.tmp"); writeFileSync(tmp, JSON.stringify(b, null, 2)); renameSync(tmp, join(ws().dados, "_board.json"));
      return json(res, 200, { id: t.id, estado: t.estado, antes });
    }
    // Quem pode ser responsável: os membros do board (o Linear aceita um por tarefa), com a pessoa do Atlas que corresponde a cada um.
    if (p === "/api/board/membros" && req.method === "GET") {
      if (proibido("moverTarefa")) return;
      try { const b = lerBoard(); return json(res, 200, { membros: membrosComPessoa((await chamar("tasks_options"))?.members || [], b.pessoas || []) }); }
      catch (e) { return json(res, 502, { erro: e.message, codigo: "boardFora" }); }
    }
    // Painel da tarefa: prazo, título e responsável mudam no board (tasks_update), como o estado acima. Nunca no Linear direto.
    if ((m = p.match(/^\/api\/board\/tarefa\/([\w-]+)\/editar$/)) && req.method === "POST") {
      const d = await corpo(req), mud = {};
      let novoResp, trocaResp;
      if ("resp" in d) { // resp = id do membro no board (uuid) ou null pra tirar. No board a tarefa tem vários Responsáveis: trocar = adicionar o novo + remover o atual
        const ms = membrosComPessoa((await chamar("tasks_options").catch(() => null))?.members || [], lerBoard().pessoas || []);
        if (d.resp !== null && !ms.some((x) => x.id === d.resp)) return json(res, 400, { erro: "esse membro não está no board" });
        trocaResp = (t) => {
          const atual = t.resp && ms.find((x) => x.pessoa === t.resp), add = d.resp ? [d.resp] : [], rem = atual && atual.id !== d.resp ? [atual.id] : [];
          if (add.length) mud.responsaveis_adicionar = add; if (rem.length) mud.responsaveis_remover = rem;
          novoResp = d.resp ? ms.find((x) => x.id === d.resp).pessoa : null;
        };
      }
      if ("prazo" in d) { if (d.prazo !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.prazo))) return json(res, 400, { erro: "prazo inválido (AAAA-MM-DD)" }); mud.dueDate = d.prazo; }
      if ("titulo" in d) { const tt = String(d.titulo || "").trim(); if (!tt || tt.length > 255) return json(res, 400, { erro: "título inválido" }); mud.title = tt; }
      const b = lerBoard(); const t = b.tarefas.find((x) => x.id === m[1]);
      if (!t) return json(res, 404, { erro: "tarefa não existe no board" });
      trocaResp?.(t);
      if (!Object.keys(mud).length) return json(res, 400, { erro: "nada pra mudar" });
      const marca = b.clientes.find((c) => c.id === t.cliente)?.mapa || t.cliente;
      if (marca && !veMarca(q, marca, b)) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      try {
        if (!t.uid) t.uid = (await chamar("tasks_get", { issue: t.id }))?.id;
        if (!t.uid) throw new Error(`o board não achou ${t.id}`);
        const r = await chamar("tasks_update", { issue_id: t.uid, ...mud });
        const falhas = r?.responsaveis?.falhas; if (falhas?.length) throw new Error(`o board recusou o responsável (${falhas.map((f) => f.motivo || f.erro || f.id || f).join(", ")})`);
      }
      catch (e) { return json(res, 502, { erro: e.message, codigo: "boardFora" }); }
      const antes = { prazo: t.prazo ?? null, titulo: t.titulo, resp: t.resp ?? null };
      if ("dueDate" in mud) t.prazo = mud.dueDate; if (mud.title) t.titulo = mud.title; if (novoResp !== undefined) t.resp = novoResp;
      conferir(); const tmp = join(ws().dados, "_board.json.tmp"); writeFileSync(tmp, JSON.stringify(b, null, 2)); renameSync(tmp, join(ws().dados, "_board.json"));
      return json(res, 200, { id: t.id, prazo: t.prazo, titulo: t.titulo, resp: t.resp, antes });
    }
    if (p === "/api/eu" && req.method === "GET") {
      const pessoas = board().pessoas || [], nomeDe = (id) => pessoas.find((x) => x.id === id)?.nome || id;
      const quemDe = (x) => ({ pessoa: x.pessoa, nome: x.pessoa ? nomeDe(x.pessoa) : null, cargo: x.cargo, cargoNome: x.nome, permite: [...x.permite] });
      return json(res, 200, { ...quemDe(q), eu: euPessoa(board()), pessoas: pessoas.map((x) => ({ id: x.id, nome: x.nome })), local: local && !NUVEM, convida: !!local, ...(NUVEM && { nuvem: true, workspace: basename(ws().raiz), meu: idWorkspace(sub) }), previa: previa ? { como: previa.como, de: quemDe(previa.de) } : null,
        opcoesPrevia: (previa?.de || q).permite.has("previa") ? opcoesPrevia(lerAcessos(), nomeDe) : [] });
    }
    // uso e gasto (PLAN-uso.md): admin (ou o dono na máquina) vê o workspace inteiro; os outros, só o próprio uso
    if (p === "/api/uso" && req.method === "GET") {
      const dias = Math.min(366, Math.max(1, parseInt(url.searchParams.get("dias")) || 30)), todos = local || q.cargo === "admin";
      const eu = usoMeta("", "").quem, evs = lerUso({ dias }).filter((x) => todos || x.quem === eu);
      return json(res, 200, { dias, todos, eu, ...resumoUso(evs), recentes: evs.slice(-40).reverse() });
    }
    // ícone de cada categoria (tipo → nome no Phosphor), em dados/_icones.json
    if (p === "/api/icones" && req.method === "GET") return json(res, 200, lerIcones());
    // ---------- notas: renomear, marcar, grifar, ocultar, comentar (scripts/notas.mjs) ----------
    if (p === "/api/mencoes" && req.method === "GET") return json(res, 200, { mencoes: mencoesDe(lerNotas(), euPessoa(board())) });
    if ((m = p.match(/^\/api\/nota\/([^/]+)(?:\/comentario(?:\/([\w-]+))?)?$/)) && ["PATCH", "POST", "DELETE"].includes(req.method)) {
      const chave = decodeURIComponent(m[1]), comentario = p.includes("/comentario");
      if (!chaveValida(chave)) return json(res, 400, { erro: "Item inválido." });
      const b = board(), marca = marcaDaChave(chave, b);
      if (marca && !veMarca(q, marca, b)) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      const notas = lerNotas(); let nota, extra = {};
      if (!comentario && req.method === "PATCH") { if (proibido("capturar")) return; nota = mudarNota(notas[chave], await corpo(req)); }
      else if (comentario && req.method === "POST" && !m[2]) {
        const d = await corpo(req), eu = euPessoa(b), pes = (b.pessoas || []).find((x) => x.id === eu), autor = { pessoa: eu, nome: pes?.nome || q.nome };
        const r = comentar(notas[chave], { texto: d.texto, autor, pessoas: b.pessoas || [] }); nota = r.nota; extra = { comentario: r.comentario };
      } else if (comentario && req.method === "DELETE" && m[2]) nota = descomentar(notas[chave], m[2], { pessoa: euPessoa(b), admin: local || q.permite.has("todasMarcas") && q.permite.has("capturar") });
      else return json(res, 405, { erro: "Método não aceito." });
      if (nota) notas[chave] = nota; else delete notas[chave];
      gravarNotas(notas); memo().clear();
      return json(res, 200, { chave, nota: nota || null, ...extra });
    }
    if (p === "/api/icones" && req.method === "PUT") {
      const { tipo, icone } = await corpo(req), ic = lerIcones();
      if (!/^([a-z]+|no:[A-Za-z0-9_.:@-]{1,120})$/.test(tipo || "")) return json(res, 400, { erro: "tipo inválido" }); // categoria ("projeto") ou um item só ("no:<id>")
      if (icone && !nomesIcones().has(icone)) return json(res, 400, { erro: "ícone não existe no catálogo" });
      if (icone) ic[tipo] = icone; else delete ic[tipo];
      conferir(); const arq = join(ws().dados, "_icones.json"); writeFileSync(arq + ".tmp", JSON.stringify(ic, null, 2)); renameSync(arq + ".tmp", arq);
      return json(res, 200, ic);
    }
    // miniatura do nó (scripts/miniatura.mjs). Local: a mesma regra de /midia/ (marca só pra quem vê). Remota: só uma URL
    // que é imagem de um nó de mapa que a pessoa vê — o servidor nunca vira proxy de qualquer endereço
    if (p === "/api/mini" && req.method === "GET") {
      const lado = +url.searchParams.get("w"), u = url.searchParams.get("u") || "";
      if (!LADOS.includes(lado)) return json(res, 400, { erro: "tamanho inválido" });
      let arq = null, remota = false;
      if (u.startsWith("/midia/")) {
        arq = dentro(ws().midia, u.slice("/midia/".length));
        if (!arq) return json(res, 404, { erro: "não achei" });
        const pasta = relative(ws().midia, arq).split(sep)[0];
        if (!pasta.startsWith("_") && !veMarca(q, pasta, board())) return json(res, 403, { erro: "sem acesso" });
        if (!existsSync(arq) || statSync(arq).isDirectory()) return json(res, 404, { erro: "não achei" });
      } else if (/^https:\/\//.test(u)) {
        const b = board(); if (!["agencia", ...marcas()].some((s) => (s === "agencia" || veMarca(q, s, b)) && imagensRemotas(s).has(u))) return json(res, 404, { erro: "não achei" });
        remota = true;
      } else return json(res, 400, { erro: "fonte inválida" });
      const chave = `mini:${u}:${lado}`, m = memo().get(chave);
      let pk = m?.sig === (arq ? assinatura([arq]) : "r") ? m.p : null;
      if (!pk) {
        try { pk = pacote(await miniatura(ws().raiz, arq || u, lado), "image/webp"); }
        catch (e) { return json(res, e.status || 502, { erro: "não deu pra gerar a miniatura" }); }
        memo().set(chave, { sig: arq ? assinatura([arq]) : "r", p: pk });
      }
      return entregar(req, res, pk, remota ? "public, max-age=604800, immutable" : "public, max-age=300, stale-while-revalidate=86400", remota, MIDIA_SEGURA);
    }
    if (p === "/api/mapas") { const b = board(); return json(res, 200, ["agencia", ...marcas().filter((s) => veMarca(q, s, b))]); }
    // índice do seletor: nome, logo e raiz de cada mapa, sem baixar os mapas inteiros
    if (p === "/api/indice" && req.method === "GET") {
      const pk = cacheado("indice", [...todosDados(), ws().configArq], () => ["agencia", ...marcas()].map((s) => {
        if (s === "agencia") return { slug: s, marca: config().org.nome, raiz: RAIZ_AGENCIA() };
        const mp = lerMapa(s); return { slug: s, marca: mp.marca, logo: mp.logo, raiz: mp.nos.find((n) => n.raiz) || {} };
      }));
      if (local) return entregar(req, res, pk);
      const b = board(); return json(res, 200, JSON.parse(pk.buf).filter((i) => i.slug === "agencia" || veMarca(q, i.slug, b)));
    }
    const notasDe = (s) => pastaNotas(ws().raiz, s); // segundo cérebro: as notas .md do projeto entram no mapa a cada leitura
    if (p === "/api/mapa/agencia" && req.method === "GET") return servirMapa(cacheado("agencia", [...todosDados(), ws().configArq, ...arquivosDoCerebro(notasDe("agencia"))], () => aplicarImagens(aplicarNotas(aplicarCerebro(agencia(), lerCerebro(notasDe("agencia"))), lerNotas(), "agencia"))));
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/imagens\/ler$/)) && req.method === "POST") { // paleta local + tags pela IA da Visant (crédito de quem pede)
      if (m[1] !== "agencia" && !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      // { img }: só essa imagem (ação rápida do painel; remota também), { forcar }: lê de novo mesmo já lida
      const pedido = await corpo(req).catch(() => ({})), so = typeof pedido.img === "string" ? pedido.img : null;
      const doMapa = m[1] === "agencia" ? mapasDoWorkspace() : [{ ...lerMapa(m[1]), marca: m[1] }];
      if (so && !doMapa.some((mp) => mp.nos.some((n) => n.img === so))) return json(res, 404, { erro: "imagem não é deste mapa" });
      const noSo = so && doMapa.flatMap((mp) => mp.nos).find((n) => n.img === so);
      const lista = so ? [{ img: so, titulo: noSo.titulo, tipo: noSo.tipo, marca: m[1] }] : imagensDosMapas(doMapa);
      conferir(); await lerPaletas(lista.filter((x) => x.img.startsWith("/midia/")));
      let leitor;
      if (NUVEM) { // nuvem: IA da Visant, crédito da conta de quem pede
        const tk = ws().tokenVisant || (() => entrar.tokenPara(req));
        const comToken = async () => { const x = await tk(); if (!x) throw Object.assign(new Error("sem sessão"), { codigo: "semSessao" }); return x; };
        try { await comToken(); } catch { return json(res, 401, { erro: "Entre com a sua conta da Visant para ler as imagens com IA.", codigo: "semSessao" }); }
        leitor = leitorVisant(comToken);
      } else leitor = leitorClaude(); // local: o Claude Code da máquina, na assinatura de quem usa (sem API)
      const r = await medir(usoMeta("imagens:ler", m[1], { provedor: NUVEM ? "visant" : "claude" }), () => lerTags(lista, leitor, { forcar: !!(so && pedido.forcar) }).catch((e) => ({ lidas: 0, faltam: lista.length, erro: e.codigo || e.message })));
      memo().clear();
      return json(res, r.erro && !r.lidas ? (r.erro === "semCreditos" ? 402 : r.erro === "semSessao" ? 401 : r.erro === "semClaude" ? 424 : 502) : 200, { ...r, total: lista.length, por: NUVEM ? "visant" : "claude" });
    }
    // ---------- trazer: uma porta pra mídia e link (PLAN-ingestao.md) ----------
    // arquivo (x-arquivo) ou { url }: cria o nó já classificado, lê a paleta e devolve as relações sugeridas.
    // O PDF segue o caminho do soltar (fonte + citações). A IA lê as tags depois, pela rota de imagens (a fila chama sozinha).
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/trazer$/)) && req.method === "POST") {
      if (m[1] === "agencia" || !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const liga = String(req.headers["x-liga"] || "").slice(0, 200) || undefined;
      try {
        let item; // { titulo, texto, fonte, url, img, buf, nome }
        if (String(req.headers["content-type"] || "").includes("application/json")) {
          const d = await corpo(req), l = await lerLink(d.url, { permitirLocal: process.env.ATLAS_LINK_LOCAL === "1" && !NUVEM });
          item = { titulo: l.titulo, texto: l.descricao, fonte: l.site, url: l.url, img: l.img, buf: l.img ? null : l.buf, nome: l.titulo };
          if (l.tipo === "imagem" && !l.img) item.nome = `${l.site}.jpg`;
        } else {
          const nome = decodeURIComponent(String(req.headers["x-arquivo"] || "")).slice(0, 200);
          if (!nome) return json(res, 400, { erro: "falta o nome do arquivo" });
          const buf = await corpoBruto(req, MB(process.env.ATLAS_MAX_SOLTAR_MB, 40), 120_000);
          if (/\.pdf$/i.test(nome)) { // PDF: o caminho de sempre (fonte + citações)
            conferir();
            const tk = ws().tokenVisant || (() => entrar.tokenPara(req));
            const comToken = async () => { const x = await tk(); if (!x) throw Object.assign(new Error("sem sessão"), { codigo: "semSessao" }); return x; };
            const perguntar = NUVEM ? (x) => visantJson(comToken, x) : (x) => claudeJson({ ...x, sistema: "Você faz fichas de leitura para um estúdio de branding.", prazo: 300000 });
            const r = await medir(usoMeta("trazer:pdf", m[1], { itens: 1 }), () => soltar({ slug: m[1], pastaNotas: notasDe(m[1]), nome, buf, liga, perguntar })); memo().clear();
            return json(res, 200, { pdf: true, nos: r.nos, erro: r.erro, relacoes: [] });
          }
          if (!IMAGENS.includes(extname(nome).toLowerCase())) return json(res, 415, { erro: "Esse arquivo não entra (imagem ou PDF).", codigo: "naoSuportado" });
          item = { titulo: tituloDeArquivo(nome), texto: "", fonte: "Trazida por arquivo", buf, nome };
        }
        conferir();
        const mapa = lerMapa(m[1]), raiz = mapa.nos.find((n) => n.raiz);
        if (item.buf) item.img = guardar(m[1], item.nome, item.buf);
        const ja = mapa.nos.find((n) => (item.url && n.url === item.url) || (item.img && n.img === item.img));
        let no = ja;
        if (!no) {
          const base = slugDe(item.titulo).slice(0, 40) || "item";
          no = { id: `trz-${base}-${Date.now().toString(36)}`, tipo: "referencia", titulo: item.titulo, ...(item.texto && { texto: item.texto }), fonte: item.fonte, ...(item.url && { url: item.url }), ...(item.img && { img: item.img }), trazido: new Date().toISOString().slice(0, 10) };
          const alvo = liga && mapa.nos.find((n) => n.id === liga);
          mapa.nos.push(no);
          if (alvo) mapa.arestas.push({ de: no.id, para: alvo.id, tipo: tipoLigacao(alvo) });
          else if (raiz) mapa.arestas.push({ de: no.id, para: raiz.id, tipo: "inspira" }); // provisória: sai quando a pessoa confirma onde mora
          gravarMapa(m[1], mapa);
        }
        if (no.img) await lerPaletas([{ img: no.img }]).catch(() => {});
        memo().clear();
        registrar({ ...usoMeta(item.url ? "trazer:link" : "trazer:arquivo", m[1]), itens: 1, ok: true, ...(ja && { duplicado: true }) });
        const completo = mapaCompleto(m[1]);
        return json(res, 200, { no: completo.nos.find((n) => n.id === no.id) || no, duplicado: !!ja, relacoes: relacoesSugeridas(completo.nos.find((n) => n.id === no.id) || no, completo) });
      } catch (e) { registrar({ ...usoMeta("trazer", m[1]), ok: false, erro: e.codigo || String(e.message).slice(0, 80) }); return json(res, e.codigo === "enderecoInterno" || e.codigo === "linkInvalido" ? 400 : e.codigo === "privado" ? 422 : e.codigo === "naoSuportado" ? 415 : e.codigo === "grande" ? 413 : e.status || 502, { erro: e.message, codigo: e.codigo }); }
    }
    // relações sugeridas de um nó (de novo, depois que a IA leu as tags)
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/relacoes\/([^/]+)$/)) && req.method === "GET") {
      if (m[1] === "agencia" || !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      const completo = mapaCompleto(m[1]), no = completo.nos.find((n) => n.id === decodeURIComponent(m[2]));
      if (!no) return json(res, 404, { erro: "nó não existe" });
      return json(res, 200, { no, relacoes: relacoesSugeridas(no, completo) });
    }
    // grava as ligações confirmadas na fila: { de, para: [ids] }; tira a ligação provisória com a raiz
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/ligar$/)) && req.method === "POST") {
      if (m[1] === "agencia" || !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const d = await corpo(req); conferir();
      const mapa = lerMapa(m[1]), de = mapa.nos.find((n) => n.id === d.de), raiz = mapa.nos.find((n) => n.raiz);
      if (!de) return json(res, 404, { erro: "nó não existe" });
      const feitas = [];
      for (const id of (Array.isArray(d.para) ? d.para : []).slice(0, 12)) {
        const alvo = mapa.nos.find((n) => n.id === id); if (!alvo || alvo.id === de.id) continue;
        if (!mapa.arestas.some((a) => (a.de === de.id && a.para === alvo.id) || (a.de === alvo.id && a.para === de.id))) mapa.arestas.push({ de: de.id, para: alvo.id, tipo: tipoLigacao(alvo) });
        feitas.push(alvo.id);
      }
      if ((feitas.length || d.conceito) && raiz) mapa.arestas = mapa.arestas.filter((a) => !(a.de === de.id && a.para === raiz.id));
      gravarMapa(m[1], mapa); memo().clear();
      return json(res, 200, { ligadas: feitas });
    }
    // reclassificar o que entrou: referência ↔ peça (o resto do tipo vem de onde o nó nasce)
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/no\/([^/]+)\/tipo$/)) && req.method === "PATCH") {
      if (m[1] === "agencia" || !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const d = await corpo(req); conferir();
      const mapa = lerMapa(m[1]), no = mapa.nos.find((n) => n.id === decodeURIComponent(m[2]));
      if (!no || !["referencia", "peca"].includes(no.tipo) || !["referencia", "peca"].includes(d.tipo)) return json(res, 400, { erro: "só referência ↔ peça" });
      no.tipo = d.tipo; gravarMapa(m[1], mapa); memo().clear();
      return json(res, 200, { no });
    }
    // tags de uma imagem editadas à mão (ação rápida do painel)
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/imagem$/)) && req.method === "PATCH") {
      if (!existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const d = await corpo(req);
      if (typeof d.img !== "string" || !lerMapa(m[1]).nos.some((n) => n.img === d.img)) return json(res, 404, { erro: "imagem não é deste mapa" });
      conferir(); const tags = editarTags(d.img, d.tags); memo().clear();
      return json(res, 200, { tags });
    }
    // referências da biblioteca que combinam com a marca (scripts/sugerir-refs.mjs): local, sem IA, cada uma com o motivo
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/sugestoes$/)) && req.method === "GET") {
      const b = board(), de = url.searchParams.get("de") || bibliotecaPadrao(m[1]);
      if (!de || !slugValido(de) || !existsSync(arqMapa(m[1])) || !existsSync(arqMapa(de))) return json(res, 200, { de: null, sugestoes: [] });
      if (!veMarca(q, m[1], b) || !veMarca(q, de, b)) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      const ims = lerImagens(), n = Math.min(60, Math.max(1, +url.searchParams.get("n") || 24));
      const r = sugerirRefs(aplicarImagens(lerMapa(m[1]), ims), aplicarImagens(lerMapa(de), ims), { n });
      return json(res, 200, { de, sugestoes: r.map((x) => ({ id: x.no.id, titulo: x.no.titulo, img: x.no.img, fonte: x.no.fonte, nota: x.nota, cor: x.cor, motivos: x.termos.map((t) => t.de) })) });
    }
    // traz uma referência da biblioteca pra marca: o mesmo link de imagem (nada é copiado), ligada à raiz como "inspira"
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/referencia$/)) && req.method === "POST") {
      if (!existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const d = await corpo(req), b = board();
      if (!slugValido(d.de || "") || !existsSync(arqMapa(d.de)) || !veMarca(q, d.de, b)) return json(res, 404, { erro: "biblioteca não existe" });
      const ref = lerMapa(d.de).nos.find((n) => n.id === d.id && n.tipo === "referencia");
      if (!ref) return json(res, 404, { erro: "referência não existe" });
      conferir(); const mapa = lerMapa(m[1]), raiz = mapa.nos.find((n) => n.raiz);
      let no = mapa.nos.find((n) => n.img === ref.img);
      if (!no) {
        const motivo = Array.isArray(d.motivos) && d.motivos.length ? `Sugerida pela biblioteca: ${d.motivos.slice(0, 3).map((x) => String(x).slice(0, 30)).join(", ")}.` : "";
        no = { id: mapa.nos.some((n) => n.id === ref.id) ? `${ref.id}-${Date.now().toString(36)}` : ref.id, tipo: "referencia", titulo: ref.titulo, texto: [motivo, ref.texto].filter(Boolean).join(" ").slice(0, 400), fonte: ref.fonte, img: ref.img, ...(ref.url && { url: ref.url }) };
        mapa.nos.push(no); if (raiz) mapa.arestas.push({ de: no.id, para: raiz.id, tipo: "inspira" });
        gravarMapa(m[1], mapa); memo().clear();
      }
      return json(res, 200, { no, mapa: entregue(m[1], mapa) });
    }
    // soltar arquivo no mapa (PDF ou imagem): vira nota; o PDF é lido pelo Claude da máquina (local) ou pela IA da Visant (nuvem)
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/soltar$/)) && req.method === "POST") {
      if (m[1] !== "agencia" && !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (proibido("capturar")) return;
      const nome = decodeURIComponent(String(req.headers["x-arquivo"] || "")).slice(0, 200), liga = String(req.headers["x-liga"] || "").slice(0, 200) || undefined;
      if (!nome) return json(res, 400, { erro: "falta o nome do arquivo" });
      try {
        const buf = await corpoBruto(req, MB(process.env.ATLAS_MAX_SOLTAR_MB, 40), 120_000);
        conferir();
        const tk = ws().tokenVisant || (() => entrar.tokenPara(req));
        const comToken = async () => { const x = await tk(); if (!x) throw Object.assign(new Error("sem sessão"), { codigo: "semSessao" }); return x; };
        const perguntar = NUVEM ? (x) => visantJson(comToken, x) : (x) => claudeJson({ ...x, sistema: "Você faz fichas de leitura para um estúdio de branding.", prazo: 300000 });
        const r = await medir(usoMeta(/\.pdf$/i.test(nome) ? "soltar:pdf" : "soltar:imagem", m[1], { itens: 1 }), () => soltar({ slug: m[1], pastaNotas: notasDe(m[1]), nome, buf, liga, perguntar }));
        if (r.img) { // imagem: paleta já (local, de graça); tags já só no local (assinatura de quem usa); na nuvem fica pro "Ler as imagens com IA"
          const lista = [{ img: r.img, titulo: nome, tipo: "nota" }];
          await lerPaletas(lista).catch(() => {});
          if (!NUVEM) r.tags = !(await medir(usoMeta("imagens:ler", m[1], { provedor: "claude" }), () => lerTags(lista, leitorClaude()).catch((e) => ({ erro: e.message })))).erro;
        }
        memo().clear();
        return json(res, 200, { ...r, por: NUVEM ? "visant" : "claude" });
      } catch (e) { return json(res, e.status || 500, { erro: e.message }); }
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/nota(?:\/([^/]+))?$/)) && ["POST", "PATCH", "DELETE"].includes(req.method)) {
      if (m[1] !== "agencia" && !existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      const arquivo = m[2] ? decodeURIComponent(m[2]) : undefined, pasta = notasDe(m[1]);
      if (req.method === "POST" && arquivo || req.method !== "POST" && !arquivo) return json(res, 400, { erro: "pedido inválido" });
      conferir();
      try {
        if (req.method === "DELETE") return json(res, 200, { ok: true, lixo: apagarNota(pasta, arquivo) }); // lixo: o nome na .lixeira, pro desfazer
        const d = await corpo(req);
        if (req.method === "POST" && d.restaurar) return json(res, 200, { no: idNota(restaurarNota(pasta, d.restaurar).arquivo) });
        const x = gravarNota(pasta, { ...d, arquivo });
        return json(res, 200, { no: idNota(x.arquivo) });
      } catch (e) { return json(res, e.status || 500, { erro: e.message }); }
    }
    if ((m = p.match(/^\/api\/licao\/([\w-]+)$/)) && req.method === "PATCH") {
      const arq = join(ws().dados, "_licoes.json"); const d = JSON.parse(readFileSync(arq, "utf8"));
      const l = d.licoes.find((x) => x.id === m[1]); if (!l) return json(res, 404, { erro: "lição não existe" });
      const { status } = await corpo(req); if (["aprovada", "descartada", "proposta"].includes(status)) l.status = status;
      conferir(); writeFileSync(arq, JSON.stringify(d, null, 2)); return json(res, 200, local ? agencia() : podarMapa(agencia(), q));
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)$/)) && req.method === "GET") {
      if (!existsSync(arqMapa(m[1]))) return json(res, 404, { erro: "mapa não existe" });
      if (!veMarca(q, m[1], board())) return json(res, 403, { erro: "Você não tem acesso a esta marca." });
      return servirMapa(cacheado(`mapa:${m[1]}`, [arqMapa(m[1]), join(ws().dados, "_board.json"), arqNotas(), arqImagens(), ...arquivosDoCerebro(notasDe(m[1]))], () => aplicarImagens(aplicarNotas(aplicarCerebro(comDemandas(m[1], lerMapa(m[1])), lerCerebro(notasDe(m[1]))), lerNotas(), m[1]))));
    }

    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/decisao$/)) && req.method === "POST") {
      const mapa = lerMapa(m[1]), d = await corpo(req); const no = inserirDecisao(mapa, d, d.via === "agente" ? "agente" : "manual"); /* via MCP fica marcado: dá pra revisar o que agente escreveu */ gravarMapa(m[1], mapa); return json(res, 200, { no, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/no\/([\w-]+)$/)) && req.method === "PATCH") {
      const mapa = lerMapa(m[1]); const no = mapa.nos.find((n) => n.id === m[2]);
      if (!no) return json(res, 404, { erro: "nó não existe" });
      const mud = await corpo(req);
      for (const k of ["status", "revisadaEm", "resposta", "decididaEm", "porque", "oque", "titulo", "classe"]) if (k in mud) no[k] = mud[k];
      gravarMapa(m[1], mapa);
      // "Decidido" com a caixa marcada: avisa nas tarefas do Linear que executam esta decisão. Falha aqui não desfaz a decisão.
      let comentadas = [], erroComentario = null;
      if (mud.comentar && mud.resposta && q.permite.has("comentarLinear")) {
        const tarefas = tarefasDe(m[1], no.id);
        try {
          for (const t of tarefas) { await chamar("tasks_comment", { issue_id: t.uid || t.id, texto: `Decisão registrada no Visant Atlas: **${no.titulo}**\n\n${mud.resposta}` }); comentadas.push(t.id); }
        } catch (e) { erroComentario = e.message; }
      }
      const mc = comDemandas(m[1], mapa); return json(res, 200, { no, mapa: entregue(m[1], mc), comentadas, erroComentario });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/substituir\/([\w-]+)$/)) && req.method === "POST") {
      const mapa = lerMapa(m[1]); const velha = mapa.nos.find((n) => n.id === m[2]);
      if (!velha) return json(res, 404, { erro: "nó não existe" });
      const d = await corpo(req);
      const alvos = mapa.arestas.filter((a) => a.de === velha.id).map((a) => a.para);
      const nova = inserirDecisao(mapa, { ...velha, ...d, alvos, quando: hoje(), status: "vigente" }, "manual");
      velha.status = "substituida"; velha.substituidaPor = nova.id;
      mapa.arestas.push({ de: nova.id, para: velha.id, tipo: "substitui" });
      gravarMapa(m[1], mapa); return json(res, 200, { no: nova, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/extrair$/)) && req.method === "POST") {
      const mapa = lerMapa(m[1]); const { texto, origem } = await corpo(req);
      if (!texto?.trim()) return json(res, 400, { erro: "cole algum texto" });
      const novas = await medir(usoMeta("extrair", m[1]), () => extrair(mapa, texto, origem));
      mapa.pendentes = [...(mapa.pendentes || []), ...novas]; gravarMapa(m[1], mapa); return json(res, 200, { novas, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/sugerir$/)) && req.method === "POST") {
      if (!iaPronta()) return json(res, 400, { erro: "Nenhuma IA configurada no Atlas", codigo: "semIA" });
      const mapa = lerMapa(m[1]), { eixo } = await corpo(req);
      const novas = await medir(usoMeta("sugerir", m[1]), () => sugerir(mapa, eixoValido(eixo) ? eixo : null));
      mapa.pendentes = [...(mapa.pendentes || []), ...novas]; gravarMapa(m[1], mapa); return json(res, 200, { novas, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/sugestao$/)) && req.method === "POST") { // o agente (MCP) sugere; a pessoa aceita na árvore
      const mapa = lerMapa(m[1]), { sugestoes } = await corpo(req);
      const novas = pendentesSugestao(mapa, Array.isArray(sugestoes) ? sugestoes : [], "agente");
      if (!novas.length) return json(res, 400, { erro: "Nenhuma sugestão válida: cada uma precisa de título e de base (ids de decisões ou referências que existem)." });
      mapa.pendentes = [...(mapa.pendentes || []), ...novas]; gravarMapa(m[1], mapa); return json(res, 200, { novas, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/pendente\/(\w+)$/)) && (req.method === "POST" || req.method === "DELETE")) {
      const mapa = lerMapa(m[1]); const i = (mapa.pendentes || []).findIndex((x) => x.pid === m[2]);
      if (i < 0) return json(res, 404, { erro: "pendente não existe" });
      const [pend] = mapa.pendentes.splice(i, 1);
      let no = null;
      // sugestão recusada fica lembrada: a próxima rodada não oferece a mesma coisa
      if (req.method !== "POST" && pend.origem === "sugestão") mapa.recusadas = [...(mapa.recusadas || []), { titulo: pend.titulo, eixo: pend.eixo, em: hoje() }].slice(-SUG_MAX);
      if (req.method === "POST") {
        const aberta = pend.resolve && mapa.nos.find((n) => n.id === pend.resolve && n.status === "aberta");
        if (aberta) { // a conversa respondeu uma pendência: fecha ela em vez de criar nó solto
          Object.assign(aberta, { status: "vigente", resposta: `${pend.oque}${pend.porque ? " — " + pend.porque : ""}`, decididaEm: hoje(), fonteResposta: pend.origem, trechoResposta: pend.trecho || "" });
          no = aberta;
        } else no = inserirDecisao(mapa, { ...pend, ...(await corpo(req)), fonte: pend.origem }, "ia+confirmado");
      }
      gravarMapa(m[1], mapa); return json(res, 200, { no, mapa: entregue(m[1], mapa) });
    }
    if ((m = p.match(/^\/api\/mapa\/([a-z0-9-]+)\/abrir\/([\w-]+)$/)) && req.method === "POST") {
      // Só na própria máquina: mostra o arquivo-fonte do nó no gerenciador de arquivos (só caminhos dentro da pasta do cliente).
      const mapa = lerMapa(m[1]); const no = mapa.nos.find((n) => n.id === m[2]);
      const alvo = no?.fonte && normalize(join(mapa.base, no.fonte));
      if (!alvo || !alvo.startsWith(normalize(mapa.base)) || !existsSync(alvo)) return json(res, 404, { erro: "sem arquivo" });
      const [cmd, args] = process.platform === "win32" ? ["explorer.exe", [`/select,${alvo.replaceAll("/", "\\")}`]] : process.platform === "darwin" ? ["open", ["-R", alvo]] : ["xdg-open", [dirname(alvo)]];
      spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
      return json(res, 200, { ok: true });
    }

    // convites: só o dono do workspace cria, lista e revoga links pessoais (mesma regra do npm run invite)
    if (p === "/api/convites" || p.startsWith("/api/convites/")) {
      if (!local) return json(res, 403, { erro: "Só o dono do workspace convida." });
      const a = lerAcessos(), time = board().pessoas || [], nomeDe = (id) => time.find((x) => x.id === id)?.nome || id;
      if (p === "/api/convites" && req.method === "GET") return json(res, 200, {
        cargos: Object.entries(a.cargos).map(([id, c]) => ({ id, nome: c.nome })),
        pessoas: Object.entries(a.pessoas).map(([id, v]) => ({ id, nome: nomeDe(id), cargo: v.cargo, convite: a.tokens?.[id]?.criado || null, aceito: !!a.tokens?.[id]?.sub })),
        time: time.filter((x) => !a.pessoas[x.id]).map((x) => ({ id: x.id, nome: x.nome })), // do board, ainda sem acesso
      });
      if (p === "/api/convites" && req.method === "POST") {
        const { pessoa, cargo } = await corpo(req), token = convidar(a, pessoa, { cargo: cargo || undefined });
        conferir(); gravarAcessos(a);
        const base = NUVEM ? process.env.ATLAS_URL_PUBLICA.replace(/\/$/, "") : process.env.ATLAS_URL || `http://${req.headers.host}`;
        return json(res, 200, { pessoa, link: `${base}/?${NUVEM ? `w=${basename(ws().raiz)}&` : ""}t=${token}` });
      }
      if ((m = p.match(/^\/api\/convites\/([a-z0-9-]+)$/)) && req.method === "DELETE") { revogar(a, m[1]); gravarAcessos(a); return json(res, 200, { pessoa: m[1] }); }
      return json(res, 404, { erro: "não achei" });
    }
    // local: o que mudou na nuvem desde a última sincronia (scripts/nuvem-local.mjs). Na nuvem estas rotas não existem.
    if (p.startsWith("/api/nuvem/")) {
      if (NUVEM) return json(res, 404, { erro: "não achei" });
      if (!local || previa) return json(res, 403, { erro: "Só o dono, na própria máquina." });
      if (p === "/api/nuvem/estado" && req.method === "GET") return json(res, 200, { ...(await nuvemLocal.estado({ host: req.headers.host })), geracao: geracao() });
      if (p === "/api/nuvem/vincular" && req.method === "POST") return json(res, 200, await nuvemLocal.vincular());
      if (p === "/api/nuvem/atualizar" && req.method === "POST") {
        const aplicar = await nuvemLocal.atualizar(); // baixa e confere (assíncrono); o que vem a seguir é síncrono
        const raiz = ws().raiz;
        if (importando.has(raiz)) return json(res, 429, { erro: "Já tem uma troca rodando neste workspace. Espere ela terminar.", codigo: "importando" });
        importando.add(raiz);
        try { const r = aplicar(); geracoes.set(raiz, geracao() + 1); memo().clear(); return json(res, 200, r); }
        finally { importando.delete(raiz); }
      }
      return json(res, 404, { erro: "não achei" });
    }
    // o workspace inteiro num zip: o dado é de quem é dono (na nuvem, pra rodar local quando quiser)
    if (p === "/api/workspace/zip" && req.method === "GET") {
      if (!local) return json(res, 403, { erro: "Só o dono do workspace baixa o zip." });
      const buf = Buffer.from(zipar(ws().raiz));
      res.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="atlas-workspace-${hoje()}.zip"`, "content-length": buf.length, "cache-control": "no-store" });
      return res.end(buf);
    }
    // versão do workspace: { arquivos: { caminho: sha256 } } do mesmo conjunto do zip. O Atlas local compara com o que viu da última vez.
    if (p === "/api/workspace/versao" && req.method === "GET") {
      if (!local) return json(res, 403, { erro: "Só o dono do workspace vê a versão." });
      const corpo = JSON.stringify({ arquivos: manifestoDoWorkspace(ws().raiz) }), etag = `"${sha256(corpo).slice(0, 32)}"`;
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, { etag, "cache-control": "no-store" }); return res.end(); }
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", etag, "cache-control": "no-store" });
      return res.end(corpo);
    }
    // trocar o workspace por um zip (o mesmo formato do /api/workspace/zip): confere tudo antes, troca de uma vez, guarda o anterior
    // Uma troca por vez em cada workspace. Na nuvem o espaço do zip + o workspace de agora (que vira o backup) cabem na cota.
    if (p === "/api/workspace/importar" && req.method === "POST") {
      if (!local) return json(res, 403, { erro: "Só o dono do workspace importa." });
      if (NUVEM && COTA - tamanho(ws().raiz) <= 0) return json(res, 507, { erro: `O workspace de agora já ocupa a cota de ${COTA / 1e6} MB, e ele vira o backup da importação. Apague mídia antes.`, codigo: "cota" });
      // o corpo chega antes e fora da trava, com prazo próprio: um envio parado não segura a importação de ninguém
      const corpo = await corpoBruto(req, COTA + 1e6);
      const raiz = ws().raiz;
      if (importando.has(raiz)) return json(res, 429, { erro: "Já tem uma importação rodando neste workspace. Espere ela terminar.", codigo: "importando" });
      importando.add(raiz);
      try {
        const arqs = lerZip(corpo, { cota: NUVEM ? COTA - tamanho(raiz) : COTA });
        trocarWorkspace(raiz, arqs);
        geracoes.set(raiz, geracao() + 1);
        memo().clear();
        return json(res, 200, { ok: true, arquivos: Object.keys(arqs).length, marcas: marcas().length });
      } finally { importando.delete(raiz); }
    }

    // Sem ?mapa, abre o mapa inicial do workspace (atlas.config.json → mapaInicial)
    if (p === "/" && !url.searchParams.has("mapa")) { res.writeHead(302, { location: `/?mapa=${slugValido(config().mapaInicial) ? config().mapaInicial : "agencia"}${url.search ? "&" + url.search.slice(1) : ""}` }); return res.end(); }
    // Estáticos
    const rel = p === "/" || p === "/ui/" || p === "/ui" ? "/ui/index.html" : p;
    if (rel.startsWith("/ui/")) return estatico(req, res, rel);
    if (!rel.startsWith("/midia/")) return json(res, 404, { erro: "não achei" });
    // /midia/ vem do workspace e nunca sai dele. Decodifica antes de olhar a pasta: "%2e%2e" não pula a regra da marca.
    // mídia de uma marca só pra quem vê a marca; logos e fotos do time são de todos que entram
    const f = dentro(ws().midia, rel.slice("/midia/".length));
    if (!f) return json(res, 404, { erro: "não achei" });
    const pasta = relative(ws().midia, f).split(sep)[0];
    if (!pasta.startsWith("_") && !veMarca(q, pasta, board())) return json(res, 403, { erro: "sem acesso" });
    if (!existsSync(f) || statSync(f).isDirectory()) return json(res, 404, { erro: "não achei" });
    // mídia serve do cache e revalida em segundo plano
    // sandbox: um SVG aberto direto nunca roda script no domínio do Atlas
    return entregar(req, res, cacheado(`arq:${f}`, [f], () => readFileSync(f), TIPOS[extname(f)] || "application/octet-stream"), "public, max-age=300, stale-while-revalidate=86400", false, MIDIA_SEGURA);
  }
}

/** Caminho `rel` (ainda codificado na URL) dentro de `base`, ou null se escapar dela. */
function dentro(base, rel) {
  let d; try { d = decodeURIComponent(rel); } catch { return null; }
  if (d.includes("\0")) return null;
  const f = normalize(join(base, d));
  return f.startsWith(base + sep) ? f : null;
}
/** /ui/ vem do código (igual pra todos). HTML revalida sempre (edição aparece no F5, custa um 304). */
function estatico(req, res, rel) {
  const base = join(RAIZ, "ui"), f = dentro(base, rel.slice("/ui/".length));
  if (!f || !existsSync(f) || statSync(f).isDirectory()) return json(res, 404, { erro: "não achei" });
  return entregar(req, res, cacheado(`arq:${f}`, [f], () => readFileSync(f), TIPOS[extname(f)] || "application/octet-stream", memoUi), "no-cache", true);
}

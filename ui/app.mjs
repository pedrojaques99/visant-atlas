// A página do Atlas (era o <script type="module"> do index.html; saiu pro CSP não precisar de script inline).
import { imgValida, linkValido, corValida } from "/ui/seguro.mjs";
// force-graph e d3-force vêm de ui/vendor (UMD, carregados antes pelo index.html; npm run vendor:libs): nada de CDN no script-src.
const { ForceGraph, d3: { forceCollide, forceRadial, forceX, forceY } } = window;
import { arvore } from "/ui/direcao.mjs";
import { iniciarCamadas, lerNoDaUrl } from "/ui/camadas.mjs";
import { desenharDesign } from "/ui/design.mjs"; // modo Design: moodboard vivo, paleta e conceitos de cada projeto // paleta Ctrl/⌘+K, menu de contexto e ajuda do ?
import { criarFiltros } from "/ui/filtros-ui.mjs";
import { criarColaborar } from "/ui/colaborar.mjs"; // renomear, marcar, grifar, compartilhar, ocultar, comentar, mencionar
import { COR_GRIFO } from "/ui/notas.mjs";
import { ligarNavegacao } from "/ui/navegar.mjs";
import { criarHistorico } from "/ui/historico.mjs"; // Ctrl+Z / Ctrl+Shift+Z: uma pilha pro mapa inteiro
import { painelNota, ICONE_SUB } from "/ui/cerebro.mjs"; // segundo cérebro: notas .md no painel
import { criarUso } from "/ui/uso.mjs"; // uso e gasto: IA e ingestão por membro, tipo, mapa e dia
import { criarFila, urlsDe } from "/ui/trazer.mjs"; // trazer mídia e link: fila com leitura e relações sugeridas
import { DIMS, PRAZOS, passa, passaDim, casaTexto, quantos, mesclar, agrupar as agruparDem, AGRUPAR, ORDENAR } from "/ui/filtros.mjs";

const $ = (id) => document.getElementById(id);
const esc = (s = "") => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// dado que vira src/href/style passa pela regra de ui/seguro.mjs (a mesma da importação); o resto vira "" (nada de javascript:)
const srcImg = (u) => (imgValida(u) ? esc(u.trim()) : "");
const hrefLink = (u) => (linkValido(u) ? esc(u.trim()) : "");
// HTML já montado por outro template desta página (que o teste ui-seguro também confere): marca explícita, não escapa.
const cru = (h) => h;
const corCss = (c) => (corValida(c) ? c.trim() : "transparent");
const qMapa = (s) => encodeURIComponent(String(s ?? ""));

// ---------- i18n: o JSON do idioma saiu no <head> junto com os dados; só o texto da interface passa por t() ----------
const LANG = document.documentElement.lang || "pt-BR";
const MSG = await window.__boot.i18n.catch(() => ({}));
// quem sou e o que posso (o servidor barra de qualquer jeito; aqui só some o que o cargo não faz)
const EU = await window.__boot.eu.catch(() => ({ permite: [], local: false, opcoesPrevia: [], previa: null }));
const pode = (x) => EU.permite.includes(x);
let ICONES_CAT = await window.__boot.icones.catch(() => ({})); // tipo → ícone do Phosphor escolhido pro estúdio
/** t("chave", { var }) com {var} e plural simples: se vars.n existir e houver chave_one/_other, usa ela. */
function t(key, vars) {
  if (vars && typeof vars.n === "number") { const k = `${key}_${vars.n === 1 ? "one" : "other"}`; if (k in MSG) key = k; }
  const s = MSG[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s;
}
/** Rótulo de um valor de enum vindo dos dados (status, tipo de ligação…); sem tradução, mostra o valor cru. */
const rot = (ns, v) => MSG[`${ns}.${v}`] ?? v;
document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
for (const [d, attr] of [["i18nTitle", "title"], ["i18nPlaceholder", "placeholder"], ["i18nAria", "aria-label"]])
  document.querySelectorAll(`[data-${d.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}]`).forEach((el) => el.setAttribute(attr, t(el.dataset[d])));
function trocarIdioma(l) { if (l === LANG) return; try { localStorage.setItem("atlas.lang", l); } catch {} const u = new URLSearchParams(location.search); u.set("lang", l); location.search = u; }
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COR = Object.fromEntries(["gosto", "fonte", "aberta", "atraso", "elemento", "ref", "text", "muted", "dim", "bg", "panel", "panel2", "panel3", "licao", "tinta", "rotulo", "grafo-bg"].map((k) => [k, css(`--${k}`)]));
const TEMA = document.documentElement.dataset.tema || "padrao";
const params = new URLSearchParams(location.search);
const slug = params.get("mapa") || "agencia";
const REVISAR_DIAS = 180;
const hoje = new Date().toISOString().slice(0, 10);
const dias = (d) => (Date.now() - new Date(d).getTime()) / 864e5;
const fmtData = (d) => (d ? new Date(d + (d.length === 10 ? "T12:00" : "")).toLocaleDateString(LANG) : "");
const diasDeAtraso = (d) => { if (!d) return null; const p = new Date(d.length === 10 ? d + "T00:00" : d); if (isNaN(p)) return null; p.setHours(0, 0, 0, 0); const h = new Date(); h.setHours(0, 0, 0, 0); return Math.max(1, Math.round((h - p) / 864e5)); };
/** Atraso: chip neutro + ponto cuja cor sobe com a gravidade (até 7 dias âmbar, até 30 laranja, depois vermelho). A data exata fica no title. */
const chipAtraso = (prazo, comData = false) => { const d = diasDeAtraso(prazo); const g = d == null || d <= 7 ? "g1" : d <= 30 ? "g2" : "g3"; const txt = d == null ? t("task.late") : t("task.lateDays", { n: d }); return `<span class="chip atrasada ${esc(g)}" title="${esc(fmtData(prazo))}">${esc(txt)}${comData && prazo ? ` · ${esc(fmtData(prazo))}` : ""}</span>`; };
let toastT = 0;
const hist = criarHistorico();
// acao = { rotulo, fazer }: o toast ganha um botão e fica mais tempo. Com `desfaz: true` (e `refazer` opcional) entra na pilha do Ctrl+Z:
// o botão do toast e o teclado desfazem a mesma coisa.
const toast = (txt, acao) => { // acao: { rotulo, fazer } pra um botão, ou um número (ms) pra ficar mais tempo (espera longa)
  const ms = typeof acao === "number" ? acao : null; if (ms) acao = null;
  const el = $("toast"); el.textContent = txt;
  if (acao) {
    const ent = acao.desfaz && hist.registrar({ rotulo: txt, desfazer: acao.fazer, refazer: acao.refazer });
    const b = document.createElement("button"); b.className = "tAcao"; b.textContent = acao.rotulo;
    b.onclick = () => { el.classList.remove("on"); ent ? hist.desfazerEste(ent).catch((e) => toast(e.message)) : acao.fazer(); }; el.append(b);
  }
  el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), ms || (acao ? 5000 : 1800));
};

// ---------- ícones Phosphor (regular no HTML, bold no canvas), recoloridos e guardados como imagem ----------
// O código fala os nomes antigos; PH traduz. Software e integração usam o logo de verdade (Simple Icons / logo da casa).
const PHOSPHOR = "https://unpkg.com/@phosphor-icons/core@2.1.1/assets/";
const PH = { banknote: "money", bookmark: "bookmark-simple", bot: "robot", brush: "paint-brush", "calendar-clock": "calendar-dots", "chevron-down": "caret-down",
  clapperboard: "film-slate", film: "film-strip", "external-link": "arrow-square-out", "file-check": "seal-check", "file-pen-line": "note-pencil", gem: "diamond", "grid-3x3": "grid-nine",
  "heart-handshake": "hand-heart", map: "map-trifold", "message-square-plus": "chat-text", "message-square-quote": "quotes", orbit: "graph", "pen-line": "pencil-line",
  "pen-tool": "pen-nib", "refresh-cw": "arrows-clockwise", search: "magnifying-glass", server: "hard-drives", sparkles: "sparkle", "square-kanban": "kanban",
  "text-cursor-input": "cursor-text", trees: "tree", type: "text-t", video: "video-camera", pointer: "cursor" };
const LOGO_SOFT = { figma: "https://cdn.simpleicons.org/figma", linear: "https://cdn.simpleicons.org/linear", drive: "https://cdn.simpleicons.org/googledrive", board: "/midia/_logos/visant.png" };
const svgTxt = {}, icones = {};
let redesenhar = () => {}, acordar = () => {};
function icone(nome, cor = COR.text, peso = "regular") {
  const k = nome + cor + peso;
  if (icones[k]) return icones[k];
  const im = new Image(); icones[k] = im;
  if (LOGO_SOFT[nome]) { im.onload = () => redesenhar(); im.src = LOGO_SOFT[nome]; return im; }
  let ph = nome.startsWith("ph:") ? nome.slice(3) : PH[nome] || nome; if (ph.endsWith("-fill")) { peso = "fill"; ph = ph.slice(0, -5); } /* "ph:flag-fill" = o peso cheio do mesmo ícone */ const url = `${PHOSPHOR}${peso}/${ph}${peso === "regular" ? "" : "-" + peso}.svg`;
  (svgTxt[url] ||= fetch(url).then((r) => (r.ok ? r.text() : null)).catch(() => null)).then((t) => {
    if (!t) return;
    im.onload = () => redesenhar();
    im.src = "data:image/svg+xml;utf8," + encodeURIComponent(t.replace(/currentColor/g, cor));
  });
  return im;
}
// No canvas o ícone vai rasterizado uma vez (64px): drawImage de SVG rasteriza o vetor a cada chamada, e com 1k nós
// esperando imagem isso era 1/3 do quadro no pan.
const iconesRaster = {};
function iconeRaster(nome, cor) {
  const k = nome + cor; if (iconesRaster[k]) return iconesRaster[k];
  const im = icone(nome, cor, "bold"); if (!pronta(im)) return null;
  const c = document.createElement("canvas"); c.width = c.height = 64; c.getContext("2d").drawImage(im, 0, 0, 64, 64);
  return (iconesRaster[k] = c);
}
function iconesEm(raiz, cor = COR.text) {
  raiz.querySelectorAll("img[data-icon]").forEach((el) => { const im = icone(el.dataset.icon, el.dataset.cor || cor); const set = () => (el.src = im.src); im.src ? set() : im.addEventListener("load", set); });
}
iconesEm(document);
// ---------- nuvem sem sessão: a tela de entrar no lugar do mapa (o módulo para aqui) ----------
// convite esperando o aceite: a pessoa vê de quem é o workspace e o cargo, e aceita com a conta dela
if (document.documentElement.hasAttribute("data-convite")) {
  const r = await fetch("/api/convite"), c = await r.json().catch(() => ({}));
  const sai = async (u) => { await fetch(u, { method: "POST" }).catch(() => {}); location.href = "/"; };
  document.body.insertAdjacentHTML("afterbegin", `<main id="entrar"><div class="caixa"><small>Visant Atlas</small>${r.ok
    ? `<h1>${t("accept.title", { x: esc(c.org) })}</h1><p>${t("accept.text", { x: esc(c.cargo) })}</p><div class="acoes"><button class="btn" id="cvAceitar">${t("accept.yes")}</button><button class="btn sec" id="cvRecusar">${t("accept.no")}</button></div>`
    : `<h1>${esc(c.erro || t("accept.invalid"))}</h1><div class="acoes"><a class="btn sec" href="/">${t("accept.home")}</a></div>`}</div></main>`);
  if (r.ok) { $("cvAceitar").onclick = () => sai("/api/convite/aceitar"); $("cvRecusar").onclick = () => sai("/api/convite/recusar"); }
  await new Promise(() => {});
}
if (window.__boot.fora) {
  const aviso = params.get("visant");
  document.body.insertAdjacentHTML("afterbegin", `<main id="entrar"><div class="caixa"><small>Visant Atlas</small><h1>${t("cloud.title")}</h1><p>${t("cloud.text")}</p>
    <a class="btn" href="/api/auth/visant/entrar"><img data-icon="ph:sign-in" data-cor="#0c0c0c" alt="" />${t("account.signIn")}</a></div></main>`);
  iconesEm($("entrar"));
  if (aviso) toast(t(aviso === "recusado" ? "account.denied" : "account.error"));
  await new Promise(() => {});
}
// <img class="fade"> aparece em crossfade quando chega (ou falha: aí mostra o que o navegador mostrar)
for (const ev of ["load", "error"]) document.addEventListener(ev, (e) => e.target.classList?.contains("fade") && e.target.classList.add("ok"), true);

/** Ícone pelo assunto: o desenho diz do que a decisão trata. */
function iconeDe(n) {
  const meu = ICONES_CAT[`no:${n.id}`]; if (meu) return `ph:${meu}`; // o ícone escolhido pra este item vence a categoria
  if (n.tipo === "nota") return ICONE_SUB[n.sub] || ICONE_SUB.ideia;
  if (n.icone) return n.icone;
  const cat = ICONES_CAT[tipoDe(n)?.id]; if (cat) return `ph:${cat}`;
  const t = `${n.titulo} ${n.oque || ""}`.toLowerCase();
  if (n.tipo === "projeto") return n.job ? "briefcase" : "folder-open";
  if (n.tipo === "tarefa") return "ticket";
  if (n.tipo === "licao") return "lightbulb";
  if (n.tipo === "referencia") return /filme|cinema|diretor/.test(t) ? "clapperboard" : /pint|artista|arte/.test(t) ? "brush" : "bookmark";
  if (n.tipo === "decisao" && n.classe === "fonte") {
    if (/preço|preco|r\$|valor|custo/.test(t)) return "banknote";
    if (/prazo|data|antes da|até/.test(t)) return "calendar-clock";
    if (/lona|m²|medida|metragem|depósito|deposito|mobili|refletor/.test(t)) return "ruler";
    if (/inpi|domínio|dominio|registro|signa|pepi|marca viva/.test(t)) return "stamp";
    if (/deploy|repo|mcp|migration|bucket|auth|api|token|vercel|coolify/.test(t)) return "server";
    if (/fórmula|formula|planilha|tabela/.test(t)) return "table";
    return "file-check";
  }
  if (/cor|paleta|rosa|laranja|verde|marrom|ciano|chumbo|dourado|bege|neon|madeira escura/.test(t)) return "palette";
  if (/tipogr|fonte |sans|manrope|letra|funnel/.test(t)) return "type";
  if (/logo|símbolo|simbolo/.test(t)) return "pen-tool";
  if (/nome|naming|rodada|grifad|sufix|grafia|raiz "|finalist|candara|inglês|ingles|portugu/.test(t)) return "text-cursor-input";
  if (/foto|imagem|estande vazio|palco|pintura/.test(t)) return "image";
  if (/voz|discurso|linguagem|tom|frio|corporativ|manifesto/.test(t)) return "message-square-quote";
  if (/portf|segmento|perfil|agro|arquitet|públic|public|casais/.test(t)) return "users";
  if (/vídeo|video|motion/.test(t)) return "video";
  if (/site|web|home|hero|webgl|carrossel/.test(t)) return "globe";
  if (/estampa|tapeçaria|tapecaria|pattern|marchetaria|textura/.test(t)) return "grid-3x3";
  if (/madeira|mdf|lâmina|lamina|matéria|materia|material/.test(t)) return "trees";
  if (/agente|ia |ia$|cérebro|cerebro/.test(t)) return "bot";
  if (/livro|e-book|ebook|curso|mentoria/.test(t)) return "book-open";
  if (/luxo|ostenta|alta-costura/.test(t)) return "gem";
  if (/cuidado|acolh|essência|essencia/.test(t)) return "heart-handshake";
  return n.tipo === "decisao" ? "check" : "sparkles";
}

// ---------- tipos e estados: a legenda e o mapa usam o MESMO desenho ----------
const TIPOS = [
  { id: "marca", teste: (n) => n.tipo === "marca" },
  { id: "projeto", teste: (n) => n.tipo === "projeto" },
  { id: "elemento", teste: (n) => n.tipo === "elemento" },
  { id: "gosto", teste: (n) => n.tipo === "decisao" && n.classe !== "fonte" },
  { id: "fonte", teste: (n) => n.tipo === "decisao" && n.classe === "fonte" },
  { id: "peca", teste: (n) => n.tipo === "peca" },
  { id: "referencia", teste: (n) => n.tipo === "referencia" },
  { id: "nota", teste: (n) => n.tipo === "nota" },
  { id: "tarefa", teste: (n) => n.tipo === "tarefa" },
  { id: "pessoa", teste: (n) => n.tipo === "pessoa" },
  { id: "licao", teste: (n) => n.tipo === "licao" },
].map((tp) => ({ ...tp, nome: t(`type.${tp.id}.name`), sub: t(`type.${tp.id}.sub`), curto: t(`type.${tp.id}.short`) }));
const precisaRevisar = (n) => n.tipo === "decisao" && n.status === "vigente" && dias(n.revisadaEm || n.quando) > REVISAR_DIAS;
const ESTADOS = [
  { id: "restricao", teste: (n) => n.tipo === "decisao" && n.forca === "restricao" && n.status === "vigente", exemplo: { tipo: "decisao", classe: "gosto", forca: "restricao", status: "vigente", titulo: "x" } },
  { id: "preferencia", teste: (n) => n.tipo === "decisao" && n.forca !== "restricao" && n.status === "vigente", exemplo: { tipo: "decisao", classe: "gosto", forca: "preferencia", status: "vigente", titulo: "x" } },
  { id: "aberta", teste: (n) => n.status === "aberta", exemplo: { tipo: "decisao", classe: "gosto", status: "aberta", titulo: "x" } },
  { id: "revisar", teste: precisaRevisar, exemplo: { tipo: "decisao", classe: "gosto", forca: "preferencia", status: "vigente", quando: "2000-01-01", titulo: "x" } },
  { id: "substituida", teste: (n) => n.status === "substituida", exemplo: { tipo: "decisao", classe: "gosto", status: "substituida", titulo: "x" } },
  { id: "atrasada", teste: (n) => n.tipo === "tarefa" && n.atrasada, exemplo: { tipo: "tarefa", id: "VSN", titulo: "x", estado: "Em progresso", atrasada: true } },
  { id: "proposta", teste: (n) => n.tipo === "licao" && n.status === "proposta", exemplo: { tipo: "licao", status: "proposta", titulo: "x" } },
].map((e) => ({ ...e, nome: t(`state.${e.id}.name`), sub: t(`state.${e.id}.sub`, { dias: REVISAR_DIAS }) }));

// ---------- estado ----------
let mapa, selecionado = null, hover = null, visao = ["tempo", "direcao"].includes(params.get("visao")) ? "constelacao" : params.get("visao") || "constelacao", lente = params.get("lente") || "";
let AG = null, abaLat = ["tempo", "direcao", "legenda"].includes(params.get("lado")) ? params.get("lado") : ["tempo", "direcao"].includes(params.get("visao")) ? params.get("visao") : "marcas"; // marca, estado, tipo, resp, prazo, texto, agrupar e ordenar moram num lugar só: F (ui/filtros-ui.mjs)
const imgs = {}, logos = {}, fotos = {};
let revelado = 0; // instante em que o grafo apareceu (antes disso, imagem que chega não precisa de crossfade)
// Na agência o mapa nasce operacional: marcas, projetos, tarefas, gente e lições. O resto (gosto, fontes, peças…) liga no filtro rápido.
const PADRAO_AGENCIA = new Set(["marca", "projeto", "tarefa", "pessoa", "licao"]);
const tipoPadrao = new Set(TIPOS.filter((tp) => slug !== "agencia" || PADRAO_AGENCIA.has(tp.id)).map((tp) => tp.id));
const tipoDe = (n) => TIPOS.find((t) => t.teste(n));
const pessoaCor = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 46%)`; };
const iniciais = (s) => s.replace(/[®™]/g, "").split(/[\s·—/-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const pronta = (im) => im?.complete && im.naturalWidth;
// Imagem no mapa com nível de detalhe, como no Figma (com 1k+ imagens o drawImage era ~40% do quadro):
// - menos de 10px na tela: um bloco na cor dominante (nem toca na imagem);
// - até 96px: miniatura numa folha compartilhada (sprite atlas 2048²): mil miniaturas viram poucas texturas na GPU;
// - maior: miniatura própria no degrau certo (192/384), cantos já arredondados; muito de perto, a original.
const DEGRAUS = [48, 96, 192, 384], FOLHA = 2048, folhas = {}; // folhas[lado] = { atual: {c, x, y} }
function arredondada(im, lado, w, h) { // canvas com a imagem em até `lado` px e os cantos já cortados (im: a base de 384px)
  const iw = im.width || im.naturalWidth, ih = im.height || im.naturalHeight;
  const r = Math.min(1, lado / Math.max(iw, ih)), cw = Math.max(1, Math.round(iw * r)), ch = Math.max(1, Math.round(ih * r));
  return { cw, ch, pinta: (x, ox, oy) => { x.save(); x.beginPath(); x.roundRect(ox, oy, cw, ch, (2 / Math.max(w, h)) * Math.max(cw, ch)); x.clip(); x.imageSmoothingQuality = "high"; x.drawImage(im, ox, oy, cw, ch); x.restore(); } };
}
// Base de 384px por imagem, reduzida uma vez e só no tempo ocioso entre quadros (requestIdleCallback, uma por vez):
// reduzir a original de 2000px+ custa dezenas de ms, e o host das referências não libera CORS, então não dá pra
// decodificar fora da thread principal. Durante o zoom vale o degrau que já existe, ou a cor.
const filaBase = new Set(); let baseAgendada = false;
const ocioso = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 10 }), 50));
function base(im) {
  if (im.__base) return im.__base;
  if (Math.max(im.naturalWidth, im.naturalHeight) <= 384) return (im.__base = im); // miniatura do servidor já chega no tamanho
  filaBase.add(im);
  if (!baseAgendada) { baseAgendada = true; ocioso(fazerBases, { timeout: 1000 }); }
  return null;
}
function fazerBases(prazo) {
  baseAgendada = false;
  for (const im of filaBase) {
    if (prazo.timeRemaining() < 6 && !prazo.didTimeout) break;
    filaBase.delete(im); if (im.__base) continue;
    const r = Math.min(1, 384 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * r)); c.height = Math.max(1, Math.round(im.naturalHeight * r));
    const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, c.width, c.height); im.__base = c;
    if (prazo.didTimeout) break;
  }
  acordar(200);
  if (filaBase.size && !baseAgendada) { baseAgendada = true; ocioso(fazerBases, { timeout: 1000 }); }
}

// As miniaturas novas entram numa fila e são criadas ANTES do desenho do quadro (criarMiniaturas, no começo do quadro):
// mexer numa folha entre dois drawImage dela obriga o navegador a recopiar a folha inteira (2048²) a cada vez. Enquanto a
// miniatura não existe, vale o degrau que já tem ou a cor.
const filaMini = new Map(); // "lado|src" → [im, lado, w, h]
function miniatura(im, w, h) { // devolve [fonte, sx, sy, sw, sh] ou null
  const px = Math.max(w, h) * (janela.k || 1) * (devicePixelRatio || 1), lado = DEGRAUS.find((d) => d >= px);
  if (!lado) return [im, 0, 0, im.naturalWidth, im.naturalHeight];
  const th = (im.__th ||= {});
  if (!th[lado]) { filaMini.set(lado + "|" + im.src, [im, lado, w, h]); acordar(200); return DEGRAUS.map((d) => th[d]).find(Boolean) || null; }
  return th[lado];
}
function criarMiniaturas() {
  if (!filaMini.size) return;
  const t0 = performance.now();
  for (const [k, [im, lado, w, h]] of filaMini) {
    const th = (im.__th ||= {}); if (th[lado]) { filaMini.delete(k); continue; }
    const b = base(im); if (!b) continue; // a base ainda está sendo feita: fica na fila
    filaMini.delete(k);
    const a = arredondada(b, lado, w, h);
    if (lado <= 96) { // na folha compartilhada
      const f = (folhas[lado] ||= {}); let cur = f.atual;
      if (!cur || cur.y + lado > FOLHA) { const c = document.createElement("canvas"); c.width = c.height = FOLHA; cur = f.atual = { c, x: 0, y: 0 }; }
      a.pinta(cur.c.getContext("2d"), cur.x, cur.y); th[lado] = [cur.c, cur.x, cur.y, a.cw, a.ch];
      cur.x += lado; if (cur.x + lado > FOLHA) { cur.x = 0; cur.y += lado; }
    } else { const c = document.createElement("canvas"); c.width = a.cw; c.height = a.ch; a.pinta(c.getContext("2d"), 0, 0); th[lado] = [c, 0, 0, a.cw, a.ch]; }
    if (performance.now() - t0 > 6) break; // ~6ms por quadro; o resto no próximo
  }
  if (filaMini.size) acordar(200);
}
// imagem raster de nó vem do servidor já no tamanho do canvas (scripts/miniatura.mjs: webp ≤384 px, mesma origem).
// SVG e data: seguem como estão; se a miniatura falhar (servidor sem sharp, origem fora), cai pra original uma vez
const RASTER = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i;
const noTamanho = (src) => (/^https:/.test(src) && !/\.svg(\?|$)/i.test(src)) || (src.startsWith("/midia/") && RASTER.test(src)) ? `/api/mini?w=384&u=${encodeURIComponent(src)}` : src;
function carregar(cache, chave, src) {
  if (!src || cache[chave] || !imgValida(src)) return cache[chave];
  const im = new Image(); im.decoding = "async"; cache[chave] = im;
  const mini = cache === imgs ? noTamanho(src) : src;
  if (mini !== src) im.onerror = () => { im.onerror = null; im.src = src; };
  im.src = mini;
  // chegou: só redesenha (com crossfade no canvas). Reaquecer a física a cada imagem sacudia o grafo dezenas de vezes no boot.
  im.onload = () => { if (cache === logos) im.__escuro = escuro(im); im.__t = performance.now(); redesenhar(); };
  return im;
}
/** Logo preto some no disco escuro: mede a luminância média dos pixels visíveis. */
function escuro(im) {
  const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"); x.drawImage(im, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data; let s = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
  return n ? s / n / 255 < 0.35 : false;
}
const logoDe = (n) => n.logo || (n.raiz && mapa?.logo);

// Lente (agência): o freelancer vê só os clientes em que tem tarefa e as lições já aprovadas.
function escopo() {
  if (!mapa.agencia || !lente) return null;
  const tarefas = mapa.nos.filter((n) => n.tipo === "tarefa" && n.resp === lente);
  return { marcas: new Set(tarefas.map((t) => t.marca).filter(Boolean)), tarefas: new Set(tarefas.map((t) => t.id)) };
}
let ESC = null;
function emEscopo(n) {
  if (!ESC) return true;
  if (n.id === "agencia" || n.id === `p:${lente}`) return true;
  if (n.tipo === "licao") return n.status === "aprovada";
  if (n.tipo === "tarefa") return ESC.tarefas.has(n.id);
  if (n.tipo === "pessoa") return false;
  return !!n.marca && ESC.marcas.has(n.marca);
}
// ---------- filtros: UM modelo (ui/filtros.mjs) que o mapa, a legenda, o dock rápido e as Demandas leem e escrevem ----------
const SELO = "selo:"; // valor de "estado" que vem dos selos da legenda (restrição, em aberto…); "atrasada" é o prazo
const HOJE = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const porMapa = new WeakMap(); // índices por mapa: nascem uma vez e somem com ele
const memoMapa = (chave, fazer) => { let m = porMapa.get(mapa); if (!m) porMapa.set(mapa, (m = {})); return (m[chave] ||= fazer()); };
/** A marca, quem trabalha nela e as lições que ela gerou (na agência; no mapa de uma marca o filtro não se aplica). */
function marcasDe(n) {
  if (n.id === "agencia") return [];
  if (n.tipo === "licao") return n.marcas || [];
  if (n.tipo === "pessoa") return [...(memoMapa("pessoas", () => { const m = new Map(); const add = (p, mc) => (m.get(`p:${p}`) || m.set(`p:${p}`, new Set()).get(`p:${p}`)).add(mc); for (const x of mapa.nos) { if (x.tipo === "tarefa" && x.resp && x.marca) add(x.resp, x.marca); if (x.marca) for (const p of x.equipe || []) add(p, x.marca); } return m; }).get(n.id) || [])];
  return n.marca ? [n.marca] : [];
}
const CTX = {
  hoje: HOJE, tipoPadrao,
  get semQ() { return noGrafo(); }, // no grafo o texto só destaca; nas listas ele filtra
  tipoDe: (n) => { const tp = tipoDe(n); return tp ? [tp.id] : []; },
  estadosDe: (n) => [...(n.tipo === "tarefa" && n.estado ? [n.estado] : []), ...ESTADOS.filter((e) => e.id !== "atrasada" && e.teste(n)).map((e) => SELO + e.id)],
  marcasDe, esqueleto: (n) => n.raiz || n.raizMarca || n.tipo === "projeto",
  isento: (n, d) => d === "marca" ? !mapa.agencia : d === "tipo" ? visao === "demandas" || n.raiz || !tipoDe(n) : n.raiz || n.raizMarca || n.tipo === "projeto",
};
const daMarca = (n) => passaDim(n, F.f, CTX, "marca");
const tipoOn = (id) => (F.f.tipo.length ? F.f.tipo.includes(id) : tipoPadrao.has(id));
function universoFiltros() {
  return memoMapa("universo", () => {
    const marca = new Set(), resp = new Set(), estado = new Set();
    for (const n of mapa.nos) {
      if (mapa.agencia) for (const m of marcasDe(n)) marca.add(m);
      if (n.tipo === "tarefa") { if (n.resp) resp.add(n.resp); if (n.estado) estado.add(n.estado); }
    }
    for (const e of ESTADOS) if (e.id !== "atrasada" && mapa.nos.some(e.teste)) estado.add(SELO + e.id);
    return { marca, resp, estado, tipo: new Set(TIPOS.map((tp) => tp.id)) };
  });
}
const ORDEM_ESTADO_ROT = ["Em aprovação", "Em progresso", "Agendado", "Stand-by"];
function rotularFiltro(dim, v) {
  const nos = (AG || mapa).nos, por = memoMapa("porId", () => new Map(mapa.nos.map((n) => [n.id, n])));
  if (dim === "marca") { const r = memoMapa("raizes", () => new Map(nos.filter((n) => n.raizMarca).map((n) => [n.marca, n]))).get(v); return { rotulo: r?.titulo || v, no: r }; }
  if (dim === "tipo") { const tp = TIPOS.find((x) => x.id === v); return { rotulo: tp?.nome || v, no: tp && (mapa.nos.find((n) => tp.teste(n) && !n.img && !n.cores) || mapa.nos.find(tp.teste)), ord: TIPOS.indexOf(tp) }; }
  if (dim === "estado") { const e = v.startsWith(SELO) && ESTADOS.find((x) => SELO + x.id === v); return e ? { rotulo: e.nome, no: e.exemplo, ord: 10 + ESTADOS.indexOf(e) } : { rotulo: rot("taskState", v), ord: ORDEM_ESTADO_ROT.indexOf(v) < 0 ? 9 : ORDEM_ESTADO_ROT.indexOf(v) }; }
  if (dim === "resp") { const p = por.get(`p:${v}`); return { rotulo: p?.titulo || mapa.nos.find((n) => n.tipo === "tarefa" && n.resp === v)?.respNome || v, no: p }; }
  return { rotulo: t(`filter.prazo.${v}`), ord: PRAZOS.indexOf(v) };
}
const tarefasDoEscopo = () => mapa.nos.filter((n) => n.tipo === "tarefa" && emEscopo(n));
const F = criarFiltros({
  t, seletor, iconesEm, loc: LANG, ctx: () => CTX, universo: () => Object.fromEntries(Object.entries(universoFiltros()).map(([k, v]) => [k, [...v]])),
  nos: () => (visao === "demandas" ? tarefasDoEscopo() : mapa.nos.filter(emEscopo)),
  dims: () => (visao === "demandas" ? DIMS.filter((d) => d !== "tipo") : DIMS),
  rotular: rotularFiltro,
  contagem: () => { const base = visao === "demandas" ? tarefasDoEscopo() : mapa.nos.filter((n) => emEscopo(n) && !n.raiz); return { n: base.filter((n) => passa(n, F.f, CTX, visao === "demandas" ? "tipo" : "q")).length, total: base.length }; },
  aoMudar: aoFiltro,
});
/** Qualquer mudança no modelo cai aqui: o mapa, a legenda, o dock, as listas e a URL redesenham a partir dele. */
function aoFiltro(mudou) {
  const soQ = mudou.every((d) => d === "q"), soVista = mudou.every((d) => d === "agrupar" || d === "ordenar");
  if (!soQ && !soVista) { if (mudou.includes("marca")) fechar(); reaplicar(); legenda(); rapido(); if (mudou.includes("marca")) topo(); }
  quadro(); urlSet();
  if (!noGrafo() || soVista) return;
  if (soQ) { const f = foco(); if (F.f.q && f.size) enquadrar(600, 120, (n) => f.has(n.id)); }
  else if (!mudou.every((d) => d === "tipo")) setTimeout(() => enquadrar(700, 100, (n) => visivel(n) && emEscopo(n)), 80);
}
// visivel() roda por nó e por aresta a cada frame: guarda o resultado até um filtro mudar (reaplicar() limpa)
const visMemo = new Map();
function visivel(n) { let v = visMemo.get(n.id); if (v === undefined) visMemo.set(n.id, (v = visivelCru(n))); return v; }
function visivelCru(n) {
  if (focoViz && noGrafo() && !focoViz.has(n.id)) return false;
  return passa(n, F.f, CTX, "q"); // marca, tipo, estado, responsável e prazo: o mesmo teste das contagens
}

// ---------- desenho único: mapa, legenda, painel e quadro ----------
function caixa(n, semImg = false) {
  if (n.raiz) return { w: 36, h: 36 };
  if (n.raizMarca) return { w: 30, h: 30 };
  if (n.tipo === "projeto") return { w: 18, h: 18 };
  if (n.cores) return { w: 30, h: 10 };
  const im = semImg ? null : imgs[n.id];
  if (pronta(im)) { // a miniatura respeita a proporção da peça
    const L = n.tipo === "peca" ? 30 : 22, r = im.naturalWidth / im.naturalHeight;
    return r >= 1 ? { w: L, h: L / r } : { w: L * r, h: L };
  }
  if (n.tipo === "peca") return { w: 8 + n.titulo.length * 3.4, h: 10 };
  if (n.tipo === "tarefa") return { w: 32, h: 11 };
  if (n.tipo === "licao") return { w: 20, h: 20 };
  if (n.tipo === "nota") return { w: 13, h: 15 };
  if (n.tipo === "pessoa") return { w: 18, h: 18 }; // mesmo tamanho do projeto: gente e projeto pesam igual no mapa
  return { w: 13, h: 13 };
}
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const visivelNoEscuro = (h) => /^#[0-9a-f]{6}$/i.test(h) && lum(h) > 0.18 && lum(h) < 0.92;
const corMarca = (n) => n.cor || (n.coresMarca || n.cores || []).find?.(visivelNoEscuro) || COR.text;
const ESTADO_TAREFA = { "Em aprovação": COR.aberta, "Em progresso": COR.fonte, Agendado: "#9b8cff", "Stand-by": COR.dim };

function glifo(ctx, n, x, y, mini = false, semImg = false) {
  const { w, h } = caixa(n, semImg);
  const icon = (nome, cor, s) => { const im = iconeRaster(nome, cor); if (im) ctx.drawImage(im, x - s / 2, y - s / 2, s, s); };
  const badge = (bx, by, cor, sim) => { ctx.beginPath(); ctx.arc(bx, by, 2.8, 0, 7); ctx.fillStyle = cor; ctx.fill(); ctx.lineWidth = 0.6; ctx.strokeStyle = COR.bg; ctx.stroke(); if (sim) { ctx.fillStyle = "#000"; ctx.font = "700 3.8px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(sim, bx, by + 0.2); } };
  const im = semImg ? null : imgs[n.id];

  if (n.raiz || n.raizMarca) { // selo da marca: o logo dela, num disco com anel na cor da marca
    const r = w / 2, cor = n.agencia ? COR.text : n.raiz ? (window.__corRaiz || COR.text) : corMarca(n);
    const lg = logoDe(n) && carregar(logos, n.id, logoDe(n));
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    if (pronta(lg)) {
      ctx.fillStyle = lg.__escuro ? "#ecebe7" : COR.panel2; ctx.fill(); ctx.save(); ctx.lineWidth = 1.2; ctx.strokeStyle = cor; if (cor === COR.text) ctx.globalAlpha = 0.45; /* anel branco puro grita; o da cor da marca fica */ ctx.stroke(); ctx.restore();
      const s = r * 1.25, k = Math.min(s / lg.naturalWidth, s / lg.naturalHeight);
      ctx.drawImage(lg, x - (lg.naturalWidth * k) / 2, y - (lg.naturalHeight * k) / 2, lg.naturalWidth * k, lg.naturalHeight * k);
    } else {
      ctx.fillStyle = cor; ctx.fill();
      ctx.fillStyle = lum(/^#/.test(cor) ? cor : "#888888") > 0.55 ? "#111" : "#fff";
      ctx.font = `700 ${r * 0.78}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(n.agencia ? "V" : iniciais(n.marcaNome || n.titulo), x, y + 0.5);
    }
    if (n.semMapa) { ctx.beginPath(); ctx.arc(x, y, r + 2.2, 0, 7); ctx.save(); ctx.globalAlpha = 0.5; ctx.setLineDash([2, 1.6]); ctx.lineWidth = 0.8; ctx.strokeStyle = COR.muted; ctx.stroke(); ctx.restore(); }
  } else if (n.tipo === "projeto") {
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fillStyle = COR.panel2; ctx.fill(); ctx.save(); ctx.globalAlpha = 0.55; ctx.lineWidth = 1.1; ctx.strokeStyle = n.job ? COR.fonte : COR.text; ctx.stroke(); ctx.restore();
    icon(iconeDe(n), n.job ? COR.fonte : COR.text, 10);
  } else if (n.cores) {
    const s = w / n.cores.length;
    ctx.save(); ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 2); ctx.clip();
    n.cores.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x - w / 2 + i * s, y - h / 2, s + 0.3, h); }); ctx.restore();
  } else if (pronta(im) || (!semImg && !mini && n.img && n.imgCores)) {
    if (!pronta(im)) { ctx.fillStyle = n.imgCores[0] || COR.panel2; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 2); ctx.fill(); } // ainda não chegou (ou longe demais pra pedir): a cor dela
    else if (mini) { ctx.save(); ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 2); ctx.clip(); ctx.drawImage(im, x - w / 2, y - h / 2, w, h); ctx.restore(); } // ícone de painel: fora do zoom do mapa
    else if (Math.max(w, h) * janela.k < 10) { ctx.fillStyle = n.imgCores?.[0] || COR.panel2; ctx.fillRect(x - w / 2, y - h / 2, w, h); } // longe: só a cor
    else { const m = miniatura(im, w, h); if (m) ctx.drawImage(m[0], m[1], m[2], m[3], m[4], x - w / 2, y - h / 2, w, h); else { ctx.fillStyle = n.imgCores?.[0] || COR.panel2; ctx.fillRect(x - w / 2, y - h / 2, w, h); } } // perto: miniatura recortada no tamanho da tela
    // sem moldura na referência: a borda roxa de 0,8 (em unidade do grafo) engrossava com o zoom e brigava com a imagem
    if (n.status === "em revisão" || n.status === "em análise") badge(x + w / 2 - 1, y - h / 2 + 1, COR.aberta, "!");
  } else if (n.tipo === "peca") { // nome candidato vira etiqueta: o nome é o próprio desenho
    const cor = n.status === "finalista" ? COR.gosto : n.status === "descartada" ? COR.dim : COR.elemento;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fillStyle = n.status === "finalista" ? COR.gosto : COR.panel3; ctx.fill();
    if (n.status === "em análise") { ctx.setLineDash([1.6, 1.2]); ctx.lineWidth = 0.8; ctx.strokeStyle = COR.elemento; ctx.stroke(); ctx.setLineDash([]); }
    ctx.font = "600 5.6px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = n.status === "finalista" ? "#111" : cor;
    ctx.fillText(n.titulo, x, y + 0.3);
    if (n.status === "descartada") { ctx.beginPath(); ctx.moveTo(x - w / 2 + 3, y + 0.3); ctx.lineTo(x + w / 2 - 3, y + 0.3); ctx.strokeStyle = COR.dim; ctx.lineWidth = 0.6; ctx.stroke(); }
  } else if (n.tipo === "decisao") {
    const cor = n.classe === "fonte" ? COR.fonte : COR.gosto;
    ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 7);
    if (n.status === "aberta") { ctx.fillStyle = COR.panel2; ctx.fill(); ctx.setLineDash([1.8, 1.3]); ctx.lineWidth = 1.3; ctx.strokeStyle = COR.aberta; ctx.stroke(); ctx.setLineDash([]); icon(iconeDe(n), COR.aberta, 7); badge(x + 5, y - 5, COR.aberta, "?"); }
    else if (n.forca === "restricao" && n.status !== "substituida") { ctx.fillStyle = cor; ctx.fill(); icon(iconeDe(n), "#111111", 7.5); }
    else { ctx.fillStyle = COR.panel2; ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = n.status === "substituida" ? COR.dim : cor; ctx.stroke(); icon(iconeDe(n), n.status === "substituida" ? COR.dim : cor, 7.5); }
    if (n.status === "substituida") { ctx.beginPath(); ctx.moveTo(x - 7, y + 7); ctx.lineTo(x + 7, y - 7); ctx.strokeStyle = COR.dim; ctx.lineWidth = 1; ctx.stroke(); }
    if (precisaRevisar(n)) badge(x + 5, y - 5, COR.aberta, "↻");
  } else if (n.tipo === "pessoa") { // avatar: a foto do Linear; sem foto, iniciais na cor da pessoa; bot é um robô, não gente
    const ft = n.foto && carregar(fotos, n.foto, n.foto);
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7);
    if (n.bot) { ctx.fillStyle = COR.panel3; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = COR.dim; ctx.stroke(); icon("bot", COR.muted, 11); }
    else if (pronta(ft)) { ctx.save(); ctx.clip(); ctx.drawImage(ft, x - 9, y - 9, 18, 18); ctx.restore(); }
    else { ctx.fillStyle = pessoaCor(n.titulo); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = "700 7px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(iniciais(n.titulo), x, y + 0.3); }
  } else if (n.tipo === "tarefa" && mini) { // em miniatura o ticket vira selo: cor do estado + ícone
    icon(ICONES_CAT[`no:${n.id}`] ? iconeDe(n) : "ticket", ESTADO_TAREFA[n.estado] || COR.muted, 12); // sem moldura: o ícone na cor do estado já diz o estado
    if (n.atrasada) badge(x + 6, y - 6, COR.atraso, "!");
  } else if (n.tipo === "tarefa") { // ticket: faixa de estado, código e avatar de quem faz
    const cor = ESTADO_TAREFA[n.estado] || COR.muted;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 2.5); ctx.fillStyle = COR.panel3; ctx.fill();
    ctx.fillStyle = cor; ctx.fillRect(x - w / 2, y - h / 2 + 1.5, 1.8, h - 3);
    ctx.font = "600 4.6px system-ui"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = COR.text; ctx.fillText(/^[A-Z]{2,}-\d+$/.test(n.id) ? n.id : t("type.tarefa.name"), x - w / 2 + 4, y + 0.3);
    if (n.resp) { const nome = n.respNome || mapa?.nos.find((p) => p.id === `p:${n.resp}`)?.titulo || n.resp, ax = x + w / 2 - 4.2, ft = n.respFoto && carregar(fotos, n.respFoto, n.respFoto); ctx.beginPath(); ctx.arc(ax, y, 3.2, 0, 7);
      if (pronta(ft)) { ctx.save(); ctx.clip(); ctx.drawImage(ft, ax - 3.2, y - 3.2, 6.4, 6.4); ctx.restore(); }
      else { ctx.fillStyle = pessoaCor(nome); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = "700 2.6px system-ui"; ctx.textAlign = "center"; ctx.fillText(iniciais(nome), ax, y + 0.2); } }
    if (n.atrasada) badge(x + w / 2 - 1, y - h / 2, COR.atraso, "!");
  } else if (n.tipo === "licao") {
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; ctx[i ? "lineTo" : "moveTo"](x + 10 * Math.cos(a), y + 10 * Math.sin(a)); } ctx.closePath();
    if (n.status === "aprovada") { ctx.fillStyle = COR.licao; ctx.fill(); icon("lightbulb", "#111111", 9); }
    else { ctx.fillStyle = COR.panel2; ctx.fill(); ctx.setLineDash([2, 1.5]); ctx.lineWidth = 1.2; ctx.strokeStyle = COR.licao; ctx.stroke(); ctx.setLineDash([]); icon("lightbulb", COR.licao, 9); }
  } else if (n.tipo === "nota") { // folha com a ponta dobrada: é texto de alguém; o ícone diz o tipo, a barrinha diz o checklist
    const x0 = x - w / 2, y0 = y - h / 2, d = 4;
    ctx.beginPath(); ctx.moveTo(x0 + 1.5, y0); ctx.lineTo(x0 + w - d, y0); ctx.lineTo(x0 + w, y0 + d); ctx.lineTo(x0 + w, y0 + h - 1.5); ctx.arcTo(x0 + w, y0 + h, x0 + w - 1.5, y0 + h, 1.5); ctx.lineTo(x0 + 1.5, y0 + h); ctx.arcTo(x0, y0 + h, x0, y0 + h - 1.5, 1.5); ctx.lineTo(x0, y0 + 1.5); ctx.arcTo(x0, y0, x0 + 1.5, y0, 1.5); ctx.closePath();
    ctx.fillStyle = COR.panel3; ctx.fill(); ctx.lineWidth = 0.6; ctx.strokeStyle = COR.muted; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0 + w - d, y0); ctx.lineTo(x0 + w - d, y0 + d); ctx.lineTo(x0 + w, y0 + d); ctx.strokeStyle = COR.muted; ctx.stroke();
    icon(iconeDe(n), COR.text, 7.5);
    if (n.caixas) { const L = w - 4, f = n.feitas / n.caixas; ctx.fillStyle = COR.dim; ctx.fillRect(x0 + 2, y0 + h - 2.6, L, 1); ctx.fillStyle = f === 1 ? COR.gosto : COR.text; ctx.fillRect(x0 + 2, y0 + h - 2.6, L * f, 1); }
  } else { // elemento / referência sem imagem: ladrilho com ícone do assunto
    const ref = n.tipo === "referencia", cor = ref ? COR.ref : COR.elemento;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, ref ? 6.5 : 3); ctx.fillStyle = COR.panel3; ctx.fill();
    icon(iconeDe(n), cor, 8);
  }
  return { w, h };
}

/** O mesmo glifo num canvas pequeno (legenda, painel, quadro, ligações). */
function glifoEm(canvas, n) {
  const ctx = canvas.getContext("2d"), W = canvas.width;
  const pinta = () => { const { w, h } = n.tipo === "tarefa" ? { w: 14, h: 14 } : caixa(n), s = (W * 0.82) / Math.max(w, h, 16); ctx.clearRect(0, 0, W, W); ctx.save(); ctx.translate(W / 2, W / 2); ctx.scale(s, s); glifo(ctx, n, 0, 0, true); ctx.restore(); };
  pinta(); canvas.__pinta = pinta;
}
const glifoHTML = (n, px = 26) => { const c = document.createElement("canvas"); c.width = c.height = px * 2; glifoEm(c, n); return c; };
// dezenas de imagens chegam juntas no boot: um repinte por frame basta
let repinte = 0;
redesenhar = () => { acordar(); if (!repinte) repinte = requestAnimationFrame(() => { repinte = 0; document.querySelectorAll("canvas").forEach((c) => c.__pinta?.()); }); };

// ---------- grafo ----------
// Fade por nó: ligar/desligar um tipo, estado ou marca faz o nó sumir/surgir em ~200ms (opacidade + escala .95→1), sem pop.
// Aquecimento da física fora da tela, por tamanho: ~2ms/tick com 248 nós (agência), bem menos num mapa de marca.
// Medido: sem aquecer, o enquadramento inicial errava 60–185% (por isso o grafo nascia longe e pulava).
const aquecePara = (nos) => Math.max(40, Math.min(150, Math.round(8000 / Math.max(1, nos))));
const DUR_NO = 200, suave =(a) => 1 - (1 - a) ** 3; // ease-out
function alfa(n) {
  const alvo = visivel(n) ? 1 : 0, t = performance.now();
  if (n.__a === undefined) { n.__a = alvo; n.__ta = t; return alvo; }
  if (n.__a !== alvo) { const dt = t - n.__ta > 50 ? 16 : t - n.__ta; /* canvas estava pausado: o fade começa agora, sem pular o tempo parado */ n.__a = alvo ? Math.min(1, n.__a + dt / DUR_NO) : Math.max(0, n.__a - dt / DUR_NO); acordar(120); }
  n.__ta = t; return n.__a;
}
const desenhado = (n) => (n.__a ?? (visivel(n) ? 1 : 0)) > 0;
const G = new ForceGraph($("grafo")).minZoom(0.06).maxZoom(12)
  .backgroundColor(COR["grafo-bg"]).nodeId("id") // autoPauseRedraw fica ligado: parado, o canvas não repinta; acordar() religa quando algo muda
  .nodeVisibility((n) => alfa(n) > 0)
  .linkVisibility((l) => desenhado(l.source) && desenhado(l.target))
  .linkColor((l) => {
    const a = suave(Math.min(l.source.__a ?? 1, l.target.__a ?? 1)), rgba = (rgb, x) => `rgba(${rgb},${x * a})`;
    if (ESC && (!emEscopo(l.source) || !emEscopo(l.target))) return rgba(COR.tinta, 0.02);
    const f = foco(); if (!f.size) return rgba(COR.tinta, TEMA === "caderno" ? 0.22 : 0.11);
    return f.has(l.source.id) && f.has(l.target.id) ? rgba(COR.tinta, 0.5) : rgba(COR.tinta, 0.025);
  })
  .linkWidth((l) => (selecionado && (l.source.id === selecionado.id || l.target.id === selecionado.id) ? 1.4 : 0.6))
  .linkLineDash((l) => (l.tipo === "substitui" || l.tipo === "vem de" ? [2, 2] : null))
  .linkDirectionalParticles((l) => (selecionado && (l.source.id === selecionado.id || l.target.id === selecionado.id) ? 2 : 0))
  .linkDirectionalParticleWidth(2)
  .linkCanvasObjectMode(() => "after")
  .linkCanvasObject((l, ctx, k) => {
    if (!selecionado || (l.source.id !== selecionado.id && l.target.id !== selecionado.id) || k < 1.1) return;
    ctx.font = `${10 / k}px system-ui`; ctx.fillStyle = COR.muted; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(rot("link", l.tipo), (l.source.x + l.target.x) / 2, (l.source.y + l.target.y) / 2);
  })
  .nodeCanvasObject(desenhar)
  .nodePointerAreaPaint((n, cor, ctx) => {
    if (!emEscopo(n) || !naJanela(n)) return;
    // alvo = o tamanho desenhado + folga de 6px na tela, nunca menor que 22px na tela; o rótulo visível também conta
    const k = G.zoom() || 1, c = n.__w ? { w: n.__w, h: n.__h } : caixa(n), m = 6 / k, min = 22 / k;
    const w = Math.max(c.w + 2 * m, min), h = Math.max(c.h + 2 * m, min);
    ctx.fillStyle = cor; ctx.fillRect(n.x - w / 2, n.y - h / 2, w, h);
    if (n.__lab) ctx.fillRect(...n.__lab);
  })
  .nodeLabel(() => "")
  .onNodeHover((n) => { hover = n && emEscopo(n) ? n : null; $("grafo").style.cursor = hover ? "pointer" : ""; previa(hover); acordar(); })
  .onNodeClick((n) => emEscopo(n) && irPara(n.id))
  .onBackgroundClick(() => { sairFoco(); fechar(); })
  .onBackgroundRightClick((ev) => camadas.menuFundo(ev))
  .onNodeDrag((n) => { congelarResto(n); arrastarFilhos(n); limitando = true; reaquecerVizinhanca(); }) // o force-graph pede alpha 0,3 a cada movimento (e não expõe alphaTarget): o limitador segura a vizinhança
  .onNodeDragEnd((n, tr) => { soltarFilhos(); soltar(n, tr); limitando = true; reaquecerVizinhanca(); acordar(1500); }) // os filhos terminam de chegar perto do pai
  .onNodeRightClick((n, ev) => emEscopo(n) && camadas.menuNo(n, ev)) // o menu tem "soltar a posição" quando o nó está fixo
  // a física começa já arrumada (aquecimento fora da tela) e assenta o resto visível; total de ticks igual ao de antes (220)
  .cooldownTicks(180)
  .d3VelocityDecay(0.5); // um pouco mais de atrito que o padrão (0,4): arrastando um nó, os vizinhos acomodam sem quicar um no outro
let dormir = 0;
acordar = (ms = 400) => { G.autoPauseRedraw(false); clearTimeout(dormir); dormir = setTimeout(() => G.autoPauseRedraw(true), ms); };
for (const ev of ["pointermove", "pointerdown", "wheel", "keydown", "input"]) document.addEventListener(ev, () => acordar(), { capture: true, passive: true });
// reaplica filtros: limpa o memo de visibilidade e repinta (o fade por nó faz a transição)
function reaplicar() {
  visMemo.clear(); G.nodeVisibility((n) => alfa(n) > 0); acordar();
  const m = modoArranjo(); if (m !== MODO) { reenquadrar = true; forcas(); if (m === "estilo") toast(t("view.byStyle")); }
}
// espaçamento do mapa: um fator só (0,5×–2,5×) que abre ou junta tudo junto: repulsão, ligação e folga entre nós; fica salvo no aparelho
let reenquadrar = false; // pedido explícito (espaçar, reorganizar, troca de arrumação) de enquadrar quando a física assentar
// física editável (painel "Física" no canto do mapa): multiplicadores sobre a arrumação da casa, guardados neste navegador
const FIS_PADRAO = { repulsao: 1, ima: 1, colisao: 1, gravidade: 0, atrito: 0.5 };
let FIS = (() => { try { const v = JSON.parse(localStorage.getItem("atlas.fisica") || "{}"); return Object.fromEntries(Object.entries(FIS_PADRAO).map(([k, d]) => [k, Number.isFinite(v[k]) ? v[k] : d])); } catch { return { ...FIS_PADRAO }; } })();
let ESPACO = (() => { try { const v = Number(localStorage.getItem("atlas.espaco")); return v >= 0.5 && v <= 2.5 ? v : 1; } catch { return 1; } })();
/**
 * Arrumação automática, pelo que a pessoa está olhando:
 * - "marca": cada item fica num anel em volta da marca dele, a distância pelo tipo (projeto perto, decisão, peça, gente mais longe);
 * - "estilo": quando o que está na tela é quase só imagem (filtro de peças/referências, busca por tag), as imagens se juntam
 *   por estilo visual, como um moodboard, com o nome do grupo escrito no meio.
 */
const ANEL_MARCA = { projeto: 34, elemento: 46, decisao: 56, licao: 60, nota: 62, tarefa: 74, peca: 86, referencia: 92, gosto: 92, fonte: 92, pessoa: 104 };
const modoArranjo = () => {
  if (visao !== "constelacao") return null;
  // moodboard quando a pessoa está olhando imagens: o filtro de tipo só tem tipos de imagem, ou a busca casa com uma tag
  const tipos = F.f.tipo || [], soImagem = tipos.length && tipos.every((x) => ["peca", "referencia", "elemento"].includes(x));
  const q = (F.f.q || "").trim().toLowerCase(), porTag = q && (G.graphData().nodes || []).some((n) => Object.values(n.imgTags || {}).flat().some((x) => x.includes(q)));
  const lidas = (G.graphData().nodes || []).filter((n) => visivel(n) && emEscopo(n) && n.imgTags?.estilo?.length).length;
  return (soImagem || porTag) && lidas >= 4 ? "estilo" : "marca";
};
let MODO = null, gruposEstilo = []; // [{ nome, x, y }] pra escrever no mapa
// pai de cada nó: o projeto a que ele está ligado (o primeiro, se houver mais de um). Recalcula só quando o grafo muda.
let paisMemo = { links: null, mapa: null };
function paisDoGrafo() {
  const links = G.graphData().links;
  if (paisMemo.links === links) return paisMemo.mapa;
  if (links.length && typeof links[0].source !== "object") return new Map(); // o force-graph ainda não trocou id por nó: não guarda o vazio
  const m = new Map();
  for (const l of links) {
    const a = l.source, b = l.target; if (typeof a !== "object" || typeof b !== "object") continue;
    if (b.tipo === "projeto" && a.tipo !== "projeto" && !a.raiz && !a.raizMarca && !m.has(a.id)) m.set(a.id, b);
    else if (a.tipo === "projeto" && b.tipo !== "projeto" && !b.raiz && !b.raizMarca && !m.has(b.id)) m.set(b.id, a);
  }
  paisMemo = { links, mapa: m }; return m;
}
function forcaAncora(forca) {
  let nos = [];
  const f = (alpha) => { const pais = paisDoGrafo(); for (const n of nos) if (n.fx == null && !pais.has(n.id)) { n.vx -= n.x * forca * alpha; n.vy -= n.y * forca * alpha; } };
  f.initialize = (n) => (nos = n);
  return f;
}
function forcaAspecto(forca) {
  let nos = [];
  const f = (alpha) => { const pais = paisDoGrafo(); for (const n of nos) if (n.fy == null && !pais.has(n.id)) n.vy -= n.y * forca * alpha; };
  f.initialize = (n) => (nos = n);
  return f;
}
function forcaArranjo() {
  let nos = [];
  const f = (alpha) => {
    if (MODO === "estilo") {
      const im = nos.filter((n) => visivel(n) && emEscopo(n) && !n.raiz && !n.raizMarca), grupo = (n) => n.imgTags?.estilo?.[0] || t("view.noStyle");
      const nomes = [...new Set(im.map(grupo))], R = (50 + nomes.length * 22) * ESPACO;
      gruposEstilo = nomes.map((nome, i) => ({ nome, x: Math.cos((i / nomes.length) * 6.283) * R, y: Math.sin((i / nomes.length) * 6.283) * R }));
      for (const n of im) { if (n.fx != null) continue; const g = gruposEstilo[nomes.indexOf(grupo(n))]; n.vx += (g.x - n.x) * 0.25 * alpha; n.vy += (g.y - n.y) * 0.25 * alpha; }
      return;
    }
    gruposEstilo = [];
    if (MODO !== "marca") return;
    const raiz = new Map(nos.filter((n) => n.raizMarca || n.raiz).map((n) => [n.raizMarca ? n.marca : "", n]));
    const pais = paisDoGrafo();
    for (const n of nos) {
      if (n.raiz || n.raizMarca || n.fx != null || !visivel(n)) continue;
      // quem pende de um projeto (ou nicho) orbita o projeto, não a marca: arrastou o projeto, os filhos vão junto
      const pai = pais.get(n.id);
      if (pai && pai.x != null && visivel(pai)) {
        const alvo = (ANEL_MARCA[n.tipo] ?? 70) * 0.6 * ESPACO, dx = n.x - pai.x, dy = n.y - pai.y, d = Math.hypot(dx, dy) || 1, k = ((alvo - d) / d) * 0.05 * alpha;
        n.vx += dx * k; n.vy += dy * k; continue;
      }
      const daMarca = raiz.get(n.marca), r = daMarca || raiz.get(""); if (!r || r.x == null) continue; // sem marca (gente, tarefa solta): em volta do centro
      const alvo = (daMarca || !mapa.agencia ? ANEL_MARCA[n.tipo] ?? 70 : 170) * ESPACO, dx = n.x - r.x, dy = n.y - r.y, d = Math.hypot(dx, dy) || 1, k = ((alvo - d) / d) * 0.05 * alpha;
      n.vx += dx * k; n.vy += dy * k;
    }
  };
  f.initialize = (n) => (nos = n);
  return f;
}
G.d3Force("arranjo", forcaArranjo());
G.d3Force("collide", forceCollide((n) => (n.raizMarca ? (mapa?.agencia ? 110 : 46) * ESPACO : Math.max(caixa(n).w, caixa(n).h) / 2 + 3 + (ESPACO - 1) * 10) * FIS.colisao).iterations(2)); // marcas com folga pro rótulo; 2 passadas: nós encostados não quicam um no outro
// limitador de velocidade: liga quando a pessoa mexe na física (slider, arrasto) e desliga quando a física assenta.
// O d3 reaquece em alpha 1 a cada mudança; sem teto, o mapa inteiro salta num quadro (o flicker). Com teto, ele desliza.
let limitando = false;
// teto em px de tela (~5px por quadro): com zoom afastado o grafo anda mais unidades, e a mudança grande ainda chega rápido
const forcaLimite = () => { let nos = []; const f = () => { if (!limitando) return; const VEL_MAX = Math.max(2, 5 / (G.zoom() || 1)); for (const n of nos) { const v = Math.hypot(n.vx, n.vy); if (v > VEL_MAX) { n.vx *= VEL_MAX / v; n.vy *= VEL_MAX / v; } } }; f.initialize = (n) => (nos = n); return f; };
const limite = forcaLimite();
// cursor em cima de um painel (física, lateral, docks) não está no mapa: o nó que ficou embaixo perde o hover e a prévia some
document.addEventListener("pointermove", (e) => { if (hover && !(e.target.tagName === "CANVAS" && $("grafo").contains(e.target))) { hover = null; $("grafo").style.cursor = ""; previa(null); acordar(); } });
document.addEventListener("pointermove", (e) => { const p = $("previa"); p.style.left = Math.min(e.clientX + 16, innerWidth - 290) + "px"; p.style.top = Math.min(e.clientY + 16, innerHeight - 90) + "px"; });

function forcas() {
  const camadas = visao === "camadas"; MODO = modoArranjo();
  for (const n of G.graphData().nodes || []) if (fixos[n.id] && !fixoDuro(n)) n.fx = n.fy = undefined; // posição salva é mola (forcaMola), não trava
  const anel = { marca: 0, projeto: 90, licao: 120, elemento: 170, gosto: 270, fonte: 270, tarefa: 330, peca: 370, referencia: 370, pessoa: 430 };
  const solto = camadas || MODO === "estilo"; // nos dois, o lugar vem de outra força (anel / grupo de estilo), não das ligações
  G.d3Force("charge").strength((n) => (solto ? -60 : n.raizMarca && mapa.agencia ? -1200 : -200) * ESPACO * FIS.repulsao); // na agência as marcas se afastam umas das outras
  G.d3Force("link").distance((l) => (l.tipo === "cliente" ? 170 : l.tipo === "marca da casa" ? 120 : l.tipo === "de" || l.tipo === "define" ? 56 : 40) * ESPACO).strength(Math.min(1, (solto ? 0.03 : 0.6) * FIS.ima));
  G.d3VelocityDecay(FIS.atrito);
  // gravidade: puxa tudo pro centro (0 = desligada, o padrão da casa)
  G.d3Force("gravX", FIS.gravidade ? forceX(0).strength(FIS.gravidade) : null); G.d3Force("gravY", FIS.gravidade ? forceY(0).strength(FIS.gravidade) : null);
  G.d3Force("collide").radius(G.d3Force("collide").radius()); // relê o raio com o ESPACO atual
  // mapa grande (1k+ nós): repulsão de Barnes-Hut mais grossa e uma passada de colisão. Medido com 1290 nós: a física
  // rodando foi de 35 pra 57 qps; o layout assentado fica igual a olho. Mapa pequeno mantém a precisão (e as 2 passadas)
  const grande = (G.graphData().nodes || []).length > 600;
  G.d3Force("charge").theta(grande ? 1.5 : 0.9); G.d3Force("collide").iterations(grande ? 1 : 2);
  // tela larga, grafo alto: uma gravidade só vertical, na medida do formato da tela, deixa a constelação no formato de onde ela vai morar
  const largura = Math.max(0, innerWidth / Math.max(1, innerHeight - 140) - 1);
  // só em quem não tem pai: o filho de um projeto segue o projeto; com a força nele também, o filho ficava num cabo de guerra
  // entre o pai arrastado e a linha do meio, e não saía do lugar
  G.d3Force("aspecto", camadas || !largura ? null : forcaAspecto(Math.min(0.08, 0.05 * largura)));
  // sem o "center" padrão do d3: ele desloca TODOS os nós livres pra média do grafo ficar no zero. Com o resto congelado no
  // arrasto, o deslocamento inteiro caía nos filhos (eles voltavam pro lugar antigo num quadro); e, solto, o mapa todo
  // escorregava depois de cada arrasto. No lugar, uma âncora fraca só nos nós sem pai mantém o mapa perto do meio.
  G.d3Force("center", null);
  G.d3Force("mola", camadas ? null : forcaMola());
  G.d3Force("ancora", camadas ? null : forcaAncora(0.01));
  G.d3Force("radial", camadas ? forceRadial((n) => (n.raiz ? 0 : n.raizMarca ? (mapa.agencia ? 120 : 0) : anel[tipoDe(n)?.id] ?? 300)).strength(0.9) : null);
  G.onRenderFramePre((ctx, k) => {
    // os garantidos (marca, selecionado, foco) reservam o lugar antes de qualquer outro rótulo do quadro
    medirJanela(ctx, k); criarMiniaturas(); rotulosNoQuadro.reset(k); reservados.clear();
    // os ícones dos nós também ocupam lugar: rótulo comum não passa por baixo de outro nó
    for (const n of G.graphData().nodes) if (n.x != null && naJanela(n) && visivel(n)) { const { w, h } = caixa(n); rotulosNoQuadro.push([n.x - w / 2, n.y - h / 2, w, h]); }
    const f = foco();
    for (const n of G.graphData().nodes) if (rotuloGarantido(n, f) && n.x != null) {
      const fs = (n.raiz || n.raizMarca ? 12.5 : 10.5) / k, t = n.titulo.length > 30 ? n.titulo.slice(0, 29) + "…" : n.titulo;
      ctx.font = `${n.raiz || n.raizMarca ? 600 : 450} ${fs}px system-ui`;
      const r = rotuloRet(ctx, n, t, k, caixa(n).h, fs); rotulosNoQuadro.push(r); reservados.set(n.id, r);
    }
    if (MODO === "estilo") for (const g of gruposEstilo) { // nome do grupo de estilo, discreto, no meio das imagens dele
      ctx.font = `600 ${12 / k}px system-ui`; ctx.fillStyle = COR.muted; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const lw = ctx.measureText(g.nome).width, gy = g.y - 26 * ESPACO; ctx.fillText(g.nome, g.x, gy); rotulosNoQuadro.push([g.x - lw / 2, gy - 8 / k, lw, 16 / k]);
    }
    if (!camadas) return;
    for (const [nome, r] of [[t("layers.elements"), 170], [t("layers.decisions"), 270], [t("layers.pieces"), 370]]) {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.strokeStyle = "rgba(255,255,255,.05)"; ctx.lineWidth = 1 / k; ctx.stroke();
      ctx.font = `${11 / k}px system-ui`; ctx.fillStyle = COR.dim; ctx.textAlign = "center";
      // o nome do anel vai em cima; se um rótulo garantido (marca, selecionado) já está ali, desce pro pé do anel
      const lw = ctx.measureText(nome).width, h = 13 / k, bate = (y) => rotulosNoQuadro.bate([-lw / 2, y - h, lw, h * 1.3]);
      const y = bate(-r - 6 / k) ? r + 14 / k : -r - 6 / k;
      ctx.fillText(nome, 0, y); rotulosNoQuadro.push([-lw / 2, y - h, lw, h * 1.3]);
    }
  });
  G.d3Force("limite", null); G.d3Force("limite", limite); // sempre a última força: limita a soma de todas
  G.d3ReheatSimulation();
}

// [x, y, w, h] dos rótulos já desenhados no quadro atual, em coordenadas do grafo, numa grade espacial: com 1k+ nós a
// disputa comparava cada rótulo com todos os outros (O(n²), 17% do quadro com zoom de perto); na grade, só com os da vizinhança.
const rotulosNoQuadro = {
  grade: new Map(), cel: 50,
  reset(k) { this.grade.clear(); this.cel = 60 / (k || 1); },
  chaves(r, fn) { const c = this.cel, x0 = Math.floor(r[0] / c), x1 = Math.floor((r[0] + r[2]) / c), y0 = Math.floor(r[1] / c), y1 = Math.floor((r[1] + r[3]) / c); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) fn(x * 73856093 ^ y * 19349663); },
  push(r) { this.chaves(r, (h) => { const l = this.grade.get(h); if (l) l.push(r); else this.grade.set(h, [r]); }); },
  bate(q, ignorar) { let sim = false; this.chaves(q, (h) => { if (sim) return; for (const o of this.grade.get(h) || []) if (o !== ignorar && q[0] < o[0] + o[2] && o[0] < q[0] + q[2] && q[1] < o[1] + o[3] && o[1] < q[1] + q[3]) { sim = true; return; } }); return sim; },
};
const reservados = new Map();
// janela visível do quadro (coordenadas do grafo, com folga): o que está fora não é desenhado nem disputa rótulo
const janela = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity, k: 1 };
function medirJanela(ctx, k) {
  const m = ctx.getTransform(), inv = m.inverse(), c = ctx.canvas, folga = 80 / k;
  const a = inv.transformPoint({ x: 0, y: 0 }), b = inv.transformPoint({ x: c.width, y: c.height });
  Object.assign(janela, { x0: Math.min(a.x, b.x) - folga, y0: Math.min(a.y, b.y) - folga, x1: Math.max(a.x, b.x) + folga, y1: Math.max(a.y, b.y) + folga, k });
}
const naJanela = (n) => n.x >= janela.x0 && n.x <= janela.x1 && n.y >= janela.y0 && n.y <= janela.y1;
const rotuloGarantido = (n, f) => n.raiz || n.raizMarca || selecionado?.id === n.id || (f.size && (focoMemo?.s1 ?? f).has(n.id));
const rotuloRet = (ctx, n, t, k, h, fs) => { const lw = ctx.measureText(t).width, pad = 2 / k; return [n.x - lw / 2 - pad, n.y + h / 2 + 3 / k - pad, lw + 2 * pad, fs + 2 * pad]; };

// foco() era recalculado por nó e por aresta a cada frame (O(nós × arestas)); agora só quando alvo, busca ou mapa mudam
let focoMemo = null;
function foco() {
  const alvo = selecionado || hover;
  const viz = noGrafo() ? focoViz : null; // em foco, a vizinhança inteira fica acesa, não só os vizinhos diretos
  if (focoMemo && focoMemo.alvo === alvo && focoMemo.busca === F.f.q && focoMemo.mapa === mapa && focoMemo.viz === viz) return focoMemo.s;
  const s = new Set();
  if (F.f.q) mapa.nos.forEach((n) => casaTexto(n, F.f.q) && s.add(n.id));
  if (alvo) { s.add(alvo.id); mapa.arestas.forEach((a) => { if (a.de === alvo.id) s.add(a.para); if (a.para === alvo.id) s.add(a.de); }); }
  const s1 = new Set(s); // o foco direto (alvo + vizinhos + busca): só ele tem rótulo garantido
  if (viz && (!alvo || viz.has(alvo.id))) viz.forEach((id) => s.add(id));
  focoMemo = { alvo, busca: F.f.q, mapa, s, s1, viz };
  return s;
}

function desenhar(n, ctx, k) {
  if (!naJanela(n)) { n.__lab = undefined; return; } // fora da tela: nada a desenhar (com 1k+ nós e zoom de perto, é a maioria)
  const a = suave(n.__a ?? 1), esc = 0.95 + 0.05 * a; // fade do filtro: opacidade + escala .95→1
  if (!emEscopo(n)) { ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(n.x, n.y, 1.6, 0, 7); ctx.fillStyle = `rgba(${COR.tinta},.09)`; ctx.fill(); ctx.globalAlpha = 1; return; } // névoa: fora do acesso
  const f = foco(), apagado = f.size && !f.has(n.id);
  const base = (apagado ? 0.13 : n.status === "substituida" ? 0.45 : 1) * a;
  ctx.globalAlpha = base;
  const z = (n.raiz || n.raizMarca ? Math.max(1, 0.9 / k) : 1) * esc; // selo da marca não encolhe abaixo de um tamanho legível
  const pinta = (semImg) => {
    if (z === 1) return glifo(ctx, n, n.x, n.y, false, semImg);
    ctx.save(); ctx.translate(n.x, n.y); ctx.scale(z, z); const r = glifo(ctx, n, 0, 0, false, semImg); ctx.restore(); return { w: r.w * z, h: r.h * z };
  };
  // miniatura que chegou depois do grafo na tela: crossfade do ladrilho pra imagem em 200ms
  // imagem só quando ocupa 10px+ na tela: longe, o nó é um bloco na cor dela e a imagem nem é pedida (1k imagens remotas
  // no boot eram ~100MB). Também cobre o tipo que estava desligado e acabou de ligar.
  if (n.img && !imgs[n.id] && revelado && performance.now() - revelado > 300 && caixa(n).w * z * k >= 10) carregar(imgs, n.id, n.img); // depois do enquadramento: antes dele o zoom é 1 e tudo parecia grande
  const im = imgs[n.id], fase = revelado && pronta(im) && im.__t > revelado ? Math.min(1, (performance.now() - im.__t) / 200) : 1;
  if (fase < 1) { ctx.globalAlpha = base * (1 - suave(fase)); pinta(true); ctx.globalAlpha = base * suave(fase); acordar(120); }
  let { w, h } = pinta(false);
  ctx.globalAlpha = base;
  n.__w = w; n.__h = h; n.__lab = undefined; // a área de clique segue o que foi desenhado (o selo cresce com zoom afastado)
  if (n.nota?.grifo && COR_GRIFO[n.nota.grifo]) { ctx.lineWidth = 2.4 / k; ctx.strokeStyle = COR_GRIFO[n.nota.grifo]; ctx.beginPath(); if (Math.abs(w - h) < 1) ctx.arc(n.x, n.y, w / 2 + 5, 0, 7); else ctx.roundRect(n.x - w / 2 - 5, n.y - h / 2 - 5, w + 10, h + 10, 6); ctx.stroke(); } // grifo: anel na cor escolhida
  if (n.nota?.marcado) { const fx = n.x + w / 2 + 1, fy = n.y - h / 2 - 1; ctx.fillStyle = COR_GRIFO.amarelo; ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 1.6 : 4, a = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(fx + r * Math.cos(a), fy - 2 + r * Math.sin(a)); } ctx.closePath(); ctx.fill(); } // favorito: estrelinha
  if (selecionado?.id === n.id) { ctx.lineWidth = 1.6 / k; ctx.strokeStyle = COR.text; ctx.beginPath(); if (Math.abs(w - h) < 1) ctx.arc(n.x, n.y, w / 2 + 3, 0, 7); else ctx.roundRect(n.x - w / 2 - 3, n.y - h / 2 - 3, w + 6, h + 6, 4); ctx.stroke(); }
  // rótulo: sempre nos itens visuais; nas decisões só com zoom ou em foco
  const visual = (n.raiz || n.raizMarca) ? "sempre" : n.raiz || n.raizMarca || ["projeto", "pessoa", "licao", "tarefa", "referencia"].includes(n.tipo) || pronta(imgs[n.id]) || n.cores;
  // tela estreita: o mesmo mapa cabe em menos px, então os rótulos só entram com mais zoom (senão se atropelam e saem pela borda)
  const [l1, l2] = innerWidth < 600 ? [0.95, 1.6] : [0.55, 1.25];
  const mostra = visual === "sempre" || (visual && k > l1) || k > l2 || (f.size && f.has(n.id) && !apagado);
  if (!mostra) { n.__rv = n.__ra = undefined; } // fora do zoom de rótulo: recomeça do zero quando voltar
  if (mostra && !(n.tipo === "peca" && !pronta(imgs[n.id]))) {
    const fs = (n.raiz || n.raizMarca ? 12.5 : 10.5) / k;
    ctx.font = `${n.raiz || n.raizMarca ? 600 : 450} ${fs}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.fillStyle = apagado ? COR.dim : n.raiz || n.raizMarca ? COR.text : COR.rotulo;
    const t = n.titulo.length > 30 ? n.titulo.slice(0, 29) + "…" : n.titulo;
    // rótulo que cairia em cima de outro já desenhado neste quadro fica de fora (como num mapa); o zoom traz de volta.
    // Marca, selecionado e foco sempre entram, e entram primeiro na disputa.
    const r = rotuloRet(ctx, n, t, k, h, fs), garantido = rotuloGarantido(n, f);
    // sem piscar: com nós em movimento (arrasto, filtro, troca de visão) a disputa mudava a cada quadro e o rótulo acendia e
    // apagava. Agora quem já está na tela tolera um pouco de sobreposição, quem está fora precisa de folga, a decisão vale
    // por pelo menos 300ms, e o rótulo entra e sai com fade (~150ms).
    const tem = n.__rv, d = tem ? 0.3 : -0.08, dx = r[2] * d / 2, dy = r[3] * d / 2, q = [r[0] + dx, r[1] + dy, r[2] - 2 * dx, r[3] - 2 * dy];
    const bate = rotulosNoQuadro.bate(q, reservados.get(n.id));
    const agora = performance.now(); let quer = garantido || !bate;
    if (window.__semHist) n.__rt = 0;
    if (tem !== undefined && quer !== tem && agora - (n.__rt || 0) < 300) quer = tem; else if (quer !== tem) n.__rt = agora;
    n.__rv = quer;
    const dt = Math.min(50, agora - (n.__rta || agora)); n.__rta = agora;
    n.__ra = window.__semHist ? (quer ? 1 : 0) : n.__ra === undefined ? (quer ? 1 : 0) : quer ? Math.min(1, n.__ra + dt / 150) : Math.max(0, n.__ra - dt / 150);
    if (n.__ra > 0 && n.__ra < 1) acordar(200);
    if (n.__ra > 0.01) {
      const a0 = ctx.globalAlpha; ctx.globalAlpha = a0 * n.__ra;
      n.__lab = r; // o rótulo visível também é alvo do hover
      if (quer && !garantido) rotulosNoQuadro.push(r); ctx.fillText(t, n.x, n.y + h / 2 + 3 / k); ctx.globalAlpha = a0;
      // caderno: a decisão trocada fica riscada a lápis, nunca apagada
      if (TEMA === "caderno" && n.status === "substituida") { const lw = ctx.measureText(t).width, ly = n.y + h / 2 + 3 / k + fs * 0.55; ctx.beginPath(); ctx.moveTo(n.x - lw / 2 - 1 / k, ly + 0.6 / k); ctx.lineTo(n.x + lw / 2 + 1 / k, ly - 0.6 / k); ctx.strokeStyle = COR.muted; ctx.lineWidth = 1.1 / k; ctx.lineCap = "round"; ctx.stroke(); }
    }
  }
  ctx.globalAlpha = 1;
}

// mapa grande nasce já perto do lugar: cada nó sem posição vai pra perto do pai (hub no anel em volta da raiz, filho
// num girassol em volta do hub). Sem isso, 1k+ nós saíam todos do meio e a física acabava com eles ainda a caminho do
// hub, em leques e riscos retos (o mapa "rígido")
function semear(nodes, arestas) {
  const por = new Map(nodes.map((n) => [n.id, n])), pai = new Map(), filhos = new Map();
  for (const a of arestas) if (!pai.has(a.de) && por.has(a.para)) { pai.set(a.de, a.para); (filhos.get(a.para) || filhos.set(a.para, []).get(a.para)).push(a.de); }
  const raiz = nodes.find((n) => n.raiz); if (!raiz) return;
  if (!Number.isFinite(raiz.x)) { raiz.x = 0; raiz.y = 0; }
  const hubs = filhos.get(raiz.id) || [], ouro = Math.PI * (3 - Math.sqrt(5));
  const raioDe = (id) => 30 * Math.sqrt((filhos.get(id) || []).length + 1) * ESPACO; // girassol: área cresce com os filhos
  const anel = Math.max(300, hubs.reduce((s, h) => s + raioDe(h) * 2.2, 0) / (2 * Math.PI)); // perímetro que cabe todos os hubs
  let ang = 0; const tot = hubs.reduce((s, h) => s + raioDe(h), 0) || 1;
  for (const h of hubs) {
    const n = por.get(h), fatia = (raioDe(h) / tot) * 2 * Math.PI; ang += fatia / 2;
    if (!Number.isFinite(n.x)) { n.x = raiz.x + Math.cos(ang) * anel; n.y = raiz.y + Math.sin(ang) * anel; }
    ang += fatia / 2;
    (filhos.get(h) || []).forEach((f, i) => { const c = por.get(f); if (Number.isFinite(c.x)) return; const r = 30 * Math.sqrt(i + 1) * ESPACO, a = i * ouro; c.x = n.x + Math.cos(a) * r; c.y = n.y + Math.sin(a) * r; });
  }
}
function dadosGrafo() {
  const antigos = Object.fromEntries((G.graphData().nodes || []).map((n) => [n.id, n]));
  const nodes = mapa.nos.map((n) => { const o = antigos[n.id]; return o ? Object.assign(o, n) : { ...n }; });
  // miniatura só de quem aparece; o resto carrega quando for desenhado pela 1ª vez (e entra em crossfade)
  for (const n of mapa.nos) { if (visivel(n) && !/^https:/.test(n.img || "")) carregar(imgs, n.id, n.img); carregar(logos, n.id, logoDe(n)); } // remota: só quando aparecer grande o bastante
  if (mapa.agencia) { // agência no centro; clientes ainda sem mapa num anel fixo em volta, sem se amontoar
    const hub = nodes.find((n) => n.id === "agencia"); if (hub) { hub.fx = 0; hub.fy = 0; }
    const anel = nodes.filter((n) => n.semMapa);
    anel.forEach((n, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / anel.length; n.fx = Math.cos(a) * 400; n.fy = Math.sin(a) * 400; });
  }
  if (visao !== "camadas") for (const n of nodes) { const f = fixos[n.id]; if (f && !Number.isFinite(n.x)) { n.x = f[0]; n.y = f[1]; } } // nasce onde a pessoa deixou; a mola segura ali
  if (nodes.length > 600) semear(nodes, mapa.arestas);
  nodes.sort((a, b) => (a.raiz || a.raizMarca ? 1 : 0) - (b.raiz || b.raizMarca ? 1 : 0)); // raízes por último: o nome da marca fica por cima das miniaturas
  return { nodes, links: mapa.arestas.map((a) => ({ source: a.de, target: a.para, tipo: a.tipo })) };
}

// ---------- arrastar: o nó fica onde você soltou (por mapa, neste navegador); botão direito devolve à física ----------
const chaveFixos = () => `atlas.pos.${slug}`;
let fixos = {}; try { fixos = JSON.parse(localStorage.getItem(chaveFixos())) || {}; } catch {}
const gravarFixos = () => { try { localStorage.setItem(chaveFixos(), JSON.stringify(fixos)); } catch {} };
// Arrastar mexe só a vizinhança: o nó e quem liga direto nele acomodam; o resto do mapa fica onde está
// (preso no lugar só enquanto a física assenta; ao parar, solta de novo, sem velocidade, então nada anda sozinho).
let congelados = null, congeladoPor = null;
// arrastar um pai leva os filhos junto, na mesma posição em relação a ele (como num mapa mental): a marca leva tudo da marca,
// o projeto (ou nicho) leva o que pende dele. Nó fixado pela pessoa fica onde ela pôs. Ao soltar, a física acomoda.
let arrasto = null; // { id, filhos: [[nó, dx, dy]] }
const fixoDuro = (n) => !!(mapa?.agencia && (n.id === "agencia" || n.semMapa));
/** Mola: o nó que a pessoa soltou volta devagar pro ponto onde caiu, sem travar (a vizinhança ainda empurra e puxa). */
function forcaMola(forca = 1) {
  let nos = [];
  const f = (alpha) => { for (const n of nos) { const p = fixos[n.id]; if (!p || n.fx != null) continue; n.vx += (p[0] - n.x) * forca * alpha; n.vy += (p[1] - n.y) * forca * alpha; } };
  f.initialize = (n) => (nos = n);
  return f;
}
function filhosDe(n) {
  if (visao === "camadas") return [];
  const nos = G.graphData().nodes;
  if (n.raizMarca) return nos.filter((o) => o.marca === n.marca && o !== n && !o.raizMarca && !o.raiz);
  if (n.tipo !== "projeto") return [];
  const pais = paisDoGrafo(); return nos.filter((o) => pais.get(o.id) === n);
}
function arrastarFilhos(n) {
  const px = n.fx ?? n.x, py = n.fy ?? n.y; // no arrasto o force-graph mexe no fx; o x só acompanha no próximo tick
  if (arrasto?.id !== n.id) arrasto = { id: n.id, filhos: filhosDe(n).filter((o) => !fixoDuro(o) && Number.isFinite(o.x)).map((o) => [o, o.x - n.x, o.y - n.y]) };
  for (const [o, dx, dy] of arrasto.filhos) { o.x = o.fx = px + dx; o.y = o.fy = py + dy; o.vx = o.vy = 0; }
}
function soltarFilhos() {
  let mudou = false;
  for (const [o] of arrasto?.filhos || []) { o.fx = o.fy = undefined; if (fixos[o.id]) { fixos[o.id] = [Math.round(o.x), Math.round(o.y)]; mudou = true; } } // a mola do filho vai junto
  if (mudou) gravarFixos();
  arrasto = null;
}
function congelarResto(n) {
  if (congelados && congeladoPor === n.id) return;
  descongelar(); congeladoPor = n.id; // arrastou outro antes do mapa assentar: a vizinhança agora é a deste
  const viz = new Set([n.id]);
  for (const l of G.graphData().links) { const a = l.source?.id ?? l.source, b = l.target?.id ?? l.target; if (a === n.id) viz.add(b); if (b === n.id) viz.add(a); }
  congelados = [];
  for (const o of G.graphData().nodes) if (!viz.has(o.id) && o.fx == null && Number.isFinite(o.x)) { o.fx = o.x; o.fy = o.y; congelados.push(o); }
}
function descongelar() {
  if (!congelados) return;
  for (const o of congelados) if (o.fx === o.x) { o.fx = o.fy = undefined; o.vx = o.vy = 0; }
  congelados = null;
}
const reaquecerVizinhanca = G.d3ReheatSimulation.bind(G); // reaquece sem soltar os congelados: só a vizinhança do arrasto se mexe
G.d3ReheatSimulation = (...a) => { descongelar(); return reaquecerVizinhanca(...a); }; // qualquer outra arrumação (filtro, visão, reorganizar) solta antes
/** Põe um nó num lugar (desfazer/refazer do arrastar): fixo = [x, y] fixa ali; sem fixo, volta pro xy e a física decide. */
function posicionar(id, fixo, xy) {
  const n = G.graphData().nodes.find((x) => x.id === id); if (!n) return;
  if (fixo) { fixos[id] = fixo; [n.x, n.y] = fixo; if (fixoDuro(n)) [n.fx, n.fy] = fixo; }
  else {
    delete fixos[id]; [n.x, n.y] = xy;
    if (mapa.agencia && (n.id === "agencia" || n.semMapa)) [n.fx, n.fy] = xy; else n.fx = n.fy = undefined; // o centro e o anel fixo continuam fixos
  }
  n.vx = n.vy = 0; gravarFixos(); G.d3ReheatSimulation(); acordar(600);
}
function soltar(n, tr) {
  if (visao === "camadas") return; // em camadas o anel decide o lugar
  const antes = fixos[n.id], de = [n.x - (tr?.x || 0), n.y - (tr?.y || 0)];
  // solto não trava: fica numa mola no ponto onde caiu (forcaMola) e segue reagindo aos vizinhos. Só o centro e o anel da agência travam.
  if (fixoDuro(n)) { n.fx = n.x; n.fy = n.y; } else n.fx = n.fy = undefined;
  fixos[n.id] = [Math.round(n.x), Math.round(n.y)]; gravarFixos();
  const agora = fixos[n.id], id = n.id;
  if (Math.hypot(tr?.x || 0, tr?.y || 0) > 2) hist.registrar({ rotulo: t("hist.moved", { x: n.titulo || "" }), desfazer: () => posicionar(id, antes, de), refazer: () => posicionar(id, agora) });
  try { if (!localStorage.getItem("atlas.dicaFixo")) { localStorage.setItem("atlas.dicaFixo", "1"); toast(t("drag.pinned")); } } catch {}
}
function liberar(n, quieto) {
  if (!fixos[n.id]) return;
  const antes = fixos[n.id], id = n.id;
  delete fixos[n.id]; gravarFixos();
  if (!quieto) hist.registrar({ rotulo: t("drag.released"), desfazer: () => posicionar(id, antes), refazer: () => liberar(G.graphData().nodes.find((x) => x.id === id) || { id }, true) });
  if (!(mapa.agencia && (n.id === "agencia" || n.semMapa))) { n.fx = undefined; n.fy = undefined; } // o centro e o anel fixo continuam fixos
  else dadosGrafo();
  G.d3ReheatSimulation(); toast(t("drag.released"));
}

// ---------- prévia no hover ----------
function previa(n) {
  const p = $("previa");
  if (!n) return p.classList.remove("on");
  const linha = n.oque || n.texto || (n.tipo === "tarefa" ? t("task.line", { estado: rot("taskState", n.estado), prazo: fmtData(n.prazo) }) : "");
  const vis = srcImg(n.img) ? `<img src="${srcImg(n.img)}" alt="" />` : srcImg(logoDe(n)) ? `<img class="logo" src="${srcImg(logoDe(n))}" alt="" />` : "";
  p.innerHTML = `<div class="vis">${cru(vis)}</div><div class="tx"><div class="tp">${esc(rotuloTipo(n))}${n.marcaNome && !n.raizMarca ? ` · ${esc(n.marcaNome)}` : ""}</div><div class="tt">${esc(n.titulo)}</div>${linha ? `<div class="ln">${esc(linha)}</div>` : ""}</div>`;
  if (!vis) p.querySelector(".vis").append(glifoHTML(n, 20));
  p.classList.add("on");
}
function rotuloTipo(n) {
  if (n.tipo === "decisao") return `${t(n.classe === "fonte" ? "type.fonte.name" : "type.gosto.name")} · ${n.status === "aberta" ? t("status.aberta") : n.status === "substituida" ? t("status.substituida") : t(n.forca === "restricao" ? "force.restricao" : "force.preferencia")}`;
  if (n.tipo === "peca" && !n.img) return t("label.name", { status: rot("status", n.status || "") });
  if (n.tipo === "tarefa") return t("label.task", { id: n.id, estado: rot("taskState", n.estado) });
  if (n.tipo === "licao") return t("label.lesson", { status: rot("status", n.status) });
  if (n.raizMarca) return n.semMapa ? t("label.clientNoMap") : t("label.brand");
  return tipoDe(n)?.nome || n.tipo;
}
const chipMarca = (s) => { const raiz = mapa.nos.find((x) => x.id === `${s}:raiz`); return raiz ? { raiz, html: `<span class="chip forte" data-marca="${esc(raiz.id)}">${esc(raiz.titulo)}</span>` } : null; };
function pintarChipsMarca(el) { el.querySelectorAll("[data-marca]").forEach((c) => { const n = mapa.nos.find((x) => x.id === c.dataset.marca); if (n) c.prepend(glifoHTML(n, 8)); }); }

// contador que mudou desde o último desenho rola curto, uma vez (na 1ª vez não: nasce parado)
const ultimos = new Map();
const num = (chave, v, tag = "b", cls = "") => { const ant = ultimos.get(chave); ultimos.set(chave, v); const c = [cls, ant !== undefined && ant !== v ? "rola" : ""].filter(Boolean).join(" "); return `<${cru(tag)}${c ? ` class="${esc(c)}"` : ""}>${esc(v)}</${cru(tag)}>`; };

// ---------- legenda viva ----------
let editandoIcones = false;
function legendaTipos() {
  const conta = (teste) => mapa.nos.filter((n) => teste(n) && emEscopo(n)).length;
  const tipos = TIPOS.filter((t) => conta(t.teste));
  const estados = ESTADOS.filter((e) => conta(e.teste));
  const exemplo = (t) => mapa.nos.find((n) => t.teste(n) && emEscopo(n) && (t.id === "marca" ? logoDe(n) : !n.img && !n.cores && n.status !== "substituida" && n.status !== "aberta")) || mapa.nos.find((n) => t.teste(n) && emEscopo(n));
  $("legGrupos").innerHTML = `<h4 class="comAcao">${t("legend.onMap")}${pode("editarIcones") ? `<button class="mini" id="lgIcones" aria-pressed="${esc(editandoIcones)}">${editandoIcones ? t("icons.done") : t("icons.edit")}</button>` : ""}</h4>${editandoIcones ? `<p class="dica lgDica">${t("icons.hint")}</p>` : ""}<div id="lgT"${editandoIcones ? ' class="editando"' : ""}></div>${estados.length ? `<h4>${t("legend.states")}</h4><div id="lgE"></div>` : ""}`;
  for (const t of tipos) {
    const b = document.createElement("button"); b.className = "item"; b.setAttribute("aria-pressed", tipoOn(t.id));
    b.append(glifoHTML(exemplo(t), 13)); b.insertAdjacentHTML("beforeend", `<span>${esc(t.nome)}<small>${esc(t.sub)}</small></span>${num(`lt:${t.id}`, conta(t.teste))}`);
    b.onclick = (e) => (editandoIcones ? escolherIcone(t) : alternarTipo(t.id, e.shiftKey));
    $("lgT").append(b);
  }
  $("lgIcones") && ($("lgIcones").onclick = () => { editandoIcones = !editandoIcones; legendaTipos(); });
  for (const e of estados) {
    const [dim, valor] = e.id === "atrasada" ? ["prazo", "atrasadas"] : ["estado", SELO + e.id], noFiltro = F.f.estado.length + F.f.prazo.length > 0, marcado = F.f[dim].includes(valor);
    const b = document.createElement("button"); b.className = "item estado" + (marcado ? " so" : ""); b.setAttribute("aria-pressed", marcado || !noFiltro);
    b.append(glifoHTML(e.exemplo, 13)); b.insertAdjacentHTML("beforeend", `<span>${esc(e.nome)}<small>${esc(e.sub)}</small></span>${num(`le:${e.id}`, conta(e.teste))}`);
    b.title = marcado ? t("legend.showAll") : t("legend.showOnly", { name: e.nome.toLocaleLowerCase(LANG) });
    b.onclick = () => F.alternar(dim, valor);
    $("lgE").append(b);
  }
}
function legenda() {
  $("abasLat").querySelectorAll("button").forEach((b) => { b.setAttribute("aria-pressed", b.dataset.a === abaLat); b.onclick = () => { abaLat = b.dataset.a; urlSet(); $("legenda").classList.remove("fechada"); legenda(); }; });
  $("legenda").classList.toggle("larga", DECKS.has(abaLat));
  if (abaLat === "tempo") return tempoLista($("legGrupos"));
  if (abaLat === "direcao") return direcaoLista($("legGrupos"));
  abaLat === "marcas" ? trilho() : legendaTipos();
}
/** Marcas: logo, tarefas, atrasadas e decisões em aberto. Clique filtra (agência) ou abre o mapa (marca). */
function trilho() {
  const g = $("legGrupos");
  if (!AG) return aguardarAG(g, 7);
  g.innerHTML = "";
  const conta = (s) => { const d = AG.nos.filter((n) => n.marca === s); return { t: d.filter((n) => n.tipo === "tarefa").length, atr: d.filter((n) => n.tipo === "tarefa" && n.atrasada).length, ab: d.filter((n) => n.status === "aberta").length }; };
  const escM = mapa.agencia ? escopo() : null;
  const marcas = AG.nos.filter((n) => n.raizMarca && (!escM || escM.marcas.has(n.marca))).map((n) => ({ n, c: conta(n.marca) }))
    .sort((a, b) => b.c.atr - a.c.atr || b.c.t + b.c.ab - (a.c.t + a.c.ab) || a.n.titulo.localeCompare(b.n.titulo));
  const linha = (glifoNo, nome, c, atual, ir) => {
    const b = document.createElement("button"); b.className = "marcaItem"; b.setAttribute("aria-current", atual); if (glifoNo.raizMarca) b.dataset.no = glifoNo.id;
    b.append(glifoHTML(glifoNo, 16));
    // avisos compactos: ícone + número, o texto inteiro fica no title e no aria-label
    const sinal = (n, cls, icone, cor, rotulo) => (n ? `<i class="${esc(cls)}" title="${esc(rotulo)}" aria-label="${esc(rotulo)}"><img data-icon="${esc(icone)}" data-cor="${esc(cor)}" alt="" />${esc(n)}</i>` : "");
    const sub = c ? [sinal(c.t, "", "ph:ticket", "#8a8a8a", t("side.tasks", { n: c.t })), sinal(c.atr, "atr", "ph:alarm", "#ff5c5c", t("side.late", { n: c.atr })), sinal(c.ab, "ab", "ph:seal-question", "#ffb020", t("side.open", { n: c.ab }))].join("") : "";
    b.insertAdjacentHTML("beforeend", `<span>${esc(nome)}${sub ? `<small>${cru(sub)}</small>` : ""}</span>`);
    iconesEm(b);
    b.onclick = ir; g.append(b);
    return b;
  };
  const tot = { t: AG.nos.filter((n) => n.tipo === "tarefa").length, atr: AG.nos.filter((n) => n.tipo === "tarefa" && n.atrasada).length, ab: AG.nos.filter((n) => n.status === "aberta").length };
  linha(AG.nos.find((n) => n.id === "agencia"), t("side.allBrands"), escM ? null : tot, mapa.agencia && !F.f.marca.length, () => (mapa.agencia ? setMarca(null) : (location.search = "?mapa=agencia")));
  for (const { n, c } of marcas) {
    const atual = mapa.agencia ? F.f.marca.includes(n.marca) : slug === n.marca;
    const b = linha(n, n.titulo, c, atual, () => {
      if (mapa.agencia) return setMarca(F.f.marca.length === 1 && F.f.marca[0] === n.marca ? null : n.marca);
      location.search = n.semMapa ? `?mapa=agencia&marca=${qMapa(n.marca)}` : `?mapa=${qMapa(n.marca)}${visao !== "constelacao" ? `&visao=${visao}` : ""}`;
    });
    if (!mapa.agencia && !n.semMapa) b.onpointerenter = () => preBuscar(n.marca); // provável próximo passo: o mapa dessa marca
  }
  surgir(g);
}
// ---------- espera inteligente ----------
// Nada de spinner piscando: o esqueleto só entra se a espera passar de 300ms e, se entrar, fica ao menos 500ms.
// Erro de rede não vira "0": a área diz que não carregou e oferece tentar de novo.
let agFalhou = false;
function aguardarAG(el, linhas) {
  if (agFalhou) {
    el.innerHTML = `<div class="lat-erro">${t("side.loadError")}<button class="mini" type="button">${t("common.retry")}</button></div>`;
    el.querySelector("button").onclick = () => { agFalhou = false; legenda(); quadro(); buscarAG(fetch("/api/mapa/agencia").then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))); };
    return;
  }
  if (el.querySelector(".esq")) return;
  el.innerHTML = ""; clearTimeout(el.__esq);
  el.__esq = setTimeout(() => { if (AG || agFalhou) return; el.innerHTML = `<div class="esq" aria-busy="true" aria-label="${t("common.loading")}">${cru("<i></i>".repeat(linhas))}</div>`; el.__esqDesde = performance.now(); }, 300);
}
/** Conteúdo que substitui um esqueleto entra em crossfade (--dur-base). */
function surgir(el) {
  if (!el.__esqDesde) return;
  el.__esqDesde = 0; el.classList.remove("surge"); void el.offsetWidth; el.classList.add("surge");
}
function buscarAG(p) {
  p.then((ag) => {
    const esperas = [$("legGrupos"), $("quadro")].map((el) => { clearTimeout(el.__esq); return el.__esqDesde ? el.__esqDesde + 500 - performance.now() : 0; });
    setTimeout(() => { AG = ag; legenda(); if (visao === "demandas") quadro(); }, Math.max(0, ...esperas));
  }).catch((e) => { console.warn("agência não carregou:", e.message); agFalhou = true; legenda(); if (visao === "demandas") quadro(); });
}
const preBuscados = new Set();
function preBuscar(s) { // <link rel=prefetch>: o navegador baixa ocioso e a próxima página acha no cache
  if (!s || s === slug || preBuscados.has(s)) return;
  preBuscados.add(s);
  const l = document.createElement("link"); l.rel = "prefetch"; l.as = "fetch"; l.crossOrigin = "anonymous"; l.href = `/api/mapa/${s}`; document.head.append(l);
}
document.addEventListener("pointerover", (e) => { const a = e.target.closest?.('a[href^="?mapa="]'); if (a) preBuscar(new URLSearchParams(a.getAttribute("href")).get("mapa")); }, { passive: true });
/** Filtro rápido: clique esconde/mostra; Shift+clique (ou de novo no único ligado) mostra só este tipo. */
const tiposPresentes = () => TIPOS.filter((t) => mapa.nos.some((n) => t.teste(n) && emEscopo(n) && daMarca(n) && !n.raiz));
function alternarTipo(id, solo) {
  const ids = tiposPresentes().map((t) => t.id), ligados = ids.filter(tipoOn), on = new Set(TIPOS.filter((tp) => tipoOn(tp.id)).map((tp) => tp.id));
  if (solo) { const jaSo = ligados.length === 1 && ligados[0] === id; for (const i of ids) (jaSo || i === id ? on.add(i) : on.delete(i)); }
  else on.has(id) ? on.delete(id) : on.add(id);
  // ligado igual ao padrão do mapa não é filtro: o modelo guarda só o que foge dele
  F.aplicar({ tipo: TIPOS.every((tp) => on.has(tp.id) === tipoPadrao.has(tp.id)) ? [] : [...on] });
}
function mostrarTudo() { F.aplicar({ estado: [], prazo: [], tipo: tipoPadrao.size === TIPOS.length ? [] : TIPOS.map((tp) => tp.id) }); }
function rapido() {
  const el = $("rapido"); el.hidden = !noGrafo(); // o quadro não usa as camadas de tipo: o dock lá só cobriria os cards
  if (el.hidden) return;
  el.innerHTML = "";
  const presentes = tiposPresentes();
  const exemplo = (t) => mapa.nos.find((n) => t.teste(n) && emEscopo(n) && (t.id === "marca" ? logoDe(n) : !n.img && !n.cores && n.status !== "substituida" && n.status !== "aberta")) || mapa.nos.find((n) => t.teste(n));
  presentes.forEach((tp, i) => {
    const qtd = mapa.nos.filter((n) => tp.teste(n) && emEscopo(n) && passa(n, F.f, CTX, ["tipo", "q"])).length; // contagem facetada: o que sobra se este tipo ligar
    const b = document.createElement("button"); b.className = "tg"; b.setAttribute("aria-pressed", tipoOn(tp.id));
    b.title = t("quick.title", { name: tp.nome }) + (i < 9 ? t("quick.key", { k: i + 1 }) : "");
    b.append(glifoHTML(exemplo(tp), 11));
    b.insertAdjacentHTML("beforeend", `<span>${esc(tp.curto)}</span>${num(`tg:${tp.id}`, qtd)}${i < 9 ? `<kbd>${esc(i + 1)}</kbd>` : ""}`);
    b.onclick = (e) => alternarTipo(tp.id, e.shiftKey);
    el.append(b);
  });
  if (presentes.some((t) => !tipoOn(t.id)) || F.f.estado.length || F.f.prazo.length) {
    el.insertAdjacentHTML("beforeend", `<span class="sep"></span>`);
    const b = document.createElement("button"); b.className = "tg tudo"; b.innerHTML = `${t("quick.showAll")} <kbd>0</kbd>`; b.onclick = mostrarTudo; el.append(b);
  }
  queueMicrotask(() => relayout()); // o conteúdo mudou: mede de novo se precisa compactar
}
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, select") || $("dlg").open || e.ctrlKey || e.metaKey || e.altKey || !noGrafo()) return;
  if (e.key === "0") return mostrarTudo();
  const i = Number(e.key) - 1, t = tiposPresentes()[i];
  if (i >= 0 && i < 9 && t) alternarTipo(t.id, e.shiftKey);
});
// arrastar arquivo ou link pro mapa (grafo ou Design), ou colar (Ctrl+V) imagem ou URL: entra pela fila "Trazer"
// (classifica, lê, sugere onde ligar). Solto em cima de um nó, já liga nele. Na agência (sem marca) segue virando nota.
const fila = criarFila({
  t, esc, cru, toast, srcImg, corCss, mini: noTamanho, slug: () => slug, post: (...a) => post(...a), recarregar: () => recarregar(null),
  abrir: (id) => { const n = mapa.nos.find((x) => x.id === id); if (n) abrir(n); }, iconesEm,
  ligarConceitoSilencioso: async (conceitoId, noId) => { // o conceito passa a anotar a imagem (mesma gravação do Design, sem toast por item)
    const x = mapa.nos.find((n) => n.id === conceitoId); if (!x?.arquivo) return;
    const antes = mapa.arestas.filter((a) => a.de === x.id && a.tipo === "anota").map((a) => a.para);
    await post(urlNota(x.arquivo), { liga: [...new Set([...antes, noId])] }, "PATCH");
  },
});
const ondeSolta = () => noGrafo() || visao === "design";
const temLink = (dt) => [...(dt?.types || [])].some((x) => x === "text/uri-list" || x === "text/plain");
const aceitaSoltar = (e) => pode("capturar") && ondeSolta() && !$("dlg").open && ([...(e.dataTransfer?.types || [])].includes("Files") || (!mapa.agencia && temLink(e.dataTransfer)));
document.addEventListener("dragover", (e) => { if (!aceitaSoltar(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; document.body.dataset.soltar = t("drop.here"); document.body.classList.add("soltando"); });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("soltando"); });
document.addEventListener("drop", (e) => {
  document.body.classList.remove("soltando"); if (!aceitaSoltar(e)) return; e.preventDefault();
  let alvo = null;
  if (noGrafo()) { const r = $("grafo").getBoundingClientRect(), g = G.screen2GraphCoords(e.clientX - r.left, e.clientY - r.top);
    alvo = G.graphData().nodes.find((n) => n.x != null && visivel(n) && emEscopo(n) && (() => { const { w, h } = caixa(n); return Math.abs(n.x - g.x) <= w / 2 + 4 && Math.abs(n.y - g.y) <= h / 2 + 4; })()); }
  if (mapa.agencia) return soltarArquivos(e.dataTransfer.files, alvo?.id);
  fila.adicionar({ arquivos: e.dataTransfer.files, texto: e.dataTransfer.files.length ? "" : e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain"), liga: alvo?.id && !alvo.raiz ? alvo.id : undefined });
});
document.addEventListener("paste", (e) => {
  if (!pode("capturar") || !ondeSolta() || e.target.closest?.("input, textarea, [contenteditable]") || $("dlg").open) return;
  const fs = [...(e.clipboardData?.files || [])], txt = fs.length || mapa.agencia ? "" : e.clipboardData?.getData("text/plain") || "";
  if (!fs.length && !urlsDe(txt).length) return;
  e.preventDefault();
  if (mapa.agencia) return soltarArquivos(fs, selecionado?.id);
  fila.adicionar({ arquivos: fs, texto: txt, liga: selecionado && !selecionado.raiz ? selecionado.id : undefined });
});
document.addEventListener("keydown", (e) => { if (e.shiftKey && /^Digit[1-9]$/.test(e.code) && !e.target.closest("input, textarea, select") && !$("dlg").open && noGrafo()) { const t = tiposPresentes()[Number(e.code.slice(5)) - 1]; if (t) alternarTipo(t.id, true); } });
const setMarca = (s) => F.aplicar({ marca: s ? [s] : [] });
const rotLeg = () => { const r = $("legenda").classList.contains("fechada") ? t("side.show") : t("side.hide"); $("legToggle").setAttribute("aria-label", r); $("legToggle").title = r; };
// layout relacional: cada dock se posiciona pelo vizinho medido, não por coordenada fixa
const medirLayout = () => {
  const raiz = document.documentElement.style, H = document.querySelector("header"), L = $("legenda"), A = $("painel"), R = $("rapido");
  const g = 14, desk = innerWidth > 820;
  raiz.setProperty("--topo", Math.round(H.getBoundingClientRect().bottom + 10) + "px");
  // a lateral esquerda só precisa passar do que está acima DELA: a 2ª linha do topo (sync à direita) não a empurra
  const L0 = L.getBoundingClientRect(), acima = [...H.children].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.left < L0.left + 256 + g);
  raiz.setProperty("--topoE", Math.round((acima.length ? Math.max(...acima.map((r) => r.bottom)) : H.getBoundingClientRect().bottom) + 10) + "px");
  raiz.setProperty("--esq", desk && !L.classList.contains("fechada") ? Math.round(L.getBoundingClientRect().right) + "px" : "0px");
  raiz.setProperty("--dir", desk && A.classList.contains("aberto") ? Math.max(0, innerWidth - A.offsetLeft) + "px" /* offsetLeft ignora o transform da entrada: a vaga já reserva o lugar final */ : "0px");
  if (R && !R.hidden) {
    R.classList.remove("sem-kbd", "so-glifo");
    for (const c of ["sem-kbd", "so-glifo"]) if (R.scrollWidth > R.clientWidth + 2) R.classList.add(c);
  }
  if (R) R.classList.toggle("transborda", R.scrollWidth > R.clientWidth + 2 && R.scrollLeft + R.clientWidth < R.scrollWidth - 2);
};
let pedidoLayout = 0; const relayout = () => { cancelAnimationFrame(pedidoLayout); pedidoLayout = requestAnimationFrame(medirLayout); };
new ResizeObserver(relayout).observe(document.querySelector("header"));
new ResizeObserver(relayout).observe($("legenda"));
new MutationObserver(relayout).observe($("painel"), { attributes: true, attributeFilter: ["class"] });
new MutationObserver(relayout).observe($("legenda"), { attributes: true, attributeFilter: ["class"] });
addEventListener("resize", relayout); $("rapido")?.addEventListener("scroll", relayout, { passive: true }); document.fonts?.ready.then(relayout);
$("legToggle").onclick = () => { const l = $("legenda"); l.classList.toggle("fechada"); l.classList.toggle("aberta-mobile"); rotLeg(); };
if (matchMedia("(max-width: 820px)").matches) $("legenda").classList.add("fechada");
rotLeg();

// ---------- aviso da nuvem (só no Atlas local, com o login do MCP; o servidor responde 404 na nuvem) ----------
// O servidor só consulta a nuvem quando uma tela pergunta: com a aba fechada ou oculta, nada é consultado.
let NUV = null, geracaoVista = null;
function desenharNuvem() {
  const el = $("nuvemAviso"), n = NUV?.atualizacoes || 0, rotulo = t("cloud.updates", { n });
  if (!el) return;
  const html = !NUV?.configurada ? "" : !NUV.vinculada
    ? `<button class="dock nuvem calmo" id="btnNuvem" data-acao="vincular" title="${esc(t("cloud.linkTitle"))}"><img data-icon="ph:cloud" alt="" />${t("cloud.link")}</button>`
    : n > 0 ? `<button class="dock nuvem" id="btnNuvem" data-acao="atualizar" title="${esc(t("cloud.updateTitle"))}"><i class="pt"></i>${esc(rotulo)}</button>` : "";
  if (el.innerHTML === html) return;
  el.innerHTML = html; iconesEm(el);
  $("btnNuvem") && ($("btnNuvem").onclick = () => ($("btnNuvem").dataset.acao === "vincular" ? vincularNuvem() : atualizarNuvem()));
}
async function checarNuvem() {
  if (EU.nuvem || !EU.local || EU.previa || document.hidden) return;
  const r = await fetch("/api/nuvem/estado").then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (!r) return;
  if (geracaoVista === null) geracaoVista = r.geracao; else if (r.geracao !== geracaoVista) return location.reload(); // outra aba atualizou
  NUV = r; desenharNuvem();
}
async function vincularNuvem() {
  if (!confirm(t("cloud.linkConfirm"))) return;
  try { await post("/api/nuvem/vincular", {}); toast(t("cloud.linked")); await checarNuvem(); } catch (e) { toast(e.message); }
}
async function atualizarNuvem() {
  const b = $("btnNuvem"), n = NUV.atualizacoes, c = NUV.conflitos;
  if (!confirm(t("cloud.confirm", { n }) + (c ? "\n\n" + t("cloud.confirmConflicts", { n: c }) : ""))) return;
  b.disabled = true;
  try {
    const r = await post("/api/nuvem/atualizar", {});
    toast(t("cloud.done", { n: r.atualizadas + r.removidas }) + (r.conflitos ? " " + t("cloud.doneConflicts", { n: r.conflitos }) : ""));
    setTimeout(() => location.reload(), 1200);
  } catch (e) { b.disabled = false; toast(e.message); }
}
checarNuvem(); setInterval(checarNuvem, 30000); document.addEventListener("visibilitychange", () => !document.hidden && checarNuvem());

// ---------- topo ----------
const VISOES = [["constelacao", "orbit"], ["camadas", "target"], ["quadro", "kanban"], ["demandas", "list-checks"], ["design", "ph:palette"]] // Tempo e Direção moram no painel da esquerda (decks), ao lado do mapa.map(([id, ic]) => [id, ic, t(`view.${id}`)]);
function topo() {
  const atr = mapa.nos.filter((n) => n.tipo === "tarefa" && n.atrasada && emEscopo(n) && daMarca(n)).length;
  $("visoes").innerHTML = VISOES.map(([id, ic, nome]) => `<button data-v="${esc(id)}" value="${esc(id)}" aria-pressed="${esc(visao === id)}" title="${esc(nome)}"><img data-icon="${esc(ic)}" alt="" /><span>${esc(nome)}</span>${id === "demandas" && atr ? num("atr", atr, "span", "n atraso") : ""}</button>`).join("");
  $("visoes").querySelectorAll("button").forEach((b) => (b.onclick = () => trocarVisao(b.dataset.v)));
  const rev = mapa.nos.filter(precisaRevisar).length;
  $("direita").innerHTML = mapa.agencia
    ? EU.nuvem ? "" : (pode("sincronizar") ? `<button class="dock sync" id="btnSync" title="${t("top.syncTitle")}"><i></i>${t("top.sync", { d: fmtData(mapa.sincronizado) })} <img data-icon="refresh-cw" alt="" /></button>`
      : `<span class="dock sync so"><i></i>${t("top.sync", { d: fmtData(mapa.sincronizado) })}</span>`)
    : pode("capturar") ? `<button class="btn sec" id="btnTrazer" aria-label="${t("bring.title")}" title="${esc(t("bring.tip"))}"><img data-icon="ph:tray-arrow-down" alt="" /><span class="rot">${t("bring.title")}</span></button><button class="btn sec" id="btnRevisar" aria-label="${t("top.review")}"><img data-icon="refresh-cw" alt="" /><span class="rot">${t("top.review")}</span>${rev ? ` <span class="n">${esc(rev)}</span>` : ""}</button><button class="btn" id="btnCapturar" aria-label="${t("top.capture")}"><img data-icon="message-square-plus" data-cor="${esc(COR.bg)}" alt="" /><span class="rot">${t("top.capture")}</span></button>` : "";
  iconesEm($("visoes")); iconesEm($("direita"));
  $("btnRevisar") && ($("btnRevisar").onclick = abrirRevisar);
  $("btnTrazer") && ($("btnTrazer").onclick = () => fila.abrir());
  $("btnSync") && ($("btnSync").onclick = async () => {
    const b = $("btnSync"); b.classList.add("girando");
    try { const r = await post("/api/board/sincronizar", {}); atualizar(await fetch("/api/mapa/agencia").then((x) => x.json())); toast(t("top.synced", { t: r.tarefas, j: r.jobs })); }
    catch (e) { toast(e.codigo === "boardFora" ? t("top.syncDown", { d: fmtData(mapa.sincronizado) }) : e.message); b.classList.remove("girando"); }
  });
  $("btnCapturar") && ($("btnCapturar").onclick = () => abaCapturar("ia"));
  $("lenteDock").hidden = !mapa.agencia;
  rapido();
  if (mapa.agencia) {
    const time = mapa.nos.filter((n) => n.tipo === "pessoa" && n.time && !n.bot);
    const tarefasDe = (id) => mapa.nos.filter((t) => t.tipo === "tarefa" && t.resp === id).length;
    const op = (p) => ({ valor: p.pessoaId, rotulo: p.titulo, no: p, q: tarefasDe(p.pessoaId) || "" });
    const raiz = mapa.nos.find((n) => n.id === "agencia");
    const grupos = [
      { titulo: "", ops: [{ valor: "", rotulo: t("lens.wholeAgency"), no: raiz, q: mapa.nos.filter((t) => t.tipo === "tarefa").length }] },
      { titulo: t("lens.house"), ops: time.filter((p) => p.papel !== "freelancer" && p.papel !== "conta compartilhada").map(op) },
      { titulo: t("lens.freelancers"), ops: time.filter((p) => p.papel === "freelancer").map(op) },
      { titulo: t("lens.accounts"), ops: time.filter((p) => p.papel === "conta compartilhada").map(op) },
      { titulo: t("preview.group"), ops: EU.opcoesPrevia.map((o) => ({ valor: `como:${o.valor}`, rotulo: o.nome === o.cargo ? o.cargo : `${o.nome} · ${o.cargo}`, no: mapa.nos.find((n) => n.pessoaId === o.valor) })) },
    ].filter((g) => g.ops.length);
    const comoAgora = EU.previa?.como; /* a prévia vive num cookie; o ?como= sai da URL no primeiro redirect */ // na prévia, o seletor diz quem você está vendo
    if (comoAgora && !grupos.some((g) => g.ops.some((o) => o.valor === `como:${comoAgora}`)))
      grupos.push({ titulo: t("preview.group"), ops: [{ valor: `como:${comoAgora}`, rotulo: EU.nome && EU.nome !== EU.cargoNome ? EU.nome + " · " + EU.cargoNome : EU.cargoNome }] });
    seletor($("lente"), { grupos, valor: comoAgora ? `como:${comoAgora}` : lente, rotulo: t("lens.label"), aoMudar: (v) => { if (v.startsWith("como:")) return irPrevia(v.slice(5)); lente = v; ESC = escopo(); urlSet(); legenda(); rapido(); quadro(); fechar(); if (visao !== "quadro") setTimeout(() => enquadrar(700, 90, (n) => emEscopo(n) && visivel(n)), 80); } });
  }
}
function urlSet() { const u = new URLSearchParams(location.search); u.set("mapa", slug); visao !== "constelacao" ? u.set("visao", visao) : u.delete("visao"); abaLat !== "marcas" ? u.set("lado", abaLat) : u.delete("lado"); lente ? u.set("lente", lente) : u.delete("lente"); F.paraUrl(u); history.replaceState(null, "", "?" + u); }
const DECKS = new Set(["tempo", "direcao"]);
/** Tempo e Direção são leituras dos mesmos itens: abrem no painel da esquerda e o mapa fica (o "ir pra" da paleta e o ?visao= antigo caem aqui). */
function abrirDeck(v) { abaLat = v; const l = $("legenda"); if (l.classList.contains("fechada")) { l.classList.remove("fechada"); l.classList.add("aberta-mobile"); rotLeg(); } urlSet(); legenda(); }
function trocarVisao(v) { if (DECKS.has(v)) { abrirDeck(v); if (noGrafo()) return urlSet(); v = "constelacao"; } visao = v; urlSet(); topo(); $("quadro").classList.toggle("on", !noGrafo(v)); $("quadro").classList.toggle("lista", v === "demandas" || v === "tempo" || v === "direcao" || v === "design"); $("quadro").classList.toggle("design", v === "design"); barraFoco(); if (noGrafo(v)) { forcas(); setTimeout(() => enquadrar(700, 90, (n) => emEscopo(n)), 900); } filtrosVista(); quadro(); }
/** Filtros valem no mapa e nas Demandas (o menu e a barra do mapa somem nas outras visões, que só usam marca e busca). */
function filtrosVista() { $("fisicaDock").hidden = !noGrafo(); if (!noGrafo()) $("fisica").hidden = true; $("filtroDock").hidden = !(noGrafo() || visao === "demandas"); $("filtrosBarra").classList.toggle("fora", !noGrafo()); F.atualizar(); }
$("busca").oninput = (e) => F.aplicar({ q: e.target.value });

// ---------- quadro: organizar e operar ----------
// "quem decide" é texto livre ("visant", "pendente: cliente"): um slug de marca vira o nome dela
const quemNome = (q) => String(q).replace(/[a-z0-9-]+/g, (w) => (AG || mapa)?.nos.find((x) => x.raizMarca && x.marca === w)?.titulo || w);
function quadro() {
  if (visao === "demandas") return demandasLista();
  if (visao === "design") return designVista();
  if (DECKS.has(abaLat)) legenda(); // o deck aberto acompanha filtro, busca e dados novos
  if (visao !== "quadro") return;
  const vale = (n) => emEscopo(n) && daMarca(n) && casaTexto(n, F.f.q) /* camadas do grafo não valem aqui: na agência as decisões vêm desligadas e a coluna "esperando" ficava sempre vazia */;
  const T = (estado) => ({ tipo: "tarefa", id: "T", estado, titulo: "x" });
  // [chave, nome, exemplo do glifo, quem entra, tipos que a coluna recebe ao soltar]
  const tarefa = pode("moverTarefa") ? "tarefa" : "", decide = pode("capturar") ? "aberta decisao" : "";
  const cols = mapa.agencia ? [
    ["waiting", t("board.waiting"), ESTADOS[2].exemplo, (n) => n.tipo === "decisao" && n.status === "aberta", ""],
    ["approval", t("board.approval"), T("Em aprovação"), (n) => n.tipo === "tarefa" && n.estado === "Em aprovação", tarefa],
    ["production", t("board.production"), T("Em progresso"), (n) => n.tipo === "tarefa" && ["Em progresso", "Agendado"].includes(n.estado), tarefa],
    ["stopped", t("board.stopped"), T("Stand-by"), (n) => n.tipo === "tarefa" && n.estado === "Stand-by", ""], // o board não tem "parar": sai daqui, não entra
    ["jobs", t("board.jobsToStart"), { tipo: "projeto", job: true, titulo: "x" }, (n) => n.job, ""],
    ["lessons", t("board.lessons"), { tipo: "licao", status: "proposta", titulo: "x" }, (n) => n.tipo === "licao", ""],
  ] : [
    ["open", t("board.open"), ESTADOS[2].exemplo, (n) => n.status === "aberta", ""],
    ["taste", t("board.taste"), ESTADOS[1].exemplo, (n) => TIPOS[3].teste(n) && n.status !== "aberta", decide],
    ["source", t("board.source"), { tipo: "decisao", classe: "fonte", forca: "restricao", status: "vigente", titulo: "x" }, (n) => TIPOS[4].teste(n) && n.status !== "aberta", decide],
    ["pieces", t("board.pieces"), { tipo: "peca", titulo: t("type.peca.name"), status: "aprovada" }, TIPOS[5].teste, ""],
    ["brand", t("board.brand"), { tipo: "elemento", titulo: "x" }, TIPOS[2].teste, ""],
    ["refs", t("board.refs"), { tipo: "referencia", titulo: "x" }, TIPOS[6].teste, ""],
  ];
  const ordem = (a, b) => (b.atrasada ? 1 : 0) - (a.atrasada ? 1 : 0) || (a.prazo || a.quando || "").localeCompare(b.prazo || b.quando || "");
  $("quadro").innerHTML = "";
  const kb = document.createElement("visant-kanban");
  for (const [chave, nome, ex, teste, aceita] of cols) {
    const itens = ordemSalva(chave, mapa.nos.filter((n) => teste(n) && vale(n)).sort(ordem));
    const col = document.createElement("section"); col.className = "col";
    Object.assign(col.dataset, { col: chave, label: nome, accepts: aceita });
    col.innerHTML = `<div class="ct"></div><div class="cards" data-list></div>`;
    col.querySelector(".ct").append(glifoHTML(ex, 10)); col.querySelector(".ct").insertAdjacentHTML("beforeend", `${esc(nome)}<b>${itens.length}</b>`);
    for (const n of itens) {
      const c = document.createElement("button"); c.className = "card";
      Object.assign(c.dataset, { id: n.id, label: n.titulo, kind: n.tipo === "decisao" ? (n.status === "aberta" ? "aberta" : "decisao") : n.tipo });
      const chips = [];
      if (n.marca && mapa.agencia) { const m = chipMarca(n.marca); if (m) chips.push(m.html); }
      if (n.tipo === "licao") for (const s of n.marcas || []) { const m = chipMarca(s); if (m) chips.push(m.html); }
      if (n.tipo === "tarefa") { chips.push(`${cru(n.atrasada ? chipAtraso(n.prazo) : `<span class="chip">${esc(fmtData(n.prazo))}</span>`)}`); const p = mapa.nos.find((x) => x.id === `p:${n.resp}`); if (p) chips.push(`<span class="chip forte" data-marca="${esc(p.id)}">${esc(p.titulo)}</span>`); }
      if (precisaRevisar(n)) chips.push(`<span class="chip revisar">${t("chip.review")}</span>`);
      if (n.tipo === "decisao" && n.quem) chips.push(`<span class="chip">${esc(quemNome(n.quem))}</span>`);
      c.innerHTML = `${srcImg(n.img) ? `<img class="th fade" src="${srcImg(n.img)}" alt="" loading="lazy" decoding="async" />` : ""}<div class="cb"><div><div class="tt">${esc(n.titulo)}</div>${n.oque || n.texto ? `<div class="ln">${esc(n.oque || n.texto)}</div>` : ""}${chips.length ? `<div class="chips">${cru(chips.join(""))}</div>` : ""}</div></div>`;
      if (!n.img) c.querySelector(".cb").prepend(glifoHTML(n, 13));
      pintarChipsMarca(c);
      c.onclick = () => abrir(n);
      col.querySelector(".cards").append(c);
    }
    kb.append(col);
  }
  kb.textos = { voltou: t("board.sayBack"), posicao: t("board.sayPos"), moveu: t("board.sayMoved"), semColuna: t("board.sayNone") };
  kb.addEventListener("visant-move", (e) => soltouNoQuadro(e.detail, kb));
  kb.addEventListener("visant-refuse", ({ detail: d }) => toast(
    (d.kind === "tarefa" && !pode("moverTarefa")) || (/aberta|decisao/.test(d.kind) && !pode("capturar")) ? t("board.refuseRole")
    : d.to === "stopped" ? t("board.refuseStopped") : t("board.refuse", { col: d.label })));
  $("quadro").append(kb);
}

// ---------- design: moodboard vivo da marca (ui/design.mjs) ----------
// sugestões da biblioteca pra marca aberta (scripts/sugerir-refs.mjs): busca uma vez por mapa; dispensar fica neste navegador
const SUG = { slug: null, de: null, lista: [] };
const chaveDispensa = () => `atlas.sug.fora.${slug}`;
const dispensadas = () => { try { return new Set(JSON.parse(localStorage.getItem(chaveDispensa()) || "[]")); } catch { return new Set(); } };
function sugestoesVisiveis() {
  if (mapa.agencia || SUG.slug !== slug) return [];
  const fora = dispensadas(), ja = new Set(mapa.nos.map((n) => n.img).filter(Boolean));
  return SUG.lista.filter((x) => !fora.has(x.id) && !ja.has(x.img));
}
async function buscarSugestoes() {
  if (mapa.agencia || SUG.slug === slug) return;
  SUG.slug = slug; SUG.lista = [];
  try { const r = await fetch(`/api/mapa/${encodeURIComponent(slug)}/sugestoes?n=36`); if (!r.ok) return; const d = await r.json(); SUG.de = d.de; SUG.lista = d.sugestoes || []; }
  catch { return; }
  if (visao === "design" && SUG.lista.length) designVista();
}
async function levarSugestao(id) {
  const x = SUG.lista.find((s) => s.id === id); if (!x) return;
  try { await post(`/api/mapa/${encodeURIComponent(slug)}/referencia`, { de: SUG.de, id, motivos: x.motivos }); await recarregar(null); toast(t("img.toBrandDone", { x: mapa.marca || slug })); }
  catch (e) { toast(e.message || t("img.toBrandFail")); designVista(); }
}
function dispensarSugestao(id) {
  const f = dispensadas(); f.add(id); try { localStorage.setItem(chaveDispensa(), JSON.stringify([...f])); } catch {}
  designVista();
}
function designVista() {
  buscarSugestoes();
  let el = $("quadro").querySelector(":scope > .dzRaiz");
  if (!el) { $("quadro").innerHTML = ""; el = document.createElement("div"); el.className = "dzRaiz"; $("quadro").append(el); }
  const rolagem = $("quadro").scrollTop;
  desenharDesign(el, {
    mapa, t, esc, cru, srcImg, corCss, toast, iconesEm, abrir, pode: pode("capturar"),
    imagens: () => mapa.nos.filter((n) => srcImg(n.img) && !n.raiz && !n.raizMarca && emEscopo(n) && daMarca(n) && casaTexto(n, F.f.q)),
    tipoNome: (n) => (n.tipo === "nota" ? t(`note.sub.${n.sub || "ideia"}`) : tipoDe(n)?.nome || n.tipo),
    lerImagens: pode("capturar") ? lerImagensIA : null,
    criarConceito, ligarConceito,
    sugestoes: sugestoesVisiveis(), levarSugestao, dispensarSugestao, mini: noTamanho,
  });
  $("quadro").scrollTop = rolagem;
}
/** Conceito = nota do tipo conceito ligada às imagens que o sustentam. Nasce com desfazer. */
async function criarConceito(titulo, ids) {
  try {
    const r = await post(urlNota(), { titulo, corpo: "", sub: "conceito", liga: ids });
    await recarregar(null);
    toast(t("design.created", { x: titulo }), acaoNotas({ arqs: [arqDe(r.no)] }, true));
  } catch (e) { toast(e.message); }
}
/** Põe (add) ou tira (rem) imagens de um conceito; o desfazer volta a lista de antes. */
async function ligarConceito(x, add, rem) {
  const antes = mapa.arestas.filter((a) => a.de === x.id && a.tipo === "anota").map((a) => a.para);
  add = add.filter((id) => !antes.includes(id));
  if (!add.length && !rem.length) return toast(t("design.already", { x: x.titulo }));
  const depois = [...new Set([...antes, ...add])].filter((id) => !rem.includes(id));
  const gravar = (liga) => post(urlNota(x.arquivo), { liga }, "PATCH").then(() => recarregar(null));
  try {
    await gravar(depois);
    toast(rem.length ? t("design.removed", { x: x.titulo }) : t("design.added", { n: add.length, x: x.titulo }), { rotulo: t("colab.undo"), desfaz: true, fazer: () => gravar(antes), refazer: () => gravar(depois) });
  } catch (e) { toast(e.message); }
}

// ---------- quadro: o que cada gesto faz ----------
// Ordem dentro da coluna = prioridade pessoal, guardada neste navegador (não vai pro board nem pro mapa).
const chaveOrdem = (col) => `atlas:ordem:${slug}:${col}`;
function ordemSalva(col, itens) {
  let ids; try { ids = JSON.parse(localStorage.getItem(chaveOrdem(col)) || "[]"); } catch { ids = []; }
  const pos = new Map(ids.map((id, i) => [id, i]));
  return itens.map((n, i) => [n, i]).sort((a, b) => (pos.get(a[0].id) ?? -1) - (pos.get(b[0].id) ?? -1) || a[1] - b[1]).map(([n]) => n); // novo entra no topo
}
const cardsDa = (kb, col) => [...kb.querySelectorAll(`[data-col="${CSS.escape(col)}"] [data-list] > [data-id]`)];
function recontar(kb) { for (const c of kb.querySelectorAll("[data-col]")) c.querySelector(".ct b").textContent = cardsDa(kb, c.dataset.col).length; }
const STATUS_BOARD = { approval: "review", production: "doing" };
const STATUS_DE = { "Em aprovação": "review", "Em progresso": "doing", Agendado: "scheduled" };

async function soltouNoQuadro(d, kb) {
  const guardar = (col) => localStorage.setItem(chaveOrdem(col), JSON.stringify(cardsDa(kb, col).map((c) => c.dataset.id)));
  recontar(kb);
  if (d.from === d.to) return guardar(d.to);
  d.valeu = () => { guardar(d.to); guardar(d.from); }; // a ordem só grava quando o servidor aceitou a mudança; se voltar, nada muda
  const n = mapa.nos.find((x) => x.id === d.id), nomeCol = kb.querySelector(`[data-col="${CSS.escape(d.to)}"]`).dataset.label;
  if (!n) return d.revert();
  if (n.tipo === "tarefa") return moverTarefa(n, d, kb, nomeCol);
  if (n.tipo === "decisao" && n.status === "aberta") return responderNoQuadro(n, d, kb);
  if (n.tipo === "decisao") return reclassificar(n, d, kb, nomeCol);
}

// O quadro é redesenhado a cada atualização: devolve o foco ao card que estava na mão (teclado não perde o lugar).
const focarCard = (id) => requestAnimationFrame(() => document.querySelector(`#quadro [data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: false }));

// Tarefa: muda o status no board na hora (otimista); se o board recusar, o card volta.
async function moverTarefa(n, d, kb, nomeCol) {
  const antes = n.estado, para = STATUS_BOARD[d.to];
  n.estado = { review: "Em aprovação", doing: "Em progresso" }[para];
  try {
    await post(`/api/board/tarefa/${encodeURIComponent(n.id)}/estado`, { para });
    d.valeu();
    const volta = STATUS_DE[antes];
    const depois = n.estado;
    toast(t("board.movedTo", { id: n.id, col: nomeCol }), volta && { rotulo: t("board.undo"), desfaz: true, fazer: async () => {
      try { await post(`/api/board/tarefa/${encodeURIComponent(n.id)}/estado`, { para: volta }); n.estado = antes; quadro(); } catch (e) { toast(e.message); }
    }, refazer: async () => { await post(`/api/board/tarefa/${encodeURIComponent(n.id)}/estado`, { para }); n.estado = depois; quadro(); } });
  } catch (e) {
    n.estado = antes; d.revert(); recontar(kb); focarCard(n.id);
    toast(e.codigo === "boardFora" ? t("board.moveDown") : e.message);
  }
}

// Decisão em aberto solta em Gosto ou Fonte: pergunta a resposta ali mesmo, embaixo do card.
function responderNoQuadro(n, d, kb) {
  kb.querySelector(".respQ")?.cancelar?.();
  const f = document.createElement("form"); f.className = "respQ"; f.dataset.fixo = "";
  f.innerHTML = `<label for="rq">${t("board.answerQ")}</label><textarea id="rq" rows="3" placeholder="${t("panel.answerPh")}"></textarea>
    <div class="linha"><button type="button" class="btn sec" data-x>${t("board.cancel")}</button><button class="btn">${t("panel.decided")}</button></div>`;
  d.item.after(f);
  const cancelar = () => { f.remove(); d.revert(); recontar(kb); d.item.focus(); };
  f.cancelar = cancelar;
  f.querySelector("[data-x]").onclick = cancelar;
  const ta = f.querySelector("textarea");
  ta.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelar(); } /* o Esc é do formulário, não fecha o painel */ else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = ta.value.trim(); if (!v) return ta.focus();
    f.querySelectorAll("button, textarea").forEach((x) => (x.disabled = true));
    try {
      const r = await post(`/api/mapa/${slug}/no/${n.id}`, { status: "vigente", resposta: v, decididaEm: hoje, classe: d.to === "source" ? "fonte" : "gosto" }, "PATCH");
      d.valeu(); atualizar(r.mapa); focarCard(n.id); toast(t("toast.recorded"));
    } catch (err) { toast(err.message); f.querySelectorAll("button, textarea").forEach((x) => (x.disabled = false)); }
  };
  ta.focus();
}

// ---------- tarefa editável no painel: estado, prazo e responsável vão pro board (que leva pro Linear); nunca o Linear direto ----------
const ESTADOS_BOARD = [["review", "Em aprovação"], ["doing", "Em progresso"], ["scheduled", "Agendado"], ["done", "Concluído"]];
let MEMBROS = null; // [{ id, nome, pessoa }] do board, pedido uma vez quando um painel de tarefa abre
const membros = () => (MEMBROS ||= fetch("/api/board/membros", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { membros: [] })).then((d) => d.membros || []).catch(() => { MEMBROS = null; return []; }));
function chipsTarefaEditaveis(no) {
  const p = mapa.nos.find((x) => x.id === `p:${no.resp}`);
  const estados = ESTADOS_BOARD.some(([, nome]) => nome === no.estado) ? ESTADOS_BOARD : [[null, no.estado], ...ESTADOS_BOARD];
  const opt = estados.map(([v, nome]) => `<option value="${esc(v || "")}"${nome === no.estado ? " selected" : ""}${v ? "" : " disabled"}>${esc(rot("taskState", nome))}</option>`).join("");
  const prazo = no.prazo ? (no.atrasada ? t("task.dueLate", { d: fmtData(no.prazo) }) : t("task.due", { d: fmtData(no.prazo) })) : t("task.noDue");
  return `<span class="tEdita">`
    + `<label class="chip forte edita" title="${esc(t("task.edit.state"))}"><i style="background:${cru(ESTADO_TAREFA[no.estado] || COR.muted)}"></i><select data-t-estado aria-label="${esc(t("task.edit.state"))}">${cru(opt)}</select></label>`
    + `<label class="chip edita${no.atrasada ? " atrasada g2" : ""}${no.prazo ? "" : " semValor"}" title="${esc(t("task.edit.due"))}"><span>${esc(prazo)}</span><input type="date" data-t-prazo value="${esc(no.prazo || "")}" aria-label="${esc(t("task.edit.due"))}"></label>`
    + `<label class="chip forte edita${p ? "" : " semValor"}" title="${esc(t("task.edit.resp"))}"><select data-t-resp aria-label="${esc(t("task.edit.resp"))}"><option value="" selected>${esc(p?.titulo || t("task.noResp"))}</option></select></label>`
    + `</span>`;
}
function ligarTarefaEditavel(no) {
  const cx = $("pCorpo").querySelector(".tEdita"); if (!cx || no.tipo !== "tarefa") return;
  const id = encodeURIComponent(no.id), url = (f) => `/api/board/tarefa/${id}/${f}`;
  // uma mudança: grava, recarrega, toast com desfazer (o Ctrl+Z anda na mesma pilha)
  const mudar = async (fazer, desfazer, msg) => {
    cx.classList.add("salvando");
    try { await fazer(); await recarregar(no.id); toast(msg, desfazer && { rotulo: t("colab.undo"), desfaz: true, fazer: async () => { await desfazer(); await recarregar(no.id); }, refazer: async () => { await fazer(); await recarregar(no.id); } }); }
    catch (e) { toast(e.codigo === "boardFora" ? t("task.boardDown", { x: e.message }) : e.message); await recarregar(no.id); }
  };
  const est = cx.querySelector("[data-t-estado]");
  est.onchange = () => { const para = est.value, volta = STATUS_DE[no.estado], nome = ESTADOS_BOARD.find(([v]) => v === para)[1];
    mudar(() => post(url("estado"), { para }), volta && (() => post(url("estado"), { para: volta })), t("task.changed", { id: no.id, x: rot("taskState", nome) })); };
  const pz = cx.querySelector("[data-t-prazo]");
  pz.closest("label").onclick = (e) => { if (e.target !== pz) { e.preventDefault(); try { pz.showPicker(); } catch { pz.focus(); } } };
  pz.onchange = () => { const novo = pz.value || null, antes = no.prazo || null; if (novo === antes) return;
    mudar(() => post(url("editar"), { prazo: novo }), () => post(url("editar"), { prazo: antes }), t("task.changed", { id: no.id, x: novo ? t("task.due", { d: fmtData(novo) }) : t("task.noDue") })); };
  const rs = cx.querySelector("[data-t-resp]");
  membros().then((ms) => {
    if (!ms.length || !rs.isConnected) return;
    const atual = ms.find((m) => m.pessoa && m.pessoa === no.resp);
    rs.innerHTML = `<option value="">${esc(t("task.noResp"))}</option>` + ms.map((m) => `<option value="${esc(m.id)}"${m === atual ? " selected" : ""}>${esc(m.nome)}</option>`).join("");
    if (!atual && no.resp) rs.insertAdjacentHTML("afterbegin", `<option value="" disabled selected>${esc(mapa.nos.find((x) => x.id === "p:" + no.resp)?.titulo || no.resp)}</option>`);
    rs.onchange = () => { const novo = rs.value || null, antes = atual?.id || null, nome = ms.find((m) => m.id === novo)?.nome || t("task.noResp");
      mudar(() => post(url("editar"), { resp: novo }), (antes || !no.resp) ? () => post(url("editar"), { resp: antes }) : null, t("task.changed", { id: no.id, x: nome })); };
  });
}
// Decisão vigente entre Gosto e Fonte: troca a classe, com desfazer.
async function reclassificar(n, d, kb, nomeCol) {
  const antes = n.classe || "gosto", classe = d.to === "source" ? "fonte" : "gosto";
  try {
    const r = await post(`/api/mapa/${slug}/no/${n.id}`, { classe }, "PATCH"); d.valeu(); atualizar(r.mapa); focarCard(n.id);
    toast(t("board.movedTo", { id: n.titulo, col: nomeCol }), { rotulo: t("board.undo"), desfaz: true, fazer: async () => { const r2 = await post(`/api/mapa/${slug}/no/${n.id}`, { classe: antes }, "PATCH"); atualizar(r2.mapa); },
      refazer: async () => { const r2 = await post(`/api/mapa/${slug}/no/${n.id}`, { classe }, "PATCH"); atualizar(r2.mapa); } });
  } catch (e) { d.revert(); recontar(kb); toast(e.message); }
}

// ---------- demandas: tudo que está em produção, agrupado e ordenado como você pedir ----------
// Os chips de cima são atalhos do mesmo modelo (estado + prazo): marcar um escreve o filtro, e o filtro vira chip na barra também.
const FILTROS_DEM = [["todas", t("dem.all"), { estado: [], prazo: [] }], ["atrasadas", t("dem.late"), { estado: [], prazo: ["atrasadas"] }], ["aprovacao", t("dem.approval"), { estado: ["Em aprovação"], prazo: [] }], ["producao", t("dem.production"), { estado: ["Em progresso", "Agendado"], prazo: [] }], ["parado", t("dem.stopped"), { estado: ["Stand-by"], prazo: [] }]];
const mesmoPreset = (p) => ["estado", "prazo"].every((d) => p[d].length === F.f[d].length && p[d].every((v) => F.f[d].includes(v)));
let dem = null; // as peças nascem uma vez; mudar o filtro só atualiza por dentro (o polegar do segmented desliza em vez de a barra renascer)
function demandasLista() {
  if (!AG) return aguardarAG($("quadro"), 8); // no mapa de uma marca o agrupamento usa os selos da agência
  const todas = tarefasDoEscopo(), lista = todas.filter((n) => passa(n, F.f, CTX));
  if (!dem || !dem.box.isConnected) {
    const box = document.createElement("div"); box.className = "dem";
    const cab = document.createElement("div"); cab.className = "demTopo";
    const fil = document.createElement("visant-segmented"); fil.className = "filtros"; fil.setAttribute("aria-label", t("dem.filters"));
    for (const [id, , p] of FILTROS_DEM) { const b = document.createElement("button"); b.value = id; b.onclick = () => F.aplicar(p); fil.append(b); }
    const vista = document.createElement("div"); vista.className = "demVista";
    const barra = document.createElement("div"), corpo = document.createElement("div"); corpo.className = "demCorpo";
    cab.append(fil, vista); box.append(cab, barra, corpo); F.barra(barra);
    dem = { box, fil, vista, corpo, mostrada: "" };
  }
  /* o segmented põe o próprio polegar como 1º filho: por isso querySelectorAll */ FILTROS_DEM.forEach(([id, nome, p], i) => { const b = dem.fil.querySelectorAll("button")[i]; b.setAttribute("aria-pressed", mesmoPreset(p)); b.innerHTML = `${esc(nome)} ${num(`dem:${id}`, quantos(todas, mesclar(F.f, p), CTX))}`; });
  if (!dem.box.isConnected) { $("quadro").innerHTML = ""; $("quadro").append(dem.box); } // o segmented mede os botões ao entrar: eles já chegam com texto
  const chaveVista = `${F.vista.agrupar}|${F.vista.ordenar}`;
  if (dem.mostrada !== chaveVista) { // agrupar e ordenar: o mesmo seletor do "Ver como", um por escolha
    dem.mostrada = chaveVista; dem.vista.replaceChildren();
    for (const [chave, opcoes, rotulo] of [["agrupar", AGRUPAR, "dem.group"], ["ordenar", ORDENAR, "dem.sort"]]) {
      const w = document.createElement("div"), s = document.createElement("div"), l = document.createElement("span"); w.className = "demSel"; s.className = "sel fim"; l.textContent = t(rotulo);
      w.append(l, s); dem.vista.append(w);
      seletor(s, { grupos: [{ titulo: "", ops: opcoes.map((v) => ({ valor: v, rotulo: t(`${rotulo}.${v}`) })) }], valor: F.vista[chave], rotulo: t(rotulo), semGlifoNoGatilho: true,
        aoMudar: (v) => { dem.mostrada = `${chave === "agrupar" ? v : F.vista.agrupar}|${chave === "ordenar" ? v : F.vista.ordenar}`; F.aplicar({ [chave]: v }); } });
    }
  }
  demandasCorpo(dem.corpo, lista); iconesEm(dem.corpo); iconesEm(dem.vista); surgir($("quadro"));
}
function demandasCorpo(box, lista) {
  box.innerHTML = "";
  if (!lista.length) return box.insertAdjacentHTML("beforeend", `<p class="vazio">${t("dem.empty")}</p>`);
  const por = F.vista.agrupar;
  const grupos = agruparDem(lista, por, { ordenar: F.vista.ordenar, hoje: HOJE, nomeMarca: (s) => rotularFiltro("marca", s).rotulo, loc: LANG });
  for (const { chave: s, nos: itens } of grupos) {
    const sec = document.createElement("section"); sec.className = "grupo";
    if (por !== "nenhum") {
      const h = document.createElement("h3"), raiz = por === "marca" && (AG.nos.find((x) => x.marca === s && x.raizMarca) || AG.nos.find((x) => x.id === "agencia"));
      const nome = por === "marca" ? (s === "_" ? t("dem.internal") : raiz.titulo) : por === "estado" ? (s === "_" ? t("dem.noState") : rot("taskState", s))
        : por === "resp" ? (s === "_" ? t("dem.noOwner") : itens[0].respNome || s) : t(s === "depois" ? "dem.later" : `filter.prazo.${s}`);
      if (raiz) h.append(glifoHTML(raiz, 15)); else if (por === "resp" && s !== "_") h.append(glifoHTML({ tipo: "pessoa", titulo: nome, foto: itens[0].respFoto }, 15));
      h.insertAdjacentHTML("beforeend", `${esc(nome)} <b>${itens.length}</b>${por === "marca" && mapa.agencia && raiz && !raiz.semMapa && s !== "_" ? `<a class="mini" href="?mapa=${esc(qMapa(s))}"><img data-icon="map" alt="" />${t("dem.brandMap")}</a>` : ""}`);
      sec.append(h);
    }
    for (const n of itens) {
      const ligada = mapa.arestas.find((a) => a.de === n.id && a.tipo === "executa"), dec = ligada && mapa.nos.find((x) => x.id === ligada.para);
      const r = document.createElement("div"); r.className = "linhaD"; r.setAttribute("role", "button"); r.tabIndex = 0; r.dataset.no = n.id;
      r.append(glifoHTML(n, 13));
      r.insertAdjacentHTML("beforeend", `<div><div class="tt">${esc(n.titulo)}</div><div class="sub">${esc(n.id)}${por !== "marca" && n.marcaNome ? ` · ${esc(n.marcaNome)}` : ""}${dec ? ` · ${t("dem.executes", { x: esc(dec.titulo) })}` : ""}</div></div>
        <span class="chip est"><i style="background:${cru(ESTADO_TAREFA[n.estado] || COR.muted)}"></i>${esc(rot("taskState", n.estado))}</span>
        ${cru(n.atrasada ? chipAtraso(n.prazo) : `<span class="chip">${esc(fmtData(n.prazo))}</span>`)}
        <span class="av"></span><a href="${hrefLink(n.url)}" target="_blank" rel="noopener" title="${t("common.openLinear")}" aria-label="${t("common.openLinear")}"><img data-icon="linear" alt="" /></a>`);
      if (n.respNome) { r.querySelector(".av").append(glifoHTML({ tipo: "pessoa", titulo: n.respNome, foto: n.respFoto }, 11)); r.querySelector(".av").insertAdjacentHTML("beforeend", esc(n.respNome)); }
      r.querySelector("a").onclick = (e) => e.stopPropagation();
      r.onclick = () => abrir(n); r.onkeydown = (e) => e.key === "Enter" && abrir(n);
      sec.append(r);
    }
    box.append(sec);
  }
}

// ---------- foco: só a vizinhança de um nó ----------
// Marca, agência e projeto ligam quase tudo: entram na vizinhança, mas não espalham o foco (senão 2 passos = o mapa inteiro).
const noGrafo = (v = visao) => v === "constelacao" || v === "camadas";
let focoNo = null, focoPassos = 1, focoViz = null;
const ehHub = (n) => !!n && (n.raiz || n.raizMarca || n.tipo === "projeto");
function vizinhanca(id, passos) {
  const por = new Map(mapa.nos.map((n) => [n.id, n])), viz = new Set([id]);
  let borda = [id];
  for (let i = 0; i < passos; i++) {
    const prox = [];
    for (const b of borda) {
      if (b !== id && ehHub(por.get(b))) continue;
      for (const a of mapa.arestas) { const o = a.de === b ? a.para : a.para === b ? a.de : null; if (o && !viz.has(o) && por.has(o)) { viz.add(o); prox.push(o); } }
    }
    borda = prox;
  }
  return viz;
}
function focar(id, passos = focoPassos) {
  focoNo = id; focoPassos = passos; focoViz = vizinhanca(id, passos);
  reaplicar(); barraFoco(); $("pFoco").setAttribute("aria-pressed", String(selecionado?.id === id));
  setTimeout(() => enquadrar(600, 120, (n) => focoViz?.has(n.id)), 60);
}
function sairFoco() {
  if (!focoNo) return;
  focoNo = null; focoViz = null; reaplicar(); barraFoco(); $("pFoco").setAttribute("aria-pressed", "false");
  if (noGrafo()) setTimeout(() => enquadrar(600, 110, (n) => emEscopo(n) && visivel(n)), 60);
}
function barraFoco() {
  let b = $("focoBarra");
  if (!focoNo || !noGrafo()) { if (b) b.hidden = true; return; }
  if (!b) {
    b = document.createElement("div"); b.id = "focoBarra"; b.className = "dock"; b.setAttribute("role", "status");
    b.innerHTML = `<img data-icon="ph:crosshair-simple" alt="" /><span class="rot">${t("focus.label")}</span><span class="tt"></span>
      <visant-segmented aria-label="${t("focus.depth")}"><button value="1">${t("focus.step1")}</button><button value="2">${t("focus.step2")}</button></visant-segmented>
      <button class="mini" id="saiFoco" title="Esc">${t("focus.exit")}</button>`;
    document.body.append(b); iconesEm(b);
    b.querySelectorAll("visant-segmented button").forEach((x) => (x.onclick = () => focoNo && focar(focoNo, Number(x.value))));
    $("saiFoco").onclick = sairFoco;
  }
  b.hidden = false;
  b.querySelector(".tt").textContent = mapa.nos.find((x) => x.id === focoNo)?.titulo || "";
  b.querySelectorAll("visant-segmented button").forEach((x) => x.setAttribute("aria-pressed", String(Number(x.value) === focoPassos)));
}

// ---------- linha do tempo: as decisões em ordem, com o que mudou ----------
let filtroTempo = "todas";
const dataLonga = (d) => new Date(d + "T12:00").toLocaleDateString(LANG, { day: "numeric", month: "long", year: "numeric" });
function haQuanto(d) {
  const dias = Math.round((Date.now() - new Date(d + "T12:00")) / 864e5), rt = new Intl.RelativeTimeFormat(LANG, { numeric: "auto" });
  return Math.abs(dias) < 45 ? rt.format(-dias, "day") : Math.abs(dias) < 540 ? rt.format(-Math.round(dias / 30), "month") : rt.format(-Math.round(dias / 365), "year");
}
// no deck, a linha conversa com o mapa: passar o mouse acende o item lá, clicar leva a câmera e abre o painel
function ligarAoMapa(el, n) {
  el.onmouseenter = () => { if (!noGrafo()) return; hover = G.graphData().nodes.find((x) => x.id === n.id) || null; acordar(); };
  el.onmouseleave = () => { hover = null; acordar(); };
  const ir = () => { const g = G.graphData().nodes.find((x) => x.id === n.id); g && noGrafo() && alfa(g) > 0 ? irPara(n.id) : abrir(n); }; // escondido no mapa (tipo desligado): só abre, a câmera não vai pro vazio
  el.onclick = ir; el.onkeydown = (e) => e.key === "Enter" && e.target === el && ir();
}
function tempoLista(dest = $("quadro")) {
  const virou = new Map(), substitui = new Map();
  for (const a of mapa.arestas) if (a.tipo === "substitui") { virou.set(a.para, a.de); substitui.set(a.de, a.para); }
  const base = mapa.nos.filter((n) => n.tipo === "decisao" && n.quando && emEscopo(n) && daMarca(n) && casaTexto(n, F.f.q));
  const testes = { todas: () => true, vigentes: (n) => n.status === "vigente", abertas: (n) => n.status === "aberta", mudancas: (n) => virou.has(n.id) || substitui.has(n.id) };
  const box = document.createElement("div"); box.className = "dem tempo";
  const fil = document.createElement("visant-segmented"); fil.className = "filtros"; fil.setAttribute("aria-label", t("time.filters"));
  const corpo = document.createElement("div");
  const ctx = { base, testes, virou, substitui };
  for (const id of Object.keys(testes)) {
    const b = document.createElement("button"); b.value = id; b.setAttribute("aria-pressed", filtroTempo === id); b.innerHTML = `${t(`time.${id}`)} ${num(`tempo:${id}`, base.filter(testes[id]).length)}`;
    b.onclick = () => { if (filtroTempo === id) return; filtroTempo = id; for (const x of fil.querySelectorAll("button")) x.setAttribute("aria-pressed", x.value === id); tempoCorpo(corpo, ctx); iconesEm(corpo); surgir(corpo); };
    fil.append(b);
  }
  box.append(fil, corpo); tempoCorpo(corpo, ctx);
  box.__irPara = (id) => { // a troca aponta pra uma decisão que o filtro pode estar escondendo: volta pra "todas" antes
    if (!corpo.querySelector(`[data-id="${CSS.escape(id)}"]`)) fil.querySelector('button[value="todas"]').click();
    const el = corpo.querySelector(`[data-id="${CSS.escape(id)}"]`); if (!el) return;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.classList.remove("pisca"); void el.offsetWidth; el.classList.add("pisca"); el.focus({ preventScroll: true });
  };
  dest.innerHTML = ""; dest.append(box); iconesEm(dest); surgir(dest);
}
function tempoCorpo(box, { base, testes, virou, substitui }) {
  box.innerHTML = "";
  const itens = base.filter(testes[filtroTempo]).sort((a, b) => b.quando.localeCompare(a.quando) || a.titulo.localeCompare(b.titulo));
  if (!itens.length) return box.insertAdjacentHTML("beforeend", `<p class="vazio">${t("time.empty")}</p>`);
  const por = new Map(mapa.nos.map((n) => [n.id, n])), dias = new Map();
  for (const n of itens) (dias.get(n.quando) || dias.set(n.quando, []).get(n.quando)).push(n);
  const troca = (alvo, ic, rotulo) => `<button class="troca" data-ir="${esc(alvo.id)}"><img data-icon="${esc(ic)}" alt="" /><span><em>${esc(rotulo)}</em> ${esc(alvo.titulo)}</span></button>`;
  for (const [d, lista] of dias) {
    const sec = document.createElement("section"); sec.className = "dia";
    sec.innerHTML = `<h3>${esc(dataLonga(d))} <small>${esc(haQuanto(d))} · ${lista.length}</small></h3>`;
    for (const n of lista) {
      const r = document.createElement("div"); r.className = "linhaT" + (virou.has(n.id) ? " velha" : ""); r.setAttribute("role", "button"); r.tabIndex = 0; r.dataset.id = n.id;
      r.append(glifoHTML(n, 13));
      const nova = por.get(virou.get(n.id)), velha = por.get(substitui.get(n.id));
      const marca = mapa.agencia && (AG || mapa).nos.find((x) => x.raizMarca && x.marca === n.marca);
      r.insertAdjacentHTML("beforeend", `<div><div class="tt">${esc(n.titulo)}</div>${n.oque ? `<div class="sub">${esc(n.oque)}</div>` : ""}</div><span class="av"></span>
        ${nova || velha ? `<div class="trocas">${nova ? cru(troca(nova, "ph:arrow-bend-down-right", t("time.became"))) : ""}${velha ? cru(troca(velha, "ph:arrow-bend-up-left", t("time.replaces"))) : ""}</div>` : ""}`);
      const av = r.querySelector(".av");
      if (marca) { av.append(glifoHTML(marca, 11)); av.title = marca.titulo; } // na agência o nome se repetia em toda linha: fica o selo, o nome no title
      else if (n.quem) av.textContent = quemNome(n.quem);
      r.querySelectorAll(".troca").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); b.closest(".tempo").__irPara(b.dataset.ir); }));
      ligarAoMapa(r, n);
      sec.append(r);
    }
    box.append(sec);
  }
}

// ---------- direção de arte: a árvore da marca por eixo (ui/direcao.mjs), com as sugestões esperando aceite ----------
let sugerindo = null; // eixo pedindo sugestão agora ("*" = todos)
/** Cartão de marca no deck: logo, nome, a paleta como faixa e até 3 peças da identidade como miniatura. */
function cartaoMarca(n) {
  const daqui = mapa.nos.filter((x) => x.marca === n.marca && !x.raizMarca);
  const thumbs = daqui.filter((x) => srcImg(x.img)).sort((a, b) => (b.tipo === "peca") - (a.tipo === "peca")).slice(0, 3);
  const dec = daqui.filter((x) => x.tipo === "decisao").length;
  const logo = `<span class="lg" data-glifo="${esc(n.id)}"></span>`; // o mesmo selo da marca no mapa (logo com o fundo certo)
  const cores = (n.coresMarca || []).slice(0, 6).map((c) => `<i style="background:${corCss(c)}"></i>`).join("");
  return `<a class="cMarca" href="?mapa=${esc(qMapa(n.marca))}&lado=direcao">
    <div class="topo">${cru(logo)}<div><b>${esc(n.titulo)}</b><small>${esc(t("dir.decisions", { n: dec }))}</small></div><img class="seta" data-icon="ph:caret-right" alt="" /></div>
    ${cores ? `<div class="pal">${cru(cores)}</div>` : ""}
    ${thumbs.length ? `<div class="th">${thumbs.map((x) => `<img src="${srcImg(x.img)}" alt="${esc(x.titulo)}" loading="lazy" />`).join("")}</div>` : ""}
  </a>`;
}
function direcaoLista(dest = $("quadro")) {
  const box = document.createElement("div"); box.className = "dem direcao";
  const fim = () => { dest.innerHTML = ""; dest.append(box); iconesEm(dest); surgir(dest); };
  if (mapa.agencia) { // a direção é de cada marca: na agência, a porta pra cada uma
    const marcas = mapa.nos.filter((n) => n.raizMarca);
    const peso = (n) => mapa.nos.filter((x) => x.marca === n.marca && x.tipo === "decisao").length;
    marcas.sort((a, b) => peso(b) - peso(a) || a.titulo.localeCompare(b.titulo)); // quem tem direção escrita vem primeiro
    box.innerHTML = `<p class="dica">${t("dir.pickBrand")}</p><div class="dMarcas">${cru(marcas.map(cartaoMarca).join(""))}</div>`;
    const por = new Map(marcas.map((n) => [n.id, n]));
    for (const el of box.querySelectorAll("[data-glifo]")) el.append(glifoHTML(por.get(el.dataset.glifo), 28));
    return fim();
  }
  const a = arvore(mapa), escreve = pode("capturar");
  const bate = (n) => casaTexto(n, F.f.q);
  const btnSug = (eixo, rot) => escreve ? `<button class="${eixo === "*" ? "btn" : "mais"}" data-sug="${esc(eixo)}" ${sugerindo ? "disabled" : ""} title="${esc(rot)}"><img data-icon="ph:sparkle" alt=""${eixo === "*" ? ` data-cor="${esc(COR.bg)}"` : ""} />${eixo === "*" || sugerindo === eixo ? `<span>${sugerindo === eixo ? t("dir.thinking") : esc(rot)}</span>` : ""}</button>` : "";
  box.innerHTML = `<div class="dRaiz"><div><h2>${esc(a.conceito.titulo)}</h2>${a.conceito.texto ? `<p>${esc(a.conceito.texto)}</p>` : ""}</div>${cru(btnSug("*", t("dir.suggest")))}</div>`;
  const tronco = document.createElement("div"); tronco.className = "tronco";
  if (!a.ramos.length) tronco.innerHTML = `<p class="vazio">${t("dir.empty")}</p>`;
  const por = new Map(mapa.nos.map((n) => [n.id, n]));
  for (const r of a.ramos) {
    const folhas = [
      ...r.regras.filter(bate).map((n) => [n, "regra"]), ...r.vigentes.filter(bate).map((n) => [n, "vale"]),
      ...r.abertas.filter(bate).map((n) => [n, "aberta"]), ...r.referencias.filter(bate).map((n) => [n, "ref"]),
    ];
    const sugs = r.sugestoes.filter(bate);
    if (F.f.q && !folhas.length && !sugs.length) continue;
    const sec = document.createElement("section"); sec.className = "ramo"; sec.dataset.eixo = r.id;
    const total = r.regras.length + r.vigentes.length + r.abertas.length + r.referencias.length;
    sec.innerHTML = `<h3><img data-icon="${esc(r.icone)}" alt="" />${t(`dir.axis.${r.id}`)} <small>${esc(total)}</small>${cru(btnSug(r.id, t("dir.suggestAxis", { x: t(`dir.axis.${r.id}`) })))}</h3>`;
    const grade = document.createElement("div"); grade.className = "folhas";
    for (const [n, k] of folhas) {
      const el = document.createElement("div"); el.className = `folha k-${k}`; el.setAttribute("role", "button"); el.tabIndex = 0; el.dataset.id = n.id;
      el.append(glifoHTML(n, 13));
      const tag = { regra: t("dir.rule"), aberta: t("dir.open"), ref: t("dir.ref") }[k];
      el.insertAdjacentHTML("beforeend", `<div><div class="tt">${esc(n.titulo)}</div>${n.oque || n.texto ? `<div class="sub">${esc(n.oque || n.texto)}</div>` : ""}${tag ? `<span class="tag">${esc(tag)}</span>` : ""}</div>`);
      ligarAoMapa(el, n);
      grade.append(el);
    }
    for (const s of sugs) {
      const el = document.createElement("div"); el.className = "folha k-sug"; el.dataset.pid = s.pid;
      const base = s.base.map((id) => por.get(id)).filter(Boolean);
      el.innerHTML = `<img data-icon="ph:sparkle" alt="" /><div><div class="tt">${esc(s.titulo)}</div>${s.oque ? `<div class="sub">${esc(s.oque)}</div>` : ""}${s.porque ? `<p class="pq">${esc(s.porque)}</p>` : ""}
        ${base.length ? `<div class="base"><em>${t("dir.from")}</em>${base.map((b) => `<button class="troca" data-ir="${esc(b.id)}"><span>${esc(b.titulo)}</span></button>`).join("")}</div>` : ""}
        ${escreve ? `<div class="linha"><button class="btn" data-ok>${t("dir.accept")}</button><button class="btn sec" data-no>${t("dir.discard")}</button></div>` : ""}</div>`;
      el.querySelectorAll("[data-ir]").forEach((b) => (b.onclick = () => abrir(por.get(b.dataset.ir))));
      const decide = (metodo) => async () => {
        el.querySelectorAll("button").forEach((b) => (b.disabled = true));
        try { const r2 = await post(`/api/mapa/${slug}/pendente/${s.pid}`, {}, metodo); toast(t(metodo === "POST" ? "dir.accepted" : "dir.discarded")); atualizar(r2.mapa); }
        catch (e) { toast(e.message); el.querySelectorAll("button").forEach((b) => (b.disabled = false)); }
      };
      if (escreve) { el.querySelector("[data-ok]").onclick = decide("POST"); el.querySelector("[data-no]").onclick = decide("DELETE"); }
      grade.append(el);
    }
    if (sugerindo === r.id || (sugerindo === "*" && !sugs.length)) grade.insertAdjacentHTML("beforeend", `<div class="folha k-sug esperando" aria-hidden="true"><span class="skeleton"></span></div>`);
    sec.append(grade);
    const extra = [];
    if (r.trocadas.length) extra.push(`<div class="dExtra"><em>${t("dir.replaced")}</em>${r.trocadas.map(({ no, virou }) => `<button class="troca" data-ir="${esc(no.id)}"><span><s>${esc(no.titulo)}</s>${virou ? ` ${t("time.became")} ${esc(virou.titulo)}` : ""}</span></button>`).join("")}</div>`);
    if (r.pecas.length) extra.push(`<div class="dExtra"><em>${t("dir.appliedIn")}</em>${r.pecas.map((p) => `<button class="troca" data-ir="${esc(p.id)}"><span>${esc(p.titulo)}</span></button>`).join("")}</div>`);
    if (extra.length) { sec.insertAdjacentHTML("beforeend", extra.join("")); sec.querySelectorAll(".dExtra [data-ir]").forEach((b) => (b.onclick = () => abrir(por.get(b.dataset.ir)))); }
    tronco.append(sec);
  }
  if (a.lacunas.length && !F.f.q) tronco.insertAdjacentHTML("beforeend", `<section class="ramo lacunas"><h3><img data-icon="ph:circle-dashed" alt="" />${t("dir.noDirection")}</h3><div class="dExtra">${cru(a.lacunas.map((id) => escreve ? `<button class="troca" data-sug="${esc(id)}" ${sugerindo ? "disabled" : ""}><img data-icon="ph:plus" alt="" /><span>${sugerindo === id ? t("dir.thinking") : t(`dir.axis.${id}`)}</span></button>` : `<span class="troca"><span>${t(`dir.axis.${id}`)}</span></span>`).join(""))}</div></section>`);
  box.append(tronco);
  box.querySelectorAll("[data-sug]").forEach((b) => (b.onclick = () => pedirSugestao(b.dataset.sug)));
  fim();
}
async function pedirSugestao(eixo) {
  if (sugerindo) return;
  sugerindo = eixo; quadro();
  try {
    const r = await post(`/api/mapa/${slug}/sugerir`, eixo === "*" ? {} : { eixo });
    sugerindo = null; if (!r.novas.length) toast(t("dir.none")); atualizar(r.mapa);
  } catch (e) { sugerindo = null; quadro(); e.codigo === "semIA" ? toast(t("dir.noAI", { marca: mapa.marca })) : erroIA(e); }
}

// ---------- ficha do cliente (vem do board no sync) ----------
const dinheiro = (v) => (typeof v !== "number" || !Number.isFinite(v) ? "" : v.toLocaleString(LANG, { style: "currency", currency: "BRL", maximumFractionDigits: 0 }));
const ICONE_LINK = { board: "board", linear: "linear", figma: "figma", drive: "drive", proposta: "file-text" };
const ROTULO_LINK = { board: "Board", linear: "Linear", figma: "Figma", drive: "Drive", proposta: t("file.proposalLabel") };
const FAIXA = Object.fromEntries(["ate_5k", "5k_10k", "10k_20k", "20k_50k", "acima_50k"].map((k) => [k, t(`range.${k}`)]));
const linkMini = (l) => `<a class="mini" href="${hrefLink(l.url)}" target="_blank" rel="noopener" title="${esc(l.rotulo)}"><img data-icon="${esc(ICONE_LINK[l.tipo] || "external-link")}" alt="" /><span>${esc(l.tipo === "board" ? "Board" : l.rotulo)}</span></a>`;
const filtroChip = (tipo, valor, txt, cls = "") => `<span class="chip ${esc(cls)}" data-tipo="${esc(tipo)}" data-valor="${esc(valor)}" title="${esc(t("file.seeAllWith", { x: txt }))}">${esc(txt)}</span>`;
function fichaHTML(f, equipe = [], oculta = []) {
  const fora = new Set(oculta || []), tirar = (item) => (pode("capturar") ? `<button type="button" class="tirar" data-tirar="${esc(item)}" title="${esc(t("colab.removeCell"))}" aria-label="${esc(t("colab.removeCell"))}"><img data-icon="ph:x" alt="" /></button>` : "");
  f = { ...f, deals: (f.deals || []).filter((d) => !fora.has(`deal:${d.id}`)), contratos: (f.contratos || []).filter((j) => !fora.has(`contrato:${j.id}`)), propostas: (f.propostas || []).filter((p) => !fora.has(`proposta:${p.id || p.versao}`)), pecas: (f.pecas || []).filter((p) => !fora.has(`peca:${p.url}`)), links: (f.links || []).filter((l) => !fora.has(`link:${l.url}`)) };
  const sec = (titulo, n, corpo, ic) => (corpo ? `<section class="sec" data-rail="${esc(ic)}" data-rotulo="${esc(titulo)}" data-n="${esc(n ?? "")}"><h3>${esc(titulo)}${n != null ? ` <b>${esc(n)}</b>` : ""}</h3>${cru(corpo)}</section>` : "");
  const topo = [];
  for (const id of equipe) { const p = mapa.nos.find((x) => x.id === `p:${id}`); if (p) topo.push(`<span class="chip pessoa" data-ir="${esc(p.id)}" title="${esc(t("file.team"))}">${esc(p.titulo)}</span>`); } // integrantes: clicar abre a pessoa
  if (f.status) topo.push(`<span class="chip forte">${esc(f.status === "active" ? t("file.active") : f.status)}</span>`);
  if (f.area) topo.push(filtroChip("area", f.area, f.area));
  for (const c of f.categorias || []) topo.push(filtroChip("categoria", c, c, "cat"));
  for (const a of f.aliases || []) topo.push(`<span class="chip" title="${t("file.alsoAs")}">${esc(a)}</span>`);
  const deals = (f.deals || []).map((d) => {
    const ch = [`<span class="chip ${d.tipoEtapa === "won" ? "ganho" : d.tipoEtapa === "lost" ? "perdido" : "ativo"}">${esc(d.etapa || t("file.noStage"))}</span>`];
    if (dinheiro(d.valor)) ch.push(`<span class="chip forte">${dinheiro(d.valor)}</span>`); else if (d.faixa) ch.push(`<span class="chip">${esc(FAIXA[d.faixa] || d.faixa)}</span>`);
    if (d.tipoEtapa === "active" && d.chance != null) ch.push(`<span class="chip">${t("file.chance", { n: esc(d.chance) })}</span>`);
    if (d.origem) ch.push(filtroChip("origem", d.origem, t("file.via", { x: d.origem })));
    if (d.contato) ch.push(`<span class="chip">${esc(d.contato)}${d.decisor ? t("file.decides") : ""}</span>`);
    if (d.criado) ch.push(`<span class="chip">${t("file.since", { d: fmtData(d.criado) })}</span>`);
    return `<div class="reg">${cru(tirar("deal:" + d.id))}<div class="tt">${esc(d.nome)}</div><div class="chips">${cru(ch.join(""))}</div>${d.proximo ? `<div class="prox">${t("file.next", { x: esc(d.proximo) })}${d.proximoEm ? ` · ${fmtData(d.proximoEm)}` : ""}</div>` : ""}</div>`;
  }).join("");
  const contratos = (f.contratos || []).map((j) => {
    const no = mapa.nos.find((x) => x.id === `job-${j.id.slice(0, 8)}`);
    const ch = [`<span class="chip ${["Iniciar", "Doing", "Aprovar"].includes(j.status) ? "ativo" : "forte"}">${esc(j.status || t("file.noStatus"))}</span>`];
    if (j.tipo) ch.push(filtroChip("categoria", j.tipo, j.tipo, "cat"));
    if (j.horas) ch.push(`<span class="chip">${t("file.hours", { n: esc(j.horas) })}</span>`);
    if (j.inicio) ch.push(`<span class="chip">${fmtData(j.inicio)}${j.fim ? ` → ${fmtData(j.fim)}` : ""}</span>`);
    if (j.pgto) ch.push(`<span class="chip ${/pend/i.test(j.pgto) ? "atrasada" : ""}">${t("file.payment", { x: esc(j.pgto.toLowerCase()) })}</span>`);
    const lk = [j.figma && `<a href="${hrefLink(j.figma)}" target="_blank" rel="noopener" title="Figma"><img data-icon="figma" alt="Figma" /></a>`, j.link && `<a href="${hrefLink(j.link)}" target="_blank" rel="noopener" title="${t("file.file")}"><img data-icon="${/drive\.google|docs\.google/.test(j.link) ? "drive" : "folder"}" alt="${t("file.file")}" /></a>`].filter(Boolean).join("");
    return `<div class="reg"${no ? ` data-ir="${esc(no.id)}" title="${t("file.seeOnMap")}"` : ""}>${cru(tirar("contrato:" + j.id))}<div class="tt">${esc(j.titulo)}${cru(lk)}</div><div class="chips">${cru(ch.join(""))}</div></div>`;
  }).join("");
  const props = (f.propostas || []).map((p) => `<div class="reg"><div class="tt">${t("file.proposal", { v: esc(p.versao) })}${p.link ? `<a href="${hrefLink(p.link)}" target="_blank" rel="noopener"><img data-icon="external-link" alt="${t("common.open")}" /></a>` : ""}</div><div class="chips">${dinheiro(p.valor) ? `<span class="chip forte">${dinheiro(p.valor)}</span>` : ""}<span class="chip">${t("file.opens", { n: esc(p.aberturas) })}</span><span class="chip ${p.respondeu ? "ganho" : ""}">${p.respondeu ? t("file.replied") : t("file.noReply")}</span>${p.valida ? `<span class="chip">${t("file.validUntil", { d: fmtData(p.valida) })}</span>` : ""}</div></div>`).join("");
  const pecas = (f.pecas || []).map((p) => `<a class="lig" href="${hrefLink(p.url)}" target="_blank" rel="noopener"><img data-icon="figma" alt="" style="width:14px" /><span><em>${esc(p.formato || t("file.piece"))} · ${fmtData(p.em)}</em>${esc(p.nome)}</span></a>`).join("");
  const kv = [[t("file.onBoardAs"), f.nome], [t("file.folder"), f.drive]].filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const linksTopo = f.links?.length ? `<div class="links linksTopo" aria-label="${esc(t("file.links"))}">${cru(f.links.map((l) => `<span class="miniCx">${cru(linkMini(l) + tirar("link:" + l.url))}</span>`).join(""))}</div>` : ""; // Drive, Figma, Linear…: sempre à mão, sob o logo
  return `<div class="ficha">${cru(linksTopo)}${topo.length ? `<div class="chips">${cru(topo.join(""))}</div>` : ""}`
    + sec(t("file.commercial"), f.deals?.length || null, deals, "handshake")
    + sec(t("file.contracts"), f.contratos?.length || null, contratos, "file-pen-line")
    + sec(t("file.proposals"), f.propostas?.length || null, props, "file-text")
    + sec(t("file.delivered"), f.pecas?.length || null, pecas, "shapes")
    + (kv ? `<dl class="kv">${cru(kv)}</dl>` : "") + `</div>`;
}
/** Chip de categoria/área/origem: lista os outros clientes com o mesmo valor (só na agência). */
function clientesCom(tipo, valor) {
  const casa = (f) => tipo === "area" ? f.area === valor : tipo === "origem" ? (f.deals || []).some((d) => d.origem === valor) : (f.categorias || []).includes(valor);
  return mapa.nos.filter((n) => n.raizMarca && n.ficha && casa(n.ficha));
}

// ---------- painel ----------
/** O que a leitura da imagem achou: as cores da peça e as tags por eixo; tag clicada vira busca no mapa. */
const EIXOS_IMG = ["estilo", "categoria", "material", "clima", "tecnica"];
const editaImg = (no) => !!no.img && !mapa.agencia && pode("capturar");
function imagemHTML(no) {
  const cores = (no.imgCores || []).map((c) => `<button class="cor" data-cor-img="${esc(c)}" style="background:${corCss(c)}" title="${esc(c)}"></button>`).join("");
  const ed = editaImg(no), tira = (k, x) => (ed ? `<button class="tira" data-tira="${esc(k)}|${esc(x)}" title="${esc(t("img.tagRemove", { x }))}" aria-label="${esc(t("img.tagRemove", { x }))}">×</button>` : "");
  const eixos = Object.entries(no.imgTags || {}).filter(([, v]) => v?.length).map(([k, v]) => `<div class="eixo"><dt>${esc(t(`img.tag.${k}`))}</dt><dd>${v.map((x) => `<span class="chipTag"><button class="chip tg" data-tag="${esc(x)}">${esc(x)}</button>${cru(tira(k, x))}</span>`).join("")}</dd></div>`).join("");
  // ações rápidas da imagem: a IA lê (ou relê), tag à mão, e — numa biblioteca — levar a referência pra uma marca
  const marcas = no.tipo === "referencia" ? (lista || []).filter((x) => x.slug !== slug && x.slug !== "agencia") : [];
  const acoes = ed ? `<div class="imgAcoes">
    <button class="btn sec mini" data-ler-img>${esc(t(no.imgTags ? "img.reread" : "img.readOne"))}</button>
    <button class="btn sec mini" data-nova-tag aria-expanded="false">${esc(t("img.tagAdd"))}</button>
    ${marcas.length ? `<label class="levar"><span>${esc(t("img.toBrand"))}</span><select data-levar><option value="">${esc(t("img.toBrandPick"))}</option>${marcas.map((x) => `<option value="${esc(x.slug)}">${esc(x.marca || x.slug)}</option>`).join("")}</select></label>` : ""}
    <form class="novaTag" hidden><select name="eixo">${EIXOS_IMG.map((k) => `<option value="${esc(k)}">${esc(t(`img.tag.${k}`))}</option>`).join("")}</select><input name="tag" maxlength="40" placeholder="${esc(t("img.tagPlaceholder"))}" autocomplete="off" /><button class="btn mini">${esc(t("img.tagSave"))}</button></form>
  </div>` : "";
  return `<div class="imgLida">${cores ? `<div class="paleta">${cru(cores)}</div>` : ""}${no.imgDescricao ? `<p class="desc">${esc(no.imgDescricao)}</p>` : ""}${eixos ? `<dl>${cru(eixos)}</dl>` : ""}${cru(acoes)}</div>`;
}
/** Liga as ações rápidas do painel da imagem (imagemHTML). */
function ligarAcoesImg(raiz, no) {
  const q = (s) => raiz.querySelector(s), tagsAgora = () => ({ ...(mapa.nos.find((x) => x.id === no.id)?.imgTags || {}) });
  const gravarTags = async (tags) => {
    try { const r = await post(`/api/mapa/${encodeURIComponent(slug)}/imagem`, { img: no.img, tags }, "PATCH"); for (const x of mapa.nos) if (x.img === no.img) x.imgTags = r.tags; abrir(no); }
    catch { toast(t("img.tagFail")); }
  };
  q("[data-ler-img]")?.addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = t("img.readingOne");
    const r = await fetch(`/api/mapa/${encodeURIComponent(slug)}/imagens/ler`, { method: "POST", body: JSON.stringify({ img: no.img, forcar: !!no.imgTags }) }).catch(() => null);
    if (!r?.ok) { b.disabled = false; b.textContent = t(no.imgTags ? "img.reread" : "img.readOne"); return toast(t(r?.status === 402 ? "img.noCredits" : r?.status === 401 ? (EU.nuvem ? "img.needLogin" : "img.needClaude") : r?.status === 424 ? "img.needClaude" : "img.fail")); }
    await recarregar(); const novo = mapa.nos.find((x) => x.id === no.id); if (novo) abrir(novo); toast(t("img.readDone"));
  });
  q("[data-nova-tag]")?.addEventListener("click", (e) => { const f = q(".novaTag"); f.hidden = !f.hidden; e.currentTarget.setAttribute("aria-expanded", String(!f.hidden)); if (!f.hidden) f.tag.focus(); });
  q(".novaTag")?.addEventListener("submit", (e) => {
    e.preventDefault(); const f = e.currentTarget, v = f.tag.value.trim().toLowerCase(); if (!v) return;
    const tags = tagsAgora(); tags[f.eixo.value] = [...(tags[f.eixo.value] || []), v]; gravarTags(tags);
  });
  raiz.querySelectorAll("[data-tira]").forEach((b) => b.addEventListener("click", () => {
    const [k, x] = b.dataset.tira.split("|"), tags = tagsAgora(); tags[k] = (tags[k] || []).filter((y) => y !== x); gravarTags(tags);
  }));
  q("[data-levar]")?.addEventListener("change", async (e) => {
    const sel = e.currentTarget, para = sel.value; if (!para) return; sel.value = "";
    try { await post(`/api/mapa/${encodeURIComponent(para)}/referencia`, { de: slug, id: no.id }); const nome = lista.find((x) => x.slug === para)?.marca || para; toast(t("img.toBrandDone", { x: nome }), { rotulo: t("img.toBrandOpen"), fazer: () => (location.href = `/?mapa=${encodeURIComponent(para)}&no=${encodeURIComponent(no.id)}`) }); }
    catch { toast(t("img.toBrandFail")); }
  });
}
/** Ler as imagens do mapa: paleta local + tags pela IA da Visant, na conta de quem pede. */
async function lerImagensIA() {
  toast(t("img.reading"));
  const r = await fetch(`/api/mapa/${encodeURIComponent(slug)}/imagens/ler`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const d = await r.json().catch(() => ({}));
  if (r.status === 424) return toast(t("img.needClaude"));
  if (r.status === 401) return toast(t(EU.nuvem ? "img.needLogin" : "img.needClaude"));
  if (r.status === 402) return toast(t("img.noCredits"));
  if (!r.ok) return toast(t("img.fail"));
  toast(t("img.done", { n: d.lidas, x: d.faltam })); recarregar();
}
/**
 * Soltar arquivo no mapa (arrastar ou colar): PDF vira fonte + citações, imagem vira nota com a imagem.
 * Solto em cima de um nó, a nota nasce ligada a ele. Um arquivo por vez, na ordem.
 */
async function soltarArquivos(arquivos, liga) {
  const lista = [...arquivos].filter((f) => /\.(pdf|jpe?g|png|webp|gif)$/i.test(f.name) || /^image\//.test(f.type));
  if (!lista.length) return toast(t("drop.only"));
  let ultimo, msg; const criados = [];
  for (const f of lista) {
    const nome = f.name && f.name !== "image.png" ? f.name : `colado ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "h")}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`;
    const pdf = /\.pdf$/i.test(nome);
    toast(t(pdf ? "drop.readingPdf" : "drop.saving", { nome }), pdf ? 600000 : undefined);
    const r = await fetch(`/api/mapa/${encodeURIComponent(slug)}/soltar`, { method: "POST", headers: { "x-arquivo": encodeURIComponent(nome), ...(liga ? { "x-liga": liga } : {}), "content-type": f.type || "application/octet-stream" }, body: f });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(r.status === 413 ? t("drop.tooBig") : d.erro || t("drop.fail")); continue; }
    ultimo = d.nos?.[0]; criados.push(...(d.nos || []));
    msg = pdf ? (d.erro ? t(d.erro === "semCreditos" ? "img.noCredits" : d.erro === "semSessao" ? (EU.nuvem ? "img.needLogin" : "img.needClaude") : d.erro === "semClaude" ? "img.needClaude" : "drop.pdfNoRead") : t("drop.pdfDone", { n: d.nos.length - 1 }))
      : t(d.tags ? "drop.imgRead" : "drop.imgDone");
    toast(msg);
  }
  await recarregar();
  if (ultimo) irPara(ultimo);
  if (criados.length) toast(msg, acaoNotas({ arqs: criados.map(arqDe).filter(Boolean) }, true)); // o resultado ganha o desfazer (tira as notas que o arquivo criou)
}
const campo = (t, v) => (v ? `<dl class="campo">${t ? `<dt>${esc(t)}</dt>` : ""}<dd>${esc(v)}</dd></dl>` : "");
function abrir(n) {
  selecionado = G.graphData().nodes.find((x) => x.id === n.id) || n;
  $("pFoco").hidden = !noGrafo(); $("pFoco").setAttribute("aria-pressed", String(focoNo === n.id));
  const no = mapa.nos.find((x) => x.id === n.id);
  glifoEm($("pGlifo"), no);
  $("pTipo").textContent = rotuloTipo(no) + (no.marcaNome && mapa.agencia && !no.raizMarca ? ` · ${no.marcaNome}` : "");
  let h = `<h2>${esc(no.titulo)}</h2>`;
  if (srcImg(no.img)) { const im = imgs[no.id]; h += `<img class="img fade" src="${srcImg(no.img)}" alt="" decoding="async"${pronta(im) ? ` style="aspect-ratio:${esc(im.naturalWidth)}/${esc(im.naturalHeight)}"` : ""} />`; }
  else if (srcImg(logoDe(no))) h += `<img class="img logo fade" src="${srcImg(logoDe(no))}" alt="${esc(t("panel.logo", { x: no.titulo }))}" decoding="async" />`;
  if (no.ficha) h += fichaHTML(no.ficha, no.equipe, no.nota?.fichaOculta);
  if (no.imgTags || no.imgCores || editaImg(no)) h += imagemHTML(no);
  if (Array.isArray(no.cores)) h += `<div class="swatches">${no.cores.map((c) => `<span style="background:${corCss(c)}" title="${esc(c)}"></span>`).join("")}</div>`;
  const chips = [];
  if (no.tipo === "decisao") {
    chips.push(`<span class="chip ${no.status === "aberta" ? "aberta" : "forte"}">${esc(rot("status", no.status))}</span>`);
    chips.push(`<span class="chip">${t(no.forca === "restricao" ? "force.restricao" : "force.preferencia")}</span>`, `<span class="chip">${t(no.alcance === "projeto" ? "scope.projeto" : "scope.marca")}</span>`);
    if (precisaRevisar(no)) chips.push(`<span class="chip revisar">${t("chip.review")}</span>`);
  }
  if (no.tipo === "tarefa" && pode("moverTarefa")) chips.push(chipsTarefaEditaveis(no)); // quem move tarefa edita estado, prazo e responsável aqui mesmo (vai pro board)
  else if (no.tipo === "tarefa") { const p = mapa.nos.find((x) => x.id === `p:${no.resp}`); chips.push(`<span class="chip forte">${esc(rot("taskState", no.estado))}</span>`, (no.atrasada ? chipAtraso(no.prazo, true) : `<span class="chip">${esc(t("task.due", { d: fmtData(no.prazo) }))}</span>`)); if (p) chips.push(`<span class="chip forte" data-marca="${esc(p.id)}">${esc(p.titulo)}</span>`); }
  if (no.tipo === "licao") { chips.push(`<span class="chip ${no.status === "proposta" ? "aberta" : "forte"}">${esc(rot("status", no.status))}</span>`); for (const s of no.marcas || []) { const m = chipMarca(s); if (m) chips.push(m.html); } }
  if (no.tipo === "peca" && no.status) chips.push(`<span class="chip ${no.status === "finalista" ? "forte" : ""}">${esc(rot("status", no.status))}</span>`);
  if (no.marca && mapa.agencia && !no.raizMarca && no.tipo !== "licao") { const m = chipMarca(no.marca); if (m) chips.unshift(m.html); }
  // pessoa: o papel vira selo e as marcas em que ela está entram como chips (o resumo não fica só com "dono")
  const deP = no.tipo === "pessoa" ? mapa.arestas.filter((a) => a.de === no.id).map((a) => ({ a, o: mapa.nos.find((x) => x.id === a.para) })).filter((x) => x.o && emEscopo(x.o)) : [];
  if (no.tipo === "pessoa") {
    if (no.texto || no.papel) chips.push(`<span class="chip">${esc(no.papel || no.texto)}</span>`);
    for (const { o } of deP.filter((x) => x.a.tipo === "equipe" && x.o.raizMarca)) chips.push(`<span class="chip forte" data-marca="${esc(o.id)}" data-ir="${esc(o.id)}">${esc(o.titulo)}</span>`);
  }
  if (chips.length) h += `<div class="chips">${cru(chips.join(""))}</div>`;
  if (no.tipo === "pessoa") { // as demandas dela, a mais urgente primeiro: atrasada, depois o prazo mais perto
    const ts = deP.filter((x) => x.o.tipo === "tarefa").map((x) => x.o).sort((a, b) => (b.atrasada ? 1 : 0) - (a.atrasada ? 1 : 0) || String(a.prazo || "9").localeCompare(String(b.prazo || "9")));
    if (ts.length) {
      const atr = ts.filter((x) => x.atrasada).length;
      h += `<div class="sec demP"><h3>${t("person.tasks")} <b>${ts.length}</b>${atr ? ` <span class="chip atrasada g2">${esc(t("person.late", { n: atr }))}</span>` : ""}</h3>${cru(ts.slice(0, 6).map((x) => `<button class="lig${x.atrasada ? " late" : ""}" data-ir="${esc(x.id)}"><span><em>${esc(rot("taskState", x.estado))}${x.marcaNome ? ` · ${esc(x.marcaNome)}` : ""}${x.prazo ? ` · ${esc(fmtData(x.prazo))}` : ""}</em>${esc(x.titulo)}</span></button>`).join(""))}${ts.length > 6 ? `<p class="mais">${esc(t("person.more", { n: ts.length - 6 }))}</p>` : ""}</div>`;
    }
  }

  if (no.tipo === "decisao") h += campo(t("field.what"), no.oque) + campo(t("field.why"), no.porque || t("field.noReason")) + campo(t("field.answer"), no.resposta) + campo(t("field.who"), no.quem) + campo(t("field.when"), fmtData(no.quando)) + campo(t("field.lastReview"), fmtData(no.revisadaEm));
  else if (no.tipo !== "tarefa" && no.tipo !== "pessoa" && no.tipo !== "nota" && !(no.semMapa && no.ficha)) h += campo("", no.texto);
  if (no.fonte) h += `<dl class="campo"><dt>${t("field.source")}</dt><dd class="fonte"><span>${esc(no.fonte)}${no.trecho ? ` · ${esc(no.trecho)}` : ""}</span>${no.fonte.includes("·") || mapa.agencia || !EU.local ? "" : `<button class="mini" id="abrirFonte"><img data-icon="folder-open" alt="" />${t("common.openLower")}</button>`}</dd></dl>`;

  const acoes = [];
  if (hrefLink(no.url)) acoes.push(`<a class="mini" href="${hrefLink(no.url)}" target="_blank" rel="noopener"><img data-icon="linear" alt="" />${t("common.openLinear")}</a>`);
  const abreMarca = no.raizMarca && !no.semMapa && mapa.agencia; // os dois botões levavam ao mesmo mapa: fica um
  if (no.origem && !abreMarca) acoes.push(`<a class="mini" href="?mapa=${esc(qMapa(no.origem.slug))}&no=${esc(qMapa(no.origem.id))}"><img data-icon="map" alt="" />${t("panel.openBrandMap")}</a>`);
  if (abreMarca) acoes.push(`<a class="mini" href="?mapa=${esc(qMapa(no.marca))}"><img data-icon="map" alt="" />${t("panel.openMapOf", { x: esc(no.titulo) })}</a>`);
  if (acoes.length) h += `<div class="chips">${cru(acoes.join(""))}</div>`;

  if (!mapa.agencia && no.tipo === "decisao" && no.status === "aberta" && pode("capturar"))
    { const exec = mapa.arestas.filter((a) => a.para === no.id && a.tipo === "executa").map((a) => a.de).filter((id) => /^[A-Z]{2,}-\d+$/.test(id));
      h += `<div class="bloco" data-rail="pen-line" data-rotulo="${t("panel.recordAnswer")}"><h3>${t("panel.recordAnswer")}</h3><textarea id="resp" rows="3" placeholder="${t("panel.answerPh")}"></textarea>${exec.length && pode("comentarLinear") ? `<label class="marcar"><input type="checkbox" id="comentar" checked /> ${t("panel.commentOn", { ids: esc(exec.join(", ")) })}</label>` : ""}<div class="linha"><button class="btn" id="bResp">${t("panel.decided")}</button></div></div>`; }
  else if (!mapa.agencia && no.tipo === "decisao" && no.status === "vigente" && pode("capturar"))
    h += `<div class="bloco" data-rail="pen-line" data-rotulo="${t("panel.stillValidQ")}"><h3>${t("panel.stillValidQ")}</h3><div class="linha"><button class="btn" id="bVale">${t("panel.stillValid")}</button><button class="btn sec" id="bMudou">${t("panel.changed")}</button></div><div id="subst" hidden><textarea id="sOque" rows="2" placeholder="${t("panel.nowPh")}"></textarea><textarea id="sPorque" rows="2" placeholder="${t("panel.whyChangedPh")}"></textarea><button class="btn" id="bSubst">${t("panel.replace")}</button></div></div>`;
  if (no.tipo === "licao" && no.status === "proposta" && !lente && pode("aprovarLicao"))
    h += `<div class="bloco" data-rail="pen-line" data-rotulo="${t("panel.approveLesson")}"><h3>${t("panel.approveQ")}</h3><div class="linha"><button class="btn" id="bAprovar">${t("panel.approveLesson")}</button><button class="btn sec" id="bDescartar">${t("common.discard")}</button></div></div>`;

  if (no.tipo === "marca" && !mapa.agencia) h += diretrizesHTML();
  const ligs = mapa.arestas.filter((a) => a.de === no.id || a.para === no.id).map((a) => ({ a, outro: mapa.nos.find((x) => x.id === (a.de === no.id ? a.para : a.de)) })).filter((x) => x.outro && emEscopo(x.outro));
  if (ligs.length) h += `<div class="ligacoes sec" data-rail="git-fork" data-rotulo="${t("panel.links")}" data-n="${ligs.length}"><h3>${t("panel.links")} <b>${ligs.length}</b></h3><div class="segL" id="segL"></div><div id="ligs"></div></div>`;
  $("pCorpo").innerHTML = `<div data-rail="info" data-rotulo="${t("panel.summary")}">${cru(h)}</div>`;
  $("pCorpo").querySelectorAll("[data-tag]").forEach((b) => (b.onclick = () => { $("busca").value = b.dataset.tag; F.aplicar({ q: b.dataset.tag }); toast(t("img.searching", { x: b.dataset.tag })); }));
  ligarAcoesImg($("pCorpo"), no);
  $("pCorpo").querySelectorAll("[data-cor-img]").forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.corImg); toast(t("acao.copiado")); } catch {} }));
  // o resumo é o primeiro bloco do corpo; as seções que estavam dentro dele sobem a irmãs pra rolagem achar cada uma
  const resumo = $("pCorpo").firstElementChild; for (const el of [...resumo.querySelectorAll(":scope > [data-rail], :scope > .ficha > [data-rail]")]) $("pCorpo").append(el);
  if (no.tipo === "nota") resumo.append(painelNota(no, ctxNota(no)));
  pintarChipsMarca($("pCorpo"));
  const grupos = Object.groupBy ? Object.groupBy(ligs, (x) => x.a.tipo) : ligs.reduce((g, x) => ((g[x.a.tipo] ||= []).push(x), g), {});
  const tiposLig = Object.keys(grupos);
  if (tiposLig.length > 1) {
    const seg = $("segL"); let atual = "";
    const pintar = () => { seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.t === atual))); $("ligs").querySelectorAll(".lig").forEach((x) => (x.hidden = !!atual && x.dataset.t !== atual)); };
    seg.innerHTML = [["", t("common.all"), ligs.length], ...tiposLig.map((tl) => [tl, rot("link", tl), grupos[tl].length])].map(([t, r, q]) => `<button data-t="${esc(t)}">${esc(r)}<b>${esc(q)}</b></button>`).join("");
    seg.onclick = (e) => { const b = e.target.closest("button"); if (b) { atual = b.dataset.t; pintar(); } };
    queueMicrotask(pintar);
  }
  for (const [tipo, lista] of Object.entries(grupos)) for (const { a, outro } of lista) {
    const b = document.createElement("button"); b.className = "lig"; b.dataset.t = tipo;
    b.append(glifoHTML(outro, 12)); b.insertAdjacentHTML("beforeend", `<span><em>${esc(rot("link", a.tipo))}${outro.marcaNome && mapa.agencia && !outro.raizMarca ? ` · ${esc(outro.marcaNome)}` : ""}</em>${esc(outro.titulo)}</span>`);
    b.onclick = () => irPara(outro.id); $("ligs").append(b);
  }
  for (const el of $("pCorpo").querySelectorAll("[data-ir]")) {
    el.onclick = (e) => { if (!e.target.closest("a")) irPara(el.dataset.ir); };
    if (!el.matches("button, a")) { el.tabIndex = 0; el.setAttribute("role", "link"); el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); irPara(el.dataset.ir); } }; } // chip que leva a algum lugar também é alcançável no teclado
  }
  for (const el of $("pCorpo").querySelectorAll(".ficha [data-tipo]")) el.onclick = () => {
    const outros = clientesCom(el.dataset.tipo, el.dataset.valor).filter((n) => n.id !== no.id);
    $("pCorpo").querySelector(".mesmos")?.remove(); const alvo = el.closest(".chips");
    alvo.insertAdjacentHTML("afterend", `<div class="mesmos sec" style="margin:8px 0"><h3>${t("file.alsoCount", { x: esc(el.textContent) })} <b>${outros.length}</b></h3><div class="chips">${outros.length ? outros.map((n) => `<span class="chip forte" data-ir="${esc(n.id)}">${esc(n.titulo)}</span>`).join("") : `<span class="chip">${t("file.onlyThis")}</span>`}</div></div>`);
    for (const c of $("pCorpo").querySelectorAll(".mesmos [data-ir]")) c.onclick = () => irPara(c.dataset.ir);
  };
  $("pCorpo").append(C().comentarios(no));
  $("pColab")?.remove(); const bc = C().barra(no); bc.id = "pColab"; $("pFoco").before(bc);
  ligarTarefaEditavel(no);
  for (const b of $("pCorpo").querySelectorAll("[data-tirar]")) b.onclick = (e) => { // célula da ficha: some, com desfazer
    e.preventDefault(); e.stopPropagation();
    const item = b.dataset.tirar, k = `/api/nota/${encodeURIComponent(C().chave(no))}`;
    post(k, { ocultarFicha: item }, "PATCH").then(() => recarregar(no.id, b.closest("[data-rail]")?.dataset.rotulo)).then(() => toast(t("colab.cellHidden"), { rotulo: t("colab.undo"), desfaz: true, fazer: () => post(k, { mostrarFicha: item }, "PATCH").then(() => recarregar(no.id)), refazer: () => post(k, { ocultarFicha: item }, "PATCH").then(() => recarregar(no.id)) })).catch((er) => toast(er.message));
  };
  iconesEm($("pCorpo"));
  trilhoPainel();
  C().tituloEditavel($("pCabeca").querySelector("h2") || $("pCorpo").querySelector("h2"), no);
  if (no.tipo === "nota" && pode("capturar")) { // título da nota é o nome do arquivo: renomear troca o arquivo (não a camada de apelidos)
    const h2 = $("pCabeca").querySelector("h2") || $("pCorpo").querySelector("h2");
    if (h2) h2.onblur = () => { const v = h2.textContent.replace(/\s+/g, " ").trim(); if (!v || v === no.titulo) { h2.textContent = no.titulo; return; } ctxNota(no).salvar({ titulo: v }); };
  }
  $("painel").classList.add("aberto"); document.body.classList.add("com-painel");
  $("abrirFonte") && ($("abrirFonte").onclick = () => fetch(`/api/mapa/${slug}/abrir/${no.id}`, { method: "POST" }).then((r) => toast(r.ok ? t("toast.openingExplorer") : t("toast.fileNotFound"))));
  $("bVale") && ($("bVale").onclick = () => patch(no.id, { revisadaEm: hoje }, t("toast.confirmed")));
  $("bMudou") && ($("bMudou").onclick = () => { $("subst").hidden = false; $("sOque").focus(); });
  $("bSubst") && ($("bSubst").onclick = async () => { const oque = $("sOque").value.trim(); if (!oque) return $("sOque").focus(); const r = await post(`/api/mapa/${slug}/substituir/${no.id}`, { oque, porque: $("sPorque").value.trim(), titulo: oque.slice(0, 60) }); atualizar(r.mapa); irPara(r.no.id); toast(t("toast.replaced")); });
  $("bResp") && ($("bResp").onclick = () => { const v = $("resp").value.trim(); if (!v) return $("resp").focus(); patch(no.id, { status: "vigente", resposta: v, decididaEm: hoje, comentar: !!$("comentar")?.checked }, t("toast.recorded")); });
  const licao = (status) => post(`/api/licao/${no.licaoId}`, { status }, "PATCH").then((m) => { atualizar(m); status === "aprovada" ? irPara(no.id) : fechar(); toast(status === "aprovada" ? t("toast.lessonApproved") : t("toast.lessonDiscarded")); });
  $("bAprovar") && ($("bAprovar").onclick = () => licao("aprovada"));
  $("bDescartar") && ($("bDescartar").onclick = () => licao("descartada"));
}
// ---------- segundo cérebro: criar, salvar e apagar notas (.md na pasta do projeto) ----------
const urlNota = (arquivo) => `/api/mapa/${slug}/nota${arquivo ? "/" + encodeURIComponent(arquivo) : ""}`;
function ctxNota(no) {
  return { t, esc, mapa, pode: pode("capturar"), irPara, toast, iconesEm,
    salvar: (mud, quieto) => post(urlNota(no.arquivo), mud, "PATCH").then((r) => recarregar(r.no)).then(() => quieto || toast(t("note.saved"))).catch((e) => { toast(e.message); recarregar(no.id); }),
    apagar: () => tirarNota(no.arquivo).then(async (lixo) => { await recarregar(null); toast(t("note.deleted"), acaoNotas({ lixos: [lixo] }, false)); }).catch((e) => toast(e.message)),
    criar: (d) => novaNota(d),
    desistir: () => { const n = G.graphData().nodes.find((x) => x.id === no.id); if (n) abrir(n); },
  };
}
const arqDe = (id) => (typeof id === "string" && id.startsWith("nota:") ? id.slice(5) + ".md" : null);
/** Apaga (manda pra .lixeira) e devolve o nome lá dentro, que é o que o desfazer precisa. */
const tirarNota = (arquivo) => fetch(urlNota(arquivo), { method: "DELETE" }).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(t("note.deleteFail")); return d.lixo; });
/** Desfazer/refazer de notas que nasceram (criou) ou foram apagadas: apagar ↔ tirar da lixeira, com os nomes atualizados a cada volta. */
function acaoNotas({ arqs = [], lixos = [] }, criou) {
  const tirar = async () => { lixos = []; for (const a of arqs) lixos.push(await tirarNota(a)); if (arqs.includes(arqDe(selecionado?.id))) fechar(); await recarregar(); };
  const por = async () => { const ids = []; for (const l of lixos) ids.push((await post(urlNota(), { restaurar: l })).no); arqs = ids.map(arqDe); await recarregar(ids[0]); };
  return { rotulo: t("colab.undo"), desfaz: true, fazer: criou ? tirar : por, refazer: criou ? por : tirar };
}
/** Cria e já abre no editor: sem modal, sem formulário. liga = id do item de onde veio; diário de hoje abre o que já existir. */
async function novaNota({ sub = "ideia", titulo, corpo = "", liga } = {}) {
  if (!pode("capturar")) return toast(t("note.noPermission"));
  if (sub === "diario") { titulo = hoje; const ja = mapa.nos.find((n) => n.tipo === "nota" && n.titulo === hoje); if (ja) return irPara(ja.id); }
  try {
    const r = await post(urlNota(), { titulo: titulo || t(`note.new.${sub}`), corpo, sub, ...(liga ? { liga: [liga] } : {}) });
    const a = acaoNotas({ arqs: [arqDe(r.no)] }, true); hist.registrar({ rotulo: t("hist.noteNew"), desfazer: a.fazer, refazer: a.refazer }); // nasce aberta no editor: sem toast, mas o Ctrl+Z desfaz
    await recarregar(r.no);
    requestAnimationFrame(() => $("pCorpo").querySelector(".nota-acoes [data-e]")?.click());
  } catch (e) { toast(e.message); }
}
/** Diretrizes visuais da marca: paletas (elemento com cores) e referências com imagem, cada uma com o que ela sustenta no grafo. */
function diretrizesHTML() {
  const visiveis = mapa.nos.filter(emEscopo), grau = (id) => mapa.arestas.filter((a) => a.de === id || a.para === id).length;
  const ligadosA = (id) => mapa.arestas.filter((a) => a.de === id || a.para === id).map((a) => mapa.nos.find((x) => x.id === (a.de === id ? a.para : a.de))).filter(Boolean);
  const paletas = visiveis.filter((n) => n.tipo === "elemento" && n.cores?.length);
  const refs = visiveis.filter((n) => n.tipo === "referencia" && n.img).sort((a, b) => grau(b.id) - grau(a.id));
  let h = "";
  if (paletas.length) h += `<div class="sec" data-rail="ph:palette" data-rotulo="${t("visual.guides")}"><h3>${t("visual.guides")} <b>${paletas.length}</b></h3><div class="dvLista">${cru(paletas.map((n) => {
    const base = ligadosA(n.id).filter((x) => x.tipo === "referencia").map((x) => x.titulo);
    return `<button class="dv" data-ir="${esc(n.id)}"><span class="faixa">${n.cores.map((c) => `<i style="background:${corCss(c)}"></i>`).join("")}</span><span><b>${esc(n.titulo)}${n.diretriz ? `<span class="tag ${esc(n.diretriz)}">${esc(t("visual.tag." + n.diretriz))}</span>` : ""}</b><small>${esc(n.texto || "")}</small>${base.length ? `<small>${esc(t("visual.basedOn", { x: base.join(", ") }))}</small>` : ""}</span></button>`; }).join(""))}</div></div>`;
  if (refs.length) h += `<div class="sec" data-rail="ph:images" data-rotulo="${t("visual.refs")}"><h3>${t("visual.refs")} <b>${refs.length}</b></h3><div class="galeria">${cru(refs.map((n) => {
    // o que essa referência faz no grafo: "inspira Alta-costura", não "2 ligações"
    const faz = mapa.arestas.filter((a) => a.de === n.id && a.para !== "raiz").map((a) => { const o = mapa.nos.find((x) => x.id === a.para); return o ? rot("link", a.tipo) + " " + o.titulo : null; }).filter(Boolean);
    const resto = grau(n.id) - faz.length, sub = faz[0] ? faz[0] + (faz.length > 1 ? " +" + (faz.length - 1) : "") : t(resto === 1 ? "visual.links1" : "visual.links", { n: resto });
    return `<button class="refV" data-ir="${esc(n.id)}" title="${esc(faz.join(" · "))}"><img class="fade" src="${srcImg(n.img)}" alt="" loading="lazy" decoding="async" /><span><b>${esc(n.titulo)}</b><small>${esc(sub)}</small></span></button>`; }).join(""))}</div></div>`;
  return h;
}
/** Painel por categoria: o trilho lateral (ícone + contagem) troca a seção mostrada, uma por vez. Título, logo e links ficam fixos no alto. */
function trilhoPainel() {
  const corpo = $("pCorpo"), nav = $("pTrilho"), cab = $("pCabeca"), secs = [...corpo.querySelectorAll(":scope > [data-rail]")];
  cab.replaceChildren(); nav.removeAttribute("role"); corpo.onscroll = null; corpo.scrollTop = 0;
  // abas só quando o conteúdo não cabe: com pouca coisa tudo fica empilhado e o painel encolhe ao tamanho do que tem
  for (const el of secs) el.hidden = false;
  $("painel").classList.remove("com-trilho");
  const cabe = corpo.scrollHeight <= Math.min(innerHeight * 0.62, 560);
  const abas = secs.length >= 2 && !cabe;
  $("painel").classList.toggle("com-trilho", abas);
  if (!abas) { nav.innerHTML = ""; for (const el of secs) { el.hidden = false; el.removeAttribute("role"); } limitarCorpo(); return; }
  for (const el of secs[0].querySelectorAll(":scope > h2, :scope > .img.logo, :scope > .ficha > .linksTopo")) cab.append(el);
  nav.setAttribute("role", "tablist"); nav.setAttribute("aria-orientation", "vertical");
  nav.innerHTML = secs.map((el, i) => `<button type="button" role="tab" data-i="${esc(i)}" aria-selected="false" tabindex="-1" title="${esc(el.dataset.rotulo)}" aria-label="${esc(el.dataset.rotulo)}"><img data-icon="${esc(el.dataset.rail || "ph:circle")}" alt="" />${el.dataset.n ? `<b>${esc(el.dataset.n)}</b>` : ""}</button>`).join("");
  iconesEm(nav);
  const bts = [...nav.querySelectorAll("button")];
  const ir = (i, foco) => {
    secs.forEach((el, j) => { el.hidden = j !== i; el.setAttribute("role", "tabpanel"); });
    bts.forEach((b, j) => { b.setAttribute("aria-selected", String(j === i)); b.tabIndex = j === i ? 0 : -1; });
    corpo.scrollTop = 0; limitarCorpo(); if (foco) bts[i].focus();
  };
  bts.forEach((b, i) => {
    b.onclick = () => ir(i);
    b.onkeydown = (e) => {
      const n = bts.length, k = { ArrowDown: (i + 1) % n, ArrowUp: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (k === undefined) return;
      e.preventDefault(); ir(k, true);
    };
  });
  ir(0);
}
/** O painel abraça o conteúdo; quando passa do limite da tela, quem rola é o corpo (a grade com altura automática não encolhe sozinha). */
function limitarCorpo() {
  const a = $("painel"), c = $("pCorpo"); c.style.maxHeight = "";
  const max = parseFloat(getComputedStyle(a).maxHeight); if (!Number.isFinite(max)) return;
  c.style.maxHeight = `${Math.max(120, max - (c.getBoundingClientRect().top - a.getBoundingClientRect().top))}px`;
}
addEventListener("resize", () => selecionado && limitarCorpo());
function fechar() { selecionado = null; $("painel").classList.remove("aberto"); document.body.classList.remove("com-painel"); }
function irPara(id) { const n = G.graphData().nodes.find((x) => x.id === id); if (!n) return; abrir(n); if (focoNo && noGrafo()) return focar(n.id); if (noGrafo()) { const z = Math.max(G.zoom(), 1.6); if (z !== G.zoom()) G.zoom(z, 600); G.centerAt(n.x + 200 / z, n.y, 600); } }
$("pFechar").onclick = fechar;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("dlg").open) { if (focoNo && noGrafo()) return sairFoco(); fechar(); } });
// F: foca (ou desfoca) o nó aberto no painel
document.addEventListener("keydown", (e) => { if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select") || $("dlg").open || !noGrafo()) return; if (focoNo) sairFoco(); else if (selecionado) focar(selecionado.id); });
$("pFoco").onclick = () => (focoNo && focoNo === selecionado?.id ? sairFoco() : selecionado && focar(selecionado.id));

const post = (url, body, method = "POST") => fetch(url, { method, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.erro), { codigo: j.codigo, planos: j.planos }); return j; });
/** Erro da IA pro toast: sem créditos ganha o botão de planos. */
const erroIA = (e) => (e.codigo === "semCreditos" && e.planos ? toast(e.message, { rotulo: t("cloud.plans"), fazer: () => window.open(e.planos, "_blank", "noopener") }) : toast(e.message));
async function patch(id, mud, msg) {
  const r = await post(`/api/mapa/${slug}/no/${id}`, mud, "PATCH"); atualizar(r.mapa); irPara(id);
  toast(r.erroComentario ? t("toast.commentFailed", { msg }) : r.comentadas?.length ? t("toast.commentedOn", { msg, ids: r.comentadas.join(", ") }) : msg);
}
// colaborar: o módulo nasce no primeiro uso (abrir() pode rodar antes desta linha no boot)
let colab; const C = () => (colab ||= criarColaborar({ t, EU, slug, toast, post: (...a) => post(...a), pode, iconesEm, irPara: (id) => irPara(id), recarregar }));
let MENCOES = []; const lerMencoes = () => fetch("/api/mencoes").then((r) => (r.ok ? r.json() : { mencoes: [] })).then((d) => (MENCOES = d.mencoes || [])).catch(() => {});
async function recarregar(id, aba) {
  const r = await fetch(`/api/mapa/${slug}`, { cache: "no-store" }).then((x) => x.json()); atualizar(r); lerMencoes();
  // salvar algo no item não mexe na câmera nem no painel: mesma aba, mesma rolagem, sem a seção re-entrar
  const abaAtual = aba || $("pTrilho").querySelector('[aria-selected="true"]')?.getAttribute("aria-label"), rolagem = $("pCorpo").scrollTop, mesmo = selecionado?.id === id;
  if (id && mapa.nos.some((n) => n.id === id)) {
    const n = G.graphData().nodes.find((x) => x.id === id);
    if (!mesmo || !n) { irPara(id); if (aba) requestAnimationFrame(() => $("pTrilho").querySelector(`[aria-label="${CSS.escape(aba)}"]`)?.click()); return; }
    $("painel").classList.add("refaz"); abrir(n);
    if (abaAtual) $("pTrilho").querySelector(`[aria-label="${CSS.escape(abaAtual)}"]`)?.click();
    $("pCorpo").scrollTop = rolagem; requestAnimationFrame(() => requestAnimationFrame(() => $("painel").classList.remove("refaz")));
  }
  else if (!id) fechar();
}
function atualizar(novo) {
  if (novo.agencia) AG = novo;
  else if (!novo.nos.some((n) => n.board)) { const ids = new Set(novo.nos.map((n) => n.id)); novo.nos.push(...mapa.nos.filter((n) => n.board && !ids.has(n.id))); novo.arestas.push(...mapa.arestas.filter((a) => a.board)); } // demandas do board não são gravadas no mapa
  for (const n of novo.nos) if ((n.raiz || n.raizMarca) && !n.ficha) n.ficha = mapa.nos.find((x) => x.id === n.id)?.ficha;
  mapa = novo; ESC = escopo(); if (focoNo) focoViz = vizinhanca(focoNo, focoPassos); visMemo.clear(); G.graphData(dadosGrafo()); legenda(); topo(); quadro(); acordar(); F.atualizar(); }

// ---------- revisar ----------
function abrirRevisar() {
  const lista = mapa.nos.filter(precisaRevisar), abertas = mapa.nos.filter((n) => n.status === "aberta");
  dialogo(t("review.title"), `<div id="rv1"></div><div id="rv2"></div>`);
  if (!lista.length && !abertas.length) $("rv1").innerHTML = `<p class="vazio">${t("review.none")}</p>`;
  const bloco = (el, titulo, itens, sub) => {
    if (!itens.length) return; // título com "· 0" é ruído: some
    el.insertAdjacentHTML("beforeend", `<h3 style="margin:4px 0;font-size:13px">${esc(titulo)} · ${itens.length}</h3>`);
    for (const n of itens) { const b = document.createElement("button"); b.className = "lig"; b.append(glifoHTML(n, 12)); b.insertAdjacentHTML("beforeend", `<span><em>${esc(sub(n))}</em>${esc(n.titulo)}</span>`); b.onclick = () => { $("dlg").close(); irPara(n.id); }; el.append(b); }
  };
  bloco($("rv1"), t("review.confirm"), lista, (n) => t("review.since", { d: fmtData(n.revisadaEm || n.quando) }));
  bloco($("rv2"), t("review.waiting"), abertas, (n) => quemNome(n.quem || ""));
}

// ---------- capturar ----------
function abaCapturar(aba) {
  const pend = mapa.pendentes || [];
  const corpoIA = `<p class="dica">${t("capture.hint")}${EU.nuvem ? " " + t("capture.credits") : ""}</p>
    <input class="txt" id="cOrigem" placeholder="${t("capture.originPh")}" />
    <textarea id="cTexto" rows="8" placeholder="${t("capture.textPh")}"></textarea>
    <div><button class="btn" id="cExtrair">${t("capture.extract")}</button></div><div id="cProps" style="display:grid;gap:8px">${cru(pend.map(cardPend).join(""))}</div>`;
  const opcoes = mapa.nos.filter((n) => n.tipo !== "decisao" && n.tipo !== "pessoa").map((n) => `<option value="${esc(n.id)}">${esc(n.titulo)}</option>`).join("");
  const corpoMao = `<input class="txt" id="mTitulo" placeholder="${t("capture.titlePh")}" />
    <textarea id="mOque" rows="2" placeholder="${t("capture.whatPh")}"></textarea><textarea id="mPorque" rows="2" placeholder="${t("capture.whyPh")}"></textarea>
    <div class="grid2"><input class="txt" id="mQuem" placeholder="${t("capture.whoPh")}" /><input class="txt" id="mFonte" placeholder="${t("capture.wherePh")}" />
      <select class="txt" id="mClasse"><option value="gosto">${t("capture.classTaste")}</option><option value="fonte">${t("capture.classSource")}</option></select>
      <select class="txt" id="mForca"><option value="preferencia">${t("capture.forcePref")}</option><option value="restricao">${t("capture.forceRestr")}</option></select>
      <select class="txt" id="mStatus"><option value="vigente">${t("capture.statusDecided")}</option><option value="aberta">${t("capture.statusOpen")}</option></select>
      <select class="txt" id="mAlcance"><option value="marca">${t("capture.scopeBrand")}</option><option value="projeto">${t("capture.scopeProject")}</option></select></div>
    <label class="rotulo" for="mAlvos">${t("capture.affects")}</label>
    <select class="txt" id="mAlvos" multiple size="6">${cru(opcoes)}</select>
    <div><button class="btn" id="mSalvar">${t("capture.save")}</button></div>`;
  dialogo(t("capture.title"), aba === "ia" ? corpoIA : corpoMao, `<button class="aba" data-aba="ia" ${aba === "ia" ? "aria-current" : ""}>${t("capture.tabPaste")}</button><button class="aba" data-aba="mao" ${aba === "mao" ? "aria-current" : ""}>${t("capture.tabManual")}</button>`);
  $("dlg").querySelectorAll("[data-aba]").forEach((b) => (b.onclick = () => abaCapturar(b.dataset.aba)));
  if (aba === "ia") {
    ligarPend();
    $("cExtrair").onclick = async () => {
      const texto = $("cTexto").value; if (!texto.trim()) return $("cTexto").focus();
      $("cExtrair").disabled = true; $("cExtrair").textContent = t("capture.reading");
      try { const r = await post(`/api/mapa/${slug}/extrair`, { texto, origem: $("cOrigem").value.trim() }); atualizar(r.mapa); abaCapturar("ia"); }
      catch (e) { erroIA(e); $("cExtrair").disabled = false; $("cExtrair").textContent = t("capture.extract"); }
    };
  } else {
    $("mSalvar").onclick = async () => {
      const titulo = $("mTitulo").value.trim(), oque = $("mOque").value.trim(); if (!titulo || !oque) return (titulo ? $("mOque") : $("mTitulo")).focus();
      const r = await post(`/api/mapa/${slug}/decisao`, { titulo, oque, porque: $("mPorque").value.trim(), quem: $("mQuem").value.trim(), fonte: $("mFonte").value.trim(), classe: $("mClasse").value, forca: $("mForca").value, status: $("mStatus").value, alcance: $("mAlcance").value, alvos: [...$("mAlvos").selectedOptions].map((o) => o.value) });
      $("dlg").close(); atualizar(r.mapa); setTimeout(() => irPara(r.no.id), 400);
    };
  }
}
function cardPend(p) {
  const alvos = p.alvos.map((a) => mapa.nos.find((n) => n.id === a)?.titulo).filter(Boolean).join(", ");
  const resolve = p.resolve && mapa.nos.find((n) => n.id === p.resolve)?.titulo;
  return `<div class="prop" data-pid="${esc(p.pid)}"><span class="t">${esc(p.titulo)}</span><span>${esc(p.oque)}</span>${p.porque ? `<span class="q">${t("capture.why", { x: esc(p.porque) })}</span>` : ""}${p.trecho ? `<span class="q">“${esc(p.trecho)}”</span>` : ""}
    ${resolve ? `<span class="q" style="color:var(--aberta)">${t("capture.answers", { x: esc(resolve) })}</span>` : ""}
    <span class="q">${t(p.classe === "fonte" ? "capture.kindSource" : "capture.kindTaste")} · ${t(p.forca === "restricao" ? "force.restricao" : "force.preferencia")} · ${t(p.status === "aberta" ? "status.aberta" : "status.decidida")}${p.quem ? " · " + esc(p.quem) : ""}${alvos ? " · " + t("capture.affectsList", { x: esc(alvos) }) : ""}</span>
    <div class="linha"><button class="btn" data-ok>${t("common.confirm")}</button><button class="btn sec" data-no>${t("common.discard")}</button></div></div>`;
}
function ligarPend() {
  $("dlg").querySelectorAll(".prop").forEach((el) => {
    const pid = el.dataset.pid;
    el.querySelector("[data-ok]").onclick = async () => { const r = await post(`/api/mapa/${slug}/pendente/${pid}`, {}); atualizar(r.mapa); el.remove(); };
    el.querySelector("[data-no]").onclick = async () => { const r = await post(`/api/mapa/${slug}/pendente/${pid}`, {}, "DELETE"); atualizar(r.mapa); el.remove(); };
  });
}
function dialogo(titulo, html, abas = "") {
  $("dlg").innerHTML = `<div class="cab"><h2>${esc(titulo)}</h2>${cru(abas)}<button class="aba fechaDlg" id="dFechar" aria-label="${t("common.close")}"><img data-icon="x" alt="" /></button></div><div class="miolo">${cru(html)}</div>`;
  $("dFechar").onclick = () => $("dlg").close(); iconesEm($("dlg").querySelector(".cab"));
  if (!$("dlg").open) $("dlg").showModal();
}

// ---------- enquadrar: zoomToFit com teto ----------
// Com 1 ou 2 nós o fit vira um logo do tamanho da tela. O teto mantém o mapa legível como mapa; o piso, que ninguém se perca.
const ZOOM_MAX = 2.4, ZOOM_MIN = 0.08;
// em Camadas os anéis são a estrutura da visão: o enquadramento inclui o maior anel, não só os nós
const ANEL_MAX = 390;
function caixaUtil(filtro) {
  const bb = G.getGraphBbox(filtro); if (!bb || ![...bb.x, ...bb.y].every(Number.isFinite)) return null;
  if (visao === "camadas") { bb.x = [Math.min(bb.x[0], -ANEL_MAX), Math.max(bb.x[1], ANEL_MAX)]; bb.y = [Math.min(bb.y[0], -ANEL_MAX), Math.max(bb.y[1], ANEL_MAX)]; }
  return bb;
}
function enquadrar(ms = 700, pad = 90, filtro = () => true) {
  const bb = caixaUtil(filtro); if (!bb) return;
  pad = Math.min(pad, innerWidth * 0.06);
  const el = $("grafo"), esq = $("legenda") && !$("legenda").classList.contains("fechada") && innerWidth > 720 ? Math.round($("legenda").getBoundingClientRect().right) : 0, dir = document.body.classList.contains("com-painel") ? 416 : 0;
  const W = el.clientWidth - esq - dir - pad * 2, H = el.clientHeight - 140 - pad * 2;
  const bw = Math.max(1, bb.x[1] - bb.x[0]), bh = Math.max(1, bb.y[1] - bb.y[0]);
  const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(W / bw, H / bh)));
  // o centro compensa os painéis: o miolo útil fica entre a lateral e o painel
  const cx = (bb.x[0] + bb.x[1]) / 2 - (esq - dir) / 2 / k, cy = (bb.y[0] + bb.y[1]) / 2 - 30 / k;
  G.centerAt(cx, cy, ms); G.zoom(k, ms);
}

// ---------- seletor: porte vanilla do @visant/searchable-select ----------
// Gatilho com o glifo de quem/o quê está escolhido; lista com busca, grupos e avatar à esquerda; teclado completo.
function seletor(raiz, { grupos, valor, rotulo, aoMudar, aoApontar, busca, semGlifoNoGatilho, multi, gatilho }) { // multi: a lista fica aberta e cada op diz se está marcada; gatilho: rótulo e ícone fixos
  let todas = grupos.flatMap((g) => g.ops);
  const glifo = (o, px) => (o.no ? glifoHTML(o.no, px) : document.createElement("i"));
  raiz.innerHTML = `<button type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(rotulo)}"></button><div class="lista" role="listbox" aria-label="${esc(rotulo)}"></div>`;
  const [gat, lista] = raiz.children;
  let ativo = 0, filtro = "";
  const pintarGatilho = () => {
    if (gatilho) { gat.replaceChildren(); gat.insertAdjacentHTML("beforeend", `<img data-icon="${esc(gatilho.icone)}" alt="" /><span>${esc(gatilho.rotulo)}</span>`); return iconesEm(gat); }
    const o = todas.find((x) => x.valor === valor) || todas[0]; gat.replaceChildren();
    if (!semGlifoNoGatilho) gat.append(glifo(o, 22));
    gat.insertAdjacentHTML("beforeend", `<span>${esc(o.rotulo)}</span><img class="chev" data-icon="chevron-down" alt="" />`); iconesEm(gat);
  };
  const visiveis = () => grupos.map((g) => ({ ...g, ops: g.ops.filter((o) => !filtro || `${o.rotulo} ${g.titulo}`.toLowerCase().includes(filtro)) })).filter((g) => g.ops.length);
  const pintarLista = () => {
    const vs = visiveis(), planas = vs.flatMap((g) => g.ops); ativo = Math.min(ativo, Math.max(0, planas.length - 1));
    const campo = lista.querySelector("input");
    lista.querySelectorAll(":scope > :not(input)").forEach((e) => e.remove());
    let i = 0;
    for (const g of vs) {
      if (g.titulo) lista.insertAdjacentHTML("beforeend", `<h6>${esc(g.titulo)}</h6>`);
      const ul = document.createElement("ul");
      for (const o of g.ops) {
        const li = document.createElement("li"); li.setAttribute("role", "option"); li.dataset.i = i; li.dataset.ativo = i === ativo ? "1" : "0";
        li.setAttribute("aria-selected", String(multi ? !!o.marcado : o.valor === valor)); li.classList.toggle("zero", o.q === 0);
        li.append(glifo(o, 22)); li.insertAdjacentHTML("beforeend", `<span>${esc(o.rotulo)}</span><span class="q">${esc(o.q ?? "")}</span>`);
        li.onpointermove = () => { if (ativo !== +li.dataset.i) { ativo = +li.dataset.i; lista.querySelectorAll("li").forEach((x) => (x.dataset.ativo = x === li ? "1" : "0")); } };
        li.onclick = () => escolher(o.valor);
        if (aoApontar) li.onpointerenter = () => aoApontar(o.valor);
        ul.append(li); i++;
      }
      lista.append(ul);
    }
    if (!planas.length) lista.insertAdjacentHTML("beforeend", `<div class="nada">${esc(t("common.nothingFor", { q: filtro }))}</div>`);
    if (campo) lista.prepend(campo);
  };
  const abrir = (sim) => {
    raiz.classList.toggle("aberto", sim); gat.setAttribute("aria-expanded", String(sim));
    if (sim) {
      filtro = ""; ativo = Math.max(0, todas.findIndex((o) => o.valor === valor));
      if (busca && !lista.querySelector("input")) { const c = document.createElement("input"); c.placeholder = t("common.search"); c.oninput = () => { filtro = c.value.toLowerCase().trim(); ativo = 0; pintarLista(); }; c.onkeydown = tecla; lista.prepend(c); }
      const c = lista.querySelector("input"); if (c) c.value = "";
      pintarLista(); (c || lista).focus?.(); lista.querySelector('[data-ativo="1"]')?.scrollIntoView({ block: "nearest" });
    }
  };
  const escolher = (v) => { if (multi) return aoMudar(v); abrir(false); gat.focus(); if (v === valor) return; valor = v; pintarGatilho(); aoMudar(v); };
  const tecla = (e) => {
    const planas = visiveis().flatMap((g) => g.ops);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); abrir(false); gat.focus(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); ativo = (ativo + (e.key === "ArrowDown" ? 1 : -1) + planas.length) % planas.length; pintarLista(); lista.querySelector('[data-ativo="1"]')?.scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter" && planas[ativo]) { e.preventDefault(); escolher(planas[ativo].valor); }
    else if (e.key === "Tab") abrir(false);
  };
  lista.tabIndex = -1; lista.onkeydown = tecla;
  gat.onclick = () => abrir(!raiz.classList.contains("aberto"));
  gat.onkeydown = (e) => { if (e.key === "ArrowDown" && !raiz.classList.contains("aberto")) { e.preventDefault(); abrir(true); } };
  document.addEventListener("pointerdown", (e) => { if (!raiz.contains(e.target)) abrir(false); });
  raiz.__escolher = escolher;
  raiz.__atualizar = (g) => { grupos = g; todas = g.flatMap((x) => x.ops); if (raiz.classList.contains("aberto")) pintarLista(); };
  pintarGatilho();
}

// ---------- convites (só o dono do workspace): link pessoal por pessoa, com cargo ----------
if (EU.convida) { $("btnConvites").hidden = false; $("btnConvites").onclick = () => abrirConvites(); }
async function abrirConvites(link) {
  const d = await fetch("/api/convites").then((r) => r.json());
  const cargo = (id) => d.cargos.find((c) => c.id === id)?.nome || id;
  dialogo(t("invite.title"), `<div class="convites"><p class="dica">${t("invite.hint")}</p>
    ${link ? `<div class="link"><input class="txt" id="cvLink" readonly value="${esc(link)}" /><button class="btn" id="cvCopiar">${t("invite.copy")}</button></div><p class="dica">${t("invite.once")}</p>` : ""}
    ${d.pessoas.map((p) => `<div class="linha"><span class="nm">${esc(p.nome)} <small>· ${esc(cargo(p.cargo))}${p.convite ? ` · ${t("invite.since", { d: fmtData(p.convite) })}` : ""}</small></span>
      <button class="mini" data-novo="${esc(p.id)}">${t(p.convite ? "invite.newLink" : "invite.create")}</button>${p.convite ? `<button class="mini" data-revoga="${esc(p.id)}">${t("invite.revoke")}</button>` : ""}</div>`).join("")}
    <div class="novo"><input class="txt" id="cvPessoa" list="cvTime" placeholder="${t("invite.personPh")}" autocomplete="off" /><datalist id="cvTime">${d.time.map((x) => `<option value="${esc(x.id)}">${esc(x.nome)}</option>`).join("")}</datalist>
      <select class="txt" id="cvCargo">${d.cargos.map((c) => `<option value="${esc(c.id)}"${c.id === "freelancer" ? " selected" : ""}>${esc(c.nome)}</option>`).join("")}</select>
      <button class="btn" id="cvCriar">${t("invite.create")}</button></div></div>`);
  const criar = async (pessoa, cg) => { try { abrirConvites((await post("/api/convites", { pessoa, cargo: cg })).link); } catch (e) { toast(e.message); } };
  $("dlg").querySelectorAll("[data-novo]").forEach((b) => (b.onclick = () => criar(b.dataset.novo)));
  $("dlg").querySelectorAll("[data-revoga]").forEach((b) => (b.onclick = async () => { await fetch(`/api/convites/${b.dataset.revoga}`, { method: "DELETE" }); toast(t("invite.revoked")); abrirConvites(); }));
  $("cvCriar").onclick = () => { const p = $("cvPessoa").value.trim().toLowerCase(); if (!p) return $("cvPessoa").focus(); criar(p, $("cvCargo").value); };
  if (link) $("cvCopiar").onclick = async () => { try { await navigator.clipboard.writeText(link); toast(t("invite.copied")); } catch { $("cvLink").select(); } };
}

// ---------- prévia de acesso (só admin): o servidor responde como o cargo escolhido ----------
function irPrevia(v) { const u = new URLSearchParams(location.search); u.set("como", v); location.search = "?" + u; }
if (EU.previa) {
  const f = document.createElement("div"); f.id = "faixaPrevia"; f.className = "dock"; f.setAttribute("role", "status");
  f.innerHTML = `<img data-icon="eye" alt="" /><span>${t("preview.as", { x: esc(EU.nome && EU.nome !== EU.cargoNome ? EU.nome + " · " + EU.cargoNome : EU.cargoNome) })}</span><button class="mini" id="saiPrevia">${t("preview.exit")}</button>`;
  document.body.append(f); iconesEm(f);
  $("saiPrevia").onclick = () => irPrevia("");
}

// ---------- ícone de cada categoria (quem tem editarIcones) ----------
let catalogoIcones = null;
async function escolherIcone(tp) { // tp = { id, nome }: id é a categoria ("projeto") ou "no:<id>" pra um item só
  catalogoIcones ||= fetch("/ui/icones.json").then((r) => r.json()).then((j) => j.icones);
  dialogo(t("icons.title", { x: tp.nome }), `<input class="txt" id="icBusca" placeholder="${t("icons.searchPh")}" autocomplete="off" /><div class="icGrade" id="icGrade" role="listbox" aria-label="${esc(tp.nome)}"></div>`);
  const lista = await catalogoIcones, atual = ICONES_CAT[tp.id] || "";
  const pintar = () => {
    const q = $("icBusca").value.trim().toLowerCase();
    const achados = (q ? lista.filter(([n, tags]) => n.includes(q) || tags.includes(q)) : lista).slice(0, 72);
    $("icGrade").innerHTML = `<button role="option" aria-selected="${esc(!atual)}" data-v="" title="${t("icons.auto")}"><span>${t("icons.auto")}</span></button>`
      + achados.map(([n]) => `<button role="option" aria-selected="${esc(n === atual)}" data-v="${esc(n)}" title="${esc(n)}"><img data-icon="ph:${esc(n)}" alt="${esc(n)}" /></button>`).join("")
      + (achados.length ? "" : `<p class="dica">${t("icons.none")}</p>`);
    iconesEm($("icGrade"));
    $("icGrade").querySelectorAll("button").forEach((b) => (b.onclick = async () => {
      try { ICONES_CAT = await post("/api/icones", { tipo: tp.id, icone: b.dataset.v }, "PUT"); }
      catch (e) { return toast(e.message); }
      $("dlg").close(); legenda(); redesenhar(); toast(t("icons.saved"));
    }));
  };
  $("icBusca").oninput = pintar; pintar(); $("icBusca").focus();
}

// ---------- início ----------
// Os dados já saíram lá no <head> (window.__boot), em paralelo com o motor do grafo. O mapa e o índice do seletor
// destravam a tela; a agência (trilho de marcas, Demandas) chega quando chegar, com esqueleto só se demorar.
const BOOT = window.__boot;
const lista = await Promise.all([BOOT.mapa, BOOT.indice.catch(() => null)]).then(([m, l]) => ((mapa = m), l)).catch((e) => {
  document.body.classList.add("pronto");
  document.body.insertAdjacentHTML("beforeend", `<div class="dock falha" role="alert">${t("app.loadError")}<button class="btn sec" type="button" data-recarregar>${t("common.retry")}</button></div>`);
  document.querySelector(".falha [data-recarregar]").onclick = () => location.reload();
  throw e;
});
// seletor: nome, logo e raiz de cada mapa vêm de um índice leve (antes: baixava todos os mapas inteiros)
const nomes = (lista || [{ slug, marca: mapa.marca, logo: mapa.logo, raiz: mapa.nos.find((n) => n.raiz) || {} }])
  .map(({ slug: s, marca, logo, raiz: r }) => [s, marca, { ...r, id: `sel:${s}`, titulo: marca, marcaNome: marca, logo: r.logo || logo, raiz: false, raizMarca: true, agencia: s === "agencia" }]);
seletor($("trocaMapa"), { valor: slug, rotulo: t("mapPicker.label"), semGlifoNoGatilho: true, busca: true,
  grupos: [{ titulo: "", ops: nomes.filter(([s]) => s === "agencia").map(([s, , raiz]) => ({ valor: s, rotulo: t("mapPicker.agency"), no: raiz })) },
           { titulo: t("mapPicker.brands"), ops: nomes.filter(([s]) => s !== "agencia").map(([s, nome, raiz]) => ({ valor: s, rotulo: nome, no: raiz })) }],
  aoMudar: (v) => (location.search = `?mapa=${qMapa(v)}`), aoApontar: preBuscar });
window.__corRaiz = mapa.cor || mapa.nos.find((n) => n.cores)?.cores.find(visivelNoEscuro) || COR.text; // tempero: o anel da raiz usa a cor da própria marca
document.title = `${mapa.marca} · Visant Atlas`;
if (slug === "agencia") AG = mapa; else buscarAG(BOOT.ag);
F.restaurar(location.search); F.montarMenu($("filtroMenu")); F.barra($("filtrosBarra")); $("busca").value = F.f.q; filtrosVista(); urlSet(); // a URL manda: o que não existe no mapa cai aqui
/** Contrato pra outros módulos (paleta ⌘K, menu de contexto, ações): aplicar({ marca:[…], estado:[…], tipo:[…], resp:[…], prazo:[…], q, agrupar, ordenar }) mescla e desenha; limpar() zera filtros; estado() devolve uma cópia. Evento "atlas:filtros" a cada mudança. */
window.atlasFiltros = Object.freeze({ aplicar: (p) => F.aplicar(p), limpar: () => F.limpar(), estado: () => F.estado() });
ESC = escopo(); G.zoom(0.7);
ligarNavegacao(G, $("grafo"), { ativo: () => noGrafo(), minZoom: 0.06, maxZoom: 12,
  segurar: (ev, sx, sy) => { // o nó mais perto do dedo (até ~22px na tela), senão o menu do mapa
    const p = G.screen2GraphCoords(sx, sy), lim = 22 / G.zoom();
    let melhor = null, d = lim; for (const n of G.graphData().nodes) { if (!emEscopo(n) || alfa(n) <= 0) continue; const dn = Math.hypot(n.x - p.x, n.y - p.y); if (dn < d) { d = dn; melhor = n; } }
    melhor ? camadas.menuNo(melhor, ev) : camadas.menuFundo(ev);
  } }); // botão do meio, Espaço+arrastar, trackpad, setas (ui/navegar.mjs)
// pré-aquece: pede ícones, logos, fotos e miniaturas do que vai aparecer; espera no máximo 250ms (abaixo do limiar de loader)
{
  const c = document.createElement("canvas").getContext("2d");
  for (const n of mapa.nos) { carregar(logos, n.id, logoDe(n)); if (emEscopo(n) && visivel(n)) { if (!/^https:/.test(n.img || "")) carregar(imgs, n.id, n.img); glifo(c, n, 0, 0); } } // remota fica pro desenho, quando aparecer grande
  const imagens = [imgs, logos, fotos].flatMap((o) => Object.values(o)).map((im) => im.decode().catch(() => {}));
  await Promise.race([Promise.allSettled([...Object.values(svgTxt), ...imagens]), new Promise((r) => setTimeout(r, 250))]);
}
topo(); legenda();
{ const aq = aquecePara(mapa.nos.length); G.warmupTicks(aq).cooldownTicks(220 - aq); } // total de ticks igual ao de antes (220)
// mapa grande: a física para quando assenta (alpha mínimo), não numa contagem fixa de passos; teto de 15 s na tela
if (mapa.nos.length > 600) G.cooldownTicks(Infinity).cooldownTime(15000);
G.graphData(dadosGrafo());
glifoEm($("marcaGlifo"), mapa.nos.find((n) => n.raiz));
forcas();
if (!noGrafo()) trocarVisao(visao);
document.body.classList.add("pronto"); // docks entram no lugar
// o grafo aparece no 1º tick depois do aquecimento, já enquadrado: nada de nascer longe e pular pro enquadramento
// quem já mexeu na câmera (zoom ou arrasto) antes do mapa aparecer não é reenquadrado: o enquadramento inicial só vale pra quem ainda não tocou nele
let mexeu = false;
/** Abre (f > 1) ou junta (f < 1) o mapa; a câmera reenquadra quando a física assentar. */
function espacar(f) {
  ESPACO = Math.min(2.5, Math.max(0.5, Math.round(ESPACO * f * 100) / 100));
  try { localStorage.setItem("atlas.espaco", ESPACO); } catch {}
  reenquadrar = true; forcas(); toast(t("view.spacing", { x: Math.round(ESPACO * 100) }));
}
/** Recomeça a arrumação: cada nó solto volta pra perto da sua marca e a física arruma de novo; o que foi fixado à mão fica. */
function reorganizar() {
  const nos = G.graphData().nodes, raiz = new Map(nos.filter((n) => n.raizMarca || n.raiz).map((n) => [n.marca || "", n]));
  for (const n of nos) {
    if (fixos[n.id] || n.raiz || (n.raizMarca && !mapa.agencia)) continue;
    const r = !n.raizMarca && raiz.get(n.marca || ""), a = Math.random() * 6.3, d = 8 + Math.random() * 24;
    n.x = (r?.x ?? 0) + Math.cos(a) * d; n.y = (r?.y ?? 0) + Math.sin(a) * d; n.vx = n.vy = 0;
  }
  reenquadrar = true; G.d3ReheatSimulation(); acordar(1200); toast(t("view.reorganized"));
}
/** Painel da física: cada controle muda a força na hora (o mapa reage enquanto arrasta); Padrão volta ao da casa. */
const FIS_CTL = [["repulsao", 0, 3, 0.05], ["ima", 0, 1.6, 0.05], ["espaco", 0.5, 2.5, 0.05], ["colisao", 0, 2, 0.05], ["gravidade", 0, 0.3, 0.01], ["atrito", 0.1, 0.9, 0.02]];
const fisVal = (k) => (k === "espaco" ? ESPACO : FIS[k]);
const fisTxt = (k, v) => (k === "gravidade" ? (v ? Math.round(v * 100) : t("fis.off")) : k === "atrito" ? Math.round(v * 100) + "%" : Math.round(v * 100) + "%");
function pintarFisica() {
  $("fisica").innerHTML = `<h3>${t("fis.title")}</h3>${cru(FIS_CTL.map(([k, min, max, passo]) => `<label class="fz" title="${esc(t(`fis.${k}H`))}"><span>${esc(t(`fis.${k}`))}</span><output>${esc(fisTxt(k, fisVal(k)))}</output><input type="range" data-k="${esc(k)}" min="${esc(min)}" max="${esc(max)}" step="${esc(passo)}" value="${esc(fisVal(k))}" /></label>`).join(""))}
    <div class="fzAcoes"><button class="btn sec" data-f="padrao">${t("fis.reset")}</button><button class="btn" data-f="reorganizar"><img data-icon="ph:shuffle" data-cor="#0c0c0c" alt="" />${t("fis.reorganize")}</button></div>`;
  iconesEm($("fisica"));
}
let fisRaf = 0;
$("fisica").addEventListener("input", (e) => {
  const k = e.target.dataset.k; if (!k) return; const v = Number(e.target.value);
  if (k === "espaco") { ESPACO = v; try { localStorage.setItem("atlas.espaco", ESPACO); } catch {} } else { FIS[k] = v; try { localStorage.setItem("atlas.fisica", JSON.stringify(FIS)); } catch {} }
  e.target.previousElementSibling.textContent = fisTxt(k, v);
  limitando = true; // sem tranco: o reheat de cada passo do slider joga a física em 1; o limitador deixa tudo deslizar em vez de pular
  cancelAnimationFrame(fisRaf); fisRaf = requestAnimationFrame(() => { forcas(); acordar(900); });
});

$("fisica").addEventListener("click", (e) => {
  const f = e.target.closest("[data-f]")?.dataset.f;
  if (f === "reorganizar") reorganizar();
  if (f === "padrao") { FIS = { ...FIS_PADRAO }; ESPACO = 1; try { localStorage.removeItem("atlas.fisica"); localStorage.setItem("atlas.espaco", 1); } catch {} pintarFisica(); reenquadrar = true; forcas(); acordar(900); toast(t("fis.resetDone")); }
});
function alternarFisica(abrir = $("fisica").hidden) { if (abrir) pintarFisica(); $("fisica").hidden = !abrir; $("fisicaBtn").setAttribute("aria-expanded", String(abrir)); }
$("fisicaBtn").onclick = () => alternarFisica();
document.addEventListener("pointerdown", (e) => { if (!$("fisica").hidden && !e.target.closest("#fisica, #fisicaBtn")) alternarFisica(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("fisica").hidden) alternarFisica(false); });
for (const ev of ["pointerdown", "wheel"]) $("grafo").addEventListener(ev, () => (mexeu = true), { passive: true, once: true });
const revelar = (forcar) => {
  if (revelado) return;
  // o 1º tick pode vir antes do force-graph processar o graphData (é assíncrono): espera os nós terem posição
  if (forcar !== true && !G.graphData().nodes.every((n) => Number.isFinite(n.x))) return;
  revelado = performance.now();
  if (visao !== "quadro" && !mexeu) enquadrar(0, 110, (n) => emEscopo(n) && visivel(n));
  requestAnimationFrame(() => document.body.classList.add("vivo"));
  const alvo = lerNoDaUrl(params); if (alvo) setTimeout(() => irPara(alvo), 350);
};
G.onEngineTick(revelar); setTimeout(() => revelar(true), 1500);
// quando a física assenta: se o grafo cresceu além da tela e ninguém mexeu na câmera, um ajuste suave (passagem, 600ms)
G.onEngineStop(() => {
  limitando = false;
  descongelar();
  if (reenquadrar) { reenquadrar = false; if (noGrafo()) enquadrar(600, 110, (n) => emEscopo(n) && visivel(n)); return; }
  if (mexeu || selecionado || focoNo || !noGrafo() || params.get("no")) return;
  const f = (n) => emEscopo(n) && visivel(n), bb = caixaUtil(f); if (!bb) return;
  const a = G.graph2ScreenCoords(bb.x[0], bb.y[0]), b = G.graph2ScreenCoords(bb.x[1], bb.y[1]);
  const saiu = a.x < 8 || a.y < 8 || b.x > innerWidth - 8 || b.y > innerHeight - 8;
  // a física também encolhe o grafo (Camadas puxa tudo pros anéis): se ele ocupa pouco da tela, reaproxima
  const pequeno = (b.x - a.x) < innerWidth * 0.45 && (b.y - a.y) < (innerHeight - 140) * 0.6 && G.zoom() < ZOOM_MAX * 0.95;
  if (saiu || pequeno) enquadrar(600, 110, f);
}); // rede: se o motor não tickar (grafo vazio), aparece mesmo assim
// ---------- Perfil no topo: dois botões só: o menu da conta (ou "Entrar") e o tema ----------
// Entrar com Visant é opcional: nada no Atlas depende disso. O tema vale com ou sem login.
(async () => {
  const el = $("conta"), aviso = params.get("visant");
  if (aviso) { toast(t(aviso === "recusado" ? "account.denied" : "account.error")); const u = new URLSearchParams(location.search); u.delete("visant"); history.replaceState(null, "", "?" + u); }
  const r = await fetch("/api/auth/visant/eu").then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const dono = EU.convida && !EU.previa; // dono do workspace: baixar o zip e trocar o workspace por um zip (ida e volta local ↔ nuvem)
  const fora = !!(r?.conta && EU.nuvem && EU.meu && EU.workspace !== EU.meu); // num workspace de convite
  const item = (id, icone, rotulo) => `<button type="button" role="menuitem" id="${esc(id)}"><img data-icon="${esc(icone)}" alt="" /><span>${esc(rotulo)}</span></button>`;
  // nuvem: o workspace da conta (projetos pessoais, só ela vê) e os das agências que a convidaram, trocáveis aqui
  const wss = r?.conta && EU.nuvem ? ((await fetch("/api/workspaces").then((x) => (x.ok ? x.json() : null)).catch(() => null))?.workspaces || []) : [];
  const trocaWs = wss.length > 1 ? `<div class="wsLista" role="group" aria-label="${esc(t("account.workspaces"))}"><small>${esc(t("account.workspaces"))}</small>${cru(wss.map((w) => `<button type="button" role="menuitemradio" aria-checked="${esc(w.id === EU.workspace)}" data-ws="${esc(w.id)}"><img data-icon="${w.meu ? "ph:house" : "ph:buildings"}" alt="" /><span>${esc(w.meu ? t("account.myWs") : w.nome)}${w.cargo ? `<small>${esc(w.cargo)}</small>` : ""}</span></button>`).join(""))}</div>` : "";
  const itens = [
    trocaWs,
    r?.conta || dono ? item("btnUso", "ph:chart-bar", t("usage.title")) : "",
    dono ? item("btnZip", "ph:download-simple", t("account.zip")) : "",
    dono ? item("btnImportar", "ph:upload-simple", t("account.import")) : "",
    fora && !trocaWs ? item("btnMeu", "ph:house", t("account.mine")) : "",
    r?.conta ? item("btnIdioma", "ph:translate", LANG === "en" ? t("lang.pt") : t("lang.en")) : "",
    r?.conta ? item("btnSair", "ph:sign-out", t("account.signOut")) : "",
  ].join("");
  // sem conta não há menu: o idioma fica como botãozinho ao lado do tema
  const langBtn = r?.conta ? "" : `<button type="button" class="tema" id="btnIdioma" aria-label="${esc(LANG === "en" ? t("lang.pt") : t("lang.en"))}" title="${esc(LANG === "en" ? t("lang.pt") : t("lang.en"))}"><span class="lg">${LANG === "en" ? "PT" : "EN"}</span></button>`;
  // botão 2: o tema, que mostra pra onde vai (o outro)
  const outro = TEMA === "caderno" ? "padrao" : "caderno";
  const temaBtn = `<button type="button" class="tema" id="btnTema" aria-label="${esc(t("theme." + outro))}" title="${esc(t("theme." + outro))}"><img data-icon="${outro === "caderno" ? "ph:notebook" : "ph:moon"}" alt="" /></button>`;
  // botão 1: perfil (com foto e nome) quando logado; "Entrar" quando não; só "⋯" se há ações de dono sem login
  let um = "";
  if (r?.conta) {
    const c = r.conta, nome = c.nome || c.usuario || "";
    const av = srcImg(c.foto) ? `<img class="av" src="${srcImg(c.foto)}" alt="" referrerpolicy="no-referrer" />` : `<span class="av ini" aria-hidden="true">${esc(nome.slice(0, 1).toUpperCase())}</span>`;
    um = `<button type="button" class="perfil" id="btnPerfil" aria-haspopup="menu" aria-expanded="false" aria-controls="menuConta" title="${esc(t("account.as", { x: nome }))}">${cru(av)}<span class="nm">${esc(nome)}</span><img class="seta" data-icon="ph:caret-down" alt="" /></button>`;
  } else if (r?.disponivel) {
    um = `<a class="btn sec" id="btnEntrar" href="/api/auth/visant/entrar" aria-label="${t("account.signIn")}"><img data-icon="ph:sign-in" alt="" /><span class="rot">${t("account.signIn")}</span></a>`;
  }
  if (!um && itens) um = `<button type="button" class="perfil" id="btnPerfil" aria-haspopup="menu" aria-expanded="false" aria-controls="menuConta" aria-label="${esc(t("account.menu"))}" title="${esc(t("account.menu"))}"><img data-icon="ph:dots-three" alt="" /></button>`;
  const menu = itens && r?.conta !== undefined ? `<div class="dock menuConta" id="menuConta" role="menu" hidden>${cru(itens)}${dono ? `<input type="file" id="arqImportar" accept=".zip,application/zip" hidden />` : ""}</div>` : "";
  // quem entra com o link dentro do dock não ganha um dock dentro de outro: o "Entrar" fica ao lado
  const ehLink = um.startsWith("<a ");
  el.innerHTML = `${cru(ehLink ? um : "")}<div class="dock conta">${cru(ehLink ? "" : um)}${cru(langBtn)}${cru(temaBtn)}</div>${cru(menu)}`;
  el.style.display = "flex"; el.style.gap = "8px"; el.style.alignItems = "center";

  $("btnIdioma").onclick = () => trocarIdioma(LANG === "en" ? "pt-BR" : "en");
  $("btnTema").onclick = () => { try { localStorage.setItem("atlas.tema", outro); } catch {} const u = new URLSearchParams(location.search); u.set("tema", outro); location.search = u; };

  const gatilho = $("btnPerfil"), painel = $("menuConta");
  if (gatilho && painel) {
    const abre = (v) => { painel.hidden = !v; gatilho.setAttribute("aria-expanded", String(v)); if (v) painel.querySelector("button")?.focus(); };
    gatilho.onclick = () => abre(painel.hidden);
    document.addEventListener("pointerdown", (e) => { if (!painel.hidden && !el.contains(e.target)) abre(false); });
    painel.addEventListener("keydown", (e) => {
      const bs = [...painel.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
      if (e.key === "Escape") { abre(false); gatilho.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length]?.focus(); }
    });
    painel.addEventListener("click", (e) => { if (e.target.closest("button")) abre(false); });
  }
  el.querySelectorAll("[data-ws]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.ws === EU.workspace) return;
    const x = await fetch("/api/workspace/abrir", { method: "POST", body: JSON.stringify({ w: b.dataset.ws }) }).catch(() => null);
    if (x?.ok) location.href = "/"; else toast(t("account.wsFail"));
  }));
  if (fora && $("btnMeu")) $("btnMeu").onclick = async () => { await fetch("/api/workspace/meu", { method: "POST" }).catch(() => {}); location.href = "/"; };
  $("btnUso") && ($("btnUso").onclick = () => { painel.hidden = true; gatilho?.setAttribute("aria-expanded", "false"); criarUso({ t, esc, cru, dialogo, toast }).abrir(); });
  if (r?.conta) $("btnSair").onclick = async () => { await fetch("/api/auth/visant/sair", { method: "POST" }).catch(() => {}); location.reload(); };
  if (dono) {
    $("btnZip").onclick = () => { location.href = "/api/workspace/zip"; };
    $("btnImportar").onclick = () => $("arqImportar").click();
    $("arqImportar").onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = "";
      if (!f || !confirm(t("account.importConfirm", { x: f.name }))) return;
      toast(t("account.importing"));
      const x = await fetch("/api/workspace/importar", { method: "POST", headers: { "content-type": "application/zip" }, body: f }).catch(() => null);
      const j = await x?.json().catch(() => ({}));
      if (!x?.ok) return toast(j?.erro || t("account.importError"));
      toast(t("account.imported", { n: j.marcas })); setTimeout(() => (location.href = "/"), 900);
    };
  }
  iconesEm(el);
})();
/** Ctrl+Z / Ctrl+Shift+Z: anda na pilha e diz o que voltou (ou que não tem nada). */
async function andarHist(lado) {
  try { const e = await hist[lado](); toast(e ? t(lado === "desfazer" ? "hist.undone" : "hist.redone", { x: e.rotulo }) : t(lado === "desfazer" ? "hist.nothing" : "hist.nothingRedo")); }
  catch (e) { toast(e.message); }
}
const camadas = iniciarCamadas({ // ganchos da paleta, do menu de contexto e da ajuda (ui/camadas.mjs); o resto mora lá
  $, t, EU, slug, G, glifo: glifoHTML, rotuloTipo, trocarVisao, setMarca, mostrarTudo, irPrevia, irPara, toast, abrir, focar, sairFoco, liberar, noGrafo: () => noGrafo(),
  mapa: () => mapa, AG: () => AG, visao: () => visao, selecionado: () => selecionado, marcaUnica: () => (F.f.marca.length === 1 ? F.f.marca[0] : null), focoNo: () => focoNo, fixos: () => fixos,
  nos: () => mapa.nos.filter((n) => emEscopo(n)), trocarIcone: (n) => escolherIcone({ id: `no:${n.id}`, nome: n.titulo }), colab: (acao, n, arg) => C().acoes[acao](n, arg), mencoes: () => MENCOES, ocultos: () => mapa.ocultos || [],
  novaNota, espacar, reorganizar, fisica: () => alternarFisica(), lerImagensIA, desfazer: () => andarHist("desfazer"), refazer: () => andarHist("refazer"), marcas: () => { const e = mapa.agencia ? escopo() : null; return (AG || mapa).nos.filter((n) => n.raizMarca && (!e || e.marcas.has(n.marca))).map((n) => ({ slug: n.marca, titulo: n.titulo, semMapa: !!n.semMapa, no: n })); },
});
lerMencoes();
window.__map = { G, modo: () => MODO, irPara, abaCapturar, trocarVisao, setMarca, setLente: (p) => $("lente").__escolher(p) }; // gancho de teste (Playwright)

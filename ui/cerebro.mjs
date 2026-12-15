// Notas no painel: lê o Markdown (marked + DOMPurify), deixa marcar as caixas do checklist ali mesmo,
// [[ligação]] leva à nota (ou cria a que ainda não existe, como no Obsidian) e "Editar" troca a leitura por um editor no lugar.
import { marked } from "/ui/vendor/marked.esm.js";
import DOMPurify from "/ui/vendor/purify.es.mjs";

export const SUBTIPOS = ["ideia", "conceito", "citacao", "fonte", "diario", "checklist"];
export const ICONE_SUB = { ideia: "ph:lightbulb-filament", conceito: "ph:palette", citacao: "ph:quotes", fonte: "ph:book-open-text", diario: "ph:calendar-dots", checklist: "ph:list-checks" };

const escA = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Markdown → HTML seguro. [[Alvo|texto]] vira link interno; caixas viram clicáveis, numeradas na ordem do texto. */
export function render(corpo, existe) {
  const comLinks = String(corpo || "").replace(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, (_, alvo, txt) => {
    const nome = alvo.trim(); return `<a class="wl${existe(nome) ? "" : " vazia"}" data-wl="${escA(nome)}">${escA((txt || nome).trim())}</a>`;
  });
  const html = DOMPurify.sanitize(marked.parse(comLinks, { gfm: true, breaks: true }), { ADD_ATTR: ["data-wl", "target"] });
  const box = document.createElement("div"); box.className = "md"; box.innerHTML = html;
  box.querySelectorAll('input[type="checkbox"]').forEach((c, i) => { c.disabled = false; c.dataset.i = i; c.closest("li")?.classList.add("caixa"); });
  box.querySelectorAll('a[href^="http"]').forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
  return box;
}

/** Inverte a i-ésima caixa do texto (a mesma ordem que o render numerou). */
export function alternarCaixa(corpo, i) {
  let k = -1;
  return corpo.replace(/^(\s*- \[)([ xX])(\])/gm, (m, a, v, b) => (++k === i ? `${a}${v === " " ? "x" : " "}${b}` : m));
}

/** O que vai no painel de uma nota. ctx = { t, esc, mapa, pode, salvar(mud), apagar(), irPara(id), criar(dados), toast } */
export function painelNota(no, ctx) {
  const { t, esc } = ctx;
  const el = document.createElement("div"); el.className = "nota-p"; el.dataset.rail = "ph:note"; el.dataset.rotulo = t("note.read");
  const notas = ctx.mapa.nos.filter((n) => n.tipo === "nota");
  const porNome = (nome) => notas.find((n) => n.titulo.toLowerCase() === nome.toLowerCase());
  const meta = [no.autor, no.ano, no.pagina && t("note.page", { p: no.pagina })].filter(Boolean).join(" · ");
  const topo = document.createElement("div"); topo.className = "chips";
  topo.innerHTML = [`<span class="chip forte">${esc(t(`note.sub.${no.sub}`))}</span>`, meta && `<span class="chip">${esc(meta)}</span>`,
    no.caixas ? `<span class="chip">${esc(t("note.done", { f: no.feitas, n: no.caixas }))}</span>` : "", ...(no.tags || []).map((x) => `<span class="chip tag">#${esc(x)}</span>`)].filter(Boolean).join("");
  const leitura = render(no.corpo, (nome) => !!porNome(nome));
  if (!String(no.corpo || "").trim()) leitura.innerHTML = `<p class="dica">${esc(t("note.empty"))}</p>`;
  el.append(topo, leitura);

  leitura.addEventListener("click", (e) => {
    const a = e.target.closest("a.wl");
    if (a) { e.preventDefault(); const n = porNome(a.dataset.wl); return n ? ctx.irPara(n.id) : ctx.criar({ titulo: a.dataset.wl, corpo: "", sub: "ideia", ligaNome: no.titulo }); }
  });
  leitura.addEventListener("change", (e) => {
    const c = e.target.closest('input[type="checkbox"][data-i]'); if (!c) return;
    if (!ctx.pode) { c.checked = !c.checked; return; }
    ctx.salvar({ corpo: alternarCaixa(no.corpo, Number(c.dataset.i)) }, true);
  });

  if (ctx.pode) {
    const barra = document.createElement("div"); barra.className = "linha nota-acoes";
    barra.innerHTML = `<button class="btn sec" data-e><img data-icon="ph:pencil-simple" alt="" />${esc(t("note.edit"))}</button><button class="btn sec" data-a title="${esc(t("note.deleteHint"))}"><img data-icon="ph:trash" alt="" />${esc(t("note.delete"))}</button>`;
    barra.querySelector("[data-e]").onclick = () => editar(el, no, ctx, notas);
    barra.querySelector("[data-a]").onclick = () => ctx.apagar();
    el.append(barra);
  }
  return el;
}

/** Editor no lugar: tipo, texto (com [[ que sugere notas) e tags. Ctrl/⌘+Enter salva, Esc desiste. */
export function editar(el, no, ctx, notas) {
  const { t, esc } = ctx;
  el.innerHTML = `<div class="nota-ed">
    <visant-segmented class="abas" data-sub>${SUBTIPOS.map((s) => `<button value="${s}" aria-pressed="${s === no.sub}"><img data-icon="${ICONE_SUB[s]}" alt="" />${esc(t(`note.sub.${s}`))}</button>`).join("")}</visant-segmented>
    <textarea rows="10" spellcheck="true" placeholder="${esc(t("note.ph"))}"></textarea>
    <div class="sugere" hidden></div>
    ${no.sub === "fonte" ? `<div class="linha meta"><input data-k="autor" placeholder="${esc(t("note.author"))}" /><input data-k="ano" placeholder="${esc(t("note.year"))}" inputmode="numeric" /></div>` : ""}
    ${no.sub === "citacao" ? `<div class="linha meta"><input data-k="pagina" placeholder="${esc(t("note.pageField"))}" /></div>` : ""}
    <input data-tags placeholder="${esc(t("note.tags"))}" />
    <div class="linha"><button class="btn" data-ok>${esc(t("note.save"))}</button><button class="btn sec" data-x>${esc(t("note.cancel"))}</button><small class="dica">${esc(t("note.keys"))}</small></div></div>`;
  const ta = el.querySelector("textarea"), tags = el.querySelector("[data-tags]"), sug = el.querySelector(".sugere");
  ta.value = no.corpo || ""; tags.value = (no.tags || []).map((x) => "#" + x).join(" ");
  for (const i of el.querySelectorAll("[data-k]")) i.value = no[i.dataset.k] || "";
  let sub = no.sub;
  el.querySelector("[data-sub]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; sub = b.value; el.querySelectorAll("[data-sub] button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); });
  const crescer = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.5) + "px"; };
  // [[ + letras: sugere as notas que existem; Enter ou clique completa
  const termo = () => { const m = /\[\[([^\]\n]*)$/.exec(ta.value.slice(0, ta.selectionStart)); return m ? m[1] : null; };
  const completar = (nome) => { const ini = ta.selectionStart, antes = ta.value.slice(0, ini).replace(/\[\[[^\]\n]*$/, `[[${nome}]]`); ta.value = antes + ta.value.slice(ini).replace(/^\]\]/, ""); ta.selectionStart = ta.selectionEnd = antes.length; sug.hidden = true; ta.focus(); };
  const sugerir = () => {
    const q = termo(); if (q == null) return (sug.hidden = true);
    const achadas = notas.filter((n) => n.id !== no.id && n.titulo.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
    sug.innerHTML = achadas.map((n, i) => `<button type="button" data-n="${esc(n.titulo)}"${i ? "" : ' class="on"'}>${esc(n.titulo)}</button>`).join("") || (q ? `<button type="button" data-n="${esc(q)}" class="on">${esc(t("note.newLink", { x: q }))}</button>` : "");
    sug.hidden = !sug.innerHTML;
  };
  sug.addEventListener("mousedown", (e) => { const b = e.target.closest("button"); if (b) { e.preventDefault(); completar(b.dataset.n); } });
  ta.addEventListener("input", () => { crescer(); sugerir(); });
  const salvar = () => {
    const extra = Object.fromEntries([...el.querySelectorAll("[data-k]")].map((i) => [i.dataset.k, i.value.trim()]));
    ctx.salvar({ corpo: ta.value, sub, tags: tags.value.split(/[\s,]+/).map((x) => x.replace(/^#/, "")).filter(Boolean), ...extra });
  };
  ta.addEventListener("keydown", (e) => {
    if (!sug.hidden && (e.key === "Enter" || e.key === "Tab")) { const b = sug.querySelector(".on"); if (b) { e.preventDefault(); return completar(b.dataset.n); } }
    if (e.key === "Escape" && !sug.hidden) { e.stopPropagation(); return (sug.hidden = true); }
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); salvar(); }
    else if (e.key === "Escape") { e.stopPropagation(); ctx.desistir(); }
  });
  el.querySelector("[data-ok]").onclick = salvar;
  el.querySelector("[data-x]").onclick = () => ctx.desistir();
  ctx.iconesEm(el); crescer(); ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length;
}

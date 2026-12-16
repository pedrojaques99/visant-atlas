// Modo Design: o moodboard vivo de cada marca, projeto ou estudo. Lê o que a leitura das imagens já achou (paleta e
// tags por eixo) e junta tudo numa tela só: a paleta que as imagens formam, os conceitos estéticos pesados pela
// frequência, as imagens agrupadas, e os Conceitos (notas do tipo conceito) que a equipe burila juntando imagens.
// Puro na parte de dados (testado em test/design.test.mjs); o desenho recebe os helpers do app por contexto.

export const EIXOS = ["estilo", "clima", "material", "tecnica", "categoria"];
export const AGRUPAR = ["conceito", "cor", "projeto", "tipo"];

// ---------- cor ----------
export function rgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
/** Distância perceptual barata (redmean), 0 a ~765. */
export function distancia(a, b) {
  const x = rgb(a), y = rgb(b); if (!x || !y) return Infinity;
  const r = (x[0] + y[0]) / 2, dr = x[0] - y[0], dg = x[1] - y[1], db = x[2] - y[2];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}
export function hsl(hex) {
  const c = rgb(hex); if (!c) return null;
  const [r, g, b] = c.map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
/** Família da cor pra agrupar: tons sem saturação viram claro/cinza/escuro. */
export function familia(hex) {
  const v = hsl(hex); if (!v) return "cinza";
  const [h, s, l] = v;
  if (s < 0.14 || l < 0.08 || l > 0.94) return l < 0.3 ? "escuro" : l > 0.78 ? "claro" : "cinza";
  if ((h < 42 || h >= 345) && l < 0.36 && s < 0.7) return "terra"; // marrom, terracota escura, vinho apagado
  if (h < 8 || h >= 345) return "vermelho"; // vermelho-alaranjado (#ff6038) já lê como laranja
  if (h < 42) return "laranja";
  if (h < 68) return "amarelo";
  if (h < 160) return "verde";
  if (h < 200) return "ciano";
  if (h < 255) return "azul";
  if (h < 295) return "roxo";
  return "rosa";
}
export const ORDEM_FAMILIA = ["vermelho", "laranja", "terra", "amarelo", "verde", "ciano", "azul", "roxo", "rosa", "claro", "cinza", "escuro"];

/**
 * Paleta que um conjunto de imagens forma: junta as cores de todas (a 1ª de cada imagem pesa mais),
 * funde as parecidas e devolve as mais presentes, em ordem de matiz, com o peso de cada uma (soma 1).
 */
export function paletaAgregada(nos, max = 10, junta = 60) {
  const grupos = [];
  for (const n of nos) (n.imgCores || []).forEach((c, i) => {
    if (!rgb(c)) return;
    const p = 1 / (i + 1), g = grupos.find((x) => distancia(x.cor, c) < junta);
    if (g) { g.peso += p; if (p > g.maior) { g.maior = p; g.cor = c.toLowerCase(); } } else grupos.push({ cor: c.toLowerCase(), peso: p, maior: p });
  });
  const top = grupos.sort((a, b) => b.peso - a.peso).slice(0, max), soma = top.reduce((s, g) => s + g.peso, 0) || 1;
  const chave = (c) => { const v = hsl(c); return v[1] < 0.14 ? 400 + v[2] : v[0]; }; // neutros no fim, do escuro pro claro
  return top.map((g) => ({ cor: g.cor, peso: g.peso / soma })).sort((a, b) => chave(a.cor) - chave(b.cor));
}

/** Conceitos estéticos por eixo, do mais frequente pro menos: { estilo: [["minimalista", 4], …], … }. */
export function conceitosDe(nos) {
  const out = {};
  for (const e of EIXOS) {
    const c = new Map();
    for (const n of nos) for (const x of new Set(n.imgTags?.[e] || [])) c.set(x, (c.get(x) || 0) + 1);
    const lista = [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (lista.length) out[e] = lista;
  }
  return out;
}

/** O nó passa nos filtros do modo? tags: Set de "eixo:valor" (todas precisam bater), cor: hex (alguma cor perto). */
export function passa(n, { tags, cor, membros } = {}) {
  if (membros && !membros.has(n.id)) return false;
  for (const k of tags || []) { const i = k.indexOf(":"), e = k.slice(0, i), v = k.slice(i + 1); if (!(n.imgTags?.[e] || []).includes(v)) return false; }
  if (cor && !(n.imgCores || []).some((c) => distancia(c, cor) < 90)) return false;
  return true;
}

/** Agrupa as imagens por chave; grupos maiores primeiro (cor segue a roda de matiz), "sem" sempre no fim. */
export function agrupar(nos, chaveDe, { ordem } = {}) {
  const m = new Map();
  for (const n of nos) for (const k of [].concat(chaveDe(n))) { if (!m.has(k)) m.set(k, []); m.get(k).push(n); }
  const lista = [...m].map(([chave, itens]) => ({ chave, itens }));
  return lista.sort((a, b) => (a.chave === "" ? 1 : 0) - (b.chave === "" ? 1 : 0)
    || (ordem ? ordem.indexOf(a.chave) - ordem.indexOf(b.chave) : b.itens.length - a.itens.length)
    || String(a.chave).localeCompare(String(b.chave)));
}

/** Membros de cada nó-alvo (projeto ou conceito): vizinhos diretos no grafo. */
export function vizinhos(arestas, id) {
  const s = new Set();
  for (const a of arestas) { if (a.de === id) s.add(a.para); else if (a.para === id) s.add(a.de); }
  return s;
}

// ---------- tela ----------
const LS = "atlas:design";
const salvo = (() => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch { return {}; } })();
const E = { agrupar: AGRUPAR.includes(salvo.agrupar) ? salvo.agrupar : "conceito", proj: "", tags: new Set(), cor: "", conceito: "", sel: new Set() };
const guardar = () => { try { localStorage.setItem(LS, JSON.stringify({ agrupar: E.agrupar })); } catch {} };

/**
 * Desenha o modo Design em `raiz`. c = { mapa, imagens(), t, esc, cru, srcImg, corCss, abrir(n), tipoNome(n), pode,
 * criarConceito(titulo, ids), ligarConceito(conceito, add, rem), lerImagens?(), iconesEm(el) }.
 */
export function desenharDesign(raiz, c) {
  const { mapa, t, esc, cru, srcImg, corCss } = c;
  const todas = c.imagens();
  // projeto entra no escopo só se tem imagem (na agência há projetos de naming, estratégia: sem nada pra ver aqui)
  const idsImg = new Set(todas.map((n) => n.id));
  const membrosProj = (id) => { const m = vizinhos(mapa.arestas, id); for (const x of [...m]) for (const v of vizinhos(mapa.arestas, x)) if (idsImg.has(v)) m.add(v); return new Set([...m].filter((x) => idsImg.has(x))); };
  const projetos = mapa.nos.filter((n) => n.tipo === "projeto").map((p) => ({ p, m: membrosProj(p.id) })).filter((x) => x.m.size).sort((a, b) => b.m.size - a.m.size).map((x) => ({ id: x.p.id, titulo: x.p.titulo, _imgs: x.m })); // cópia: não pendura nada no nó do mapa
  if (E.proj && !projetos.some((p) => p.id === E.proj)) E.proj = "";
  const conceitos = mapa.nos.filter((n) => n.tipo === "nota" && n.sub === "conceito");
  if (E.conceito && !conceitos.some((x) => x.id === E.conceito)) E.conceito = "";
  const membrosDe = (id) => vizinhos(mapa.arestas, id);
  // um projeto também puxa o que se liga às peças dele (referência que inspirou a peça, por exemplo)
  const doProj = E.proj ? projetos.find((p) => p.id === E.proj)._imgs : null;
  const base = doProj ? todas.filter((n) => doProj.has(n.id)) : todas;
  const membros = E.conceito ? membrosDe(E.conceito) : null;
  const vis = base.filter((n) => passa(n, { tags: E.tags, cor: E.cor, membros }));
  for (const id of [...E.sel]) if (!todas.some((n) => n.id === id)) E.sel.delete(id);

  const pal = paletaAgregada(vis.length ? vis : base);
  const marcaCores = mapa.nos.filter((n) => n.tipo === "elemento" && Array.isArray(n.cores) && n.cores.length);
  const conc = conceitosDe(vis.length ? vis : base);
  const semLeitura = base.filter((n) => !n.imgTags).length;

  const projDe = (n) => { const ps = projetos.filter((p) => p._imgs.has(n.id)).map((p) => p.titulo); return ps.length ? ps : [""]; };
  const chaveDe = { conceito: (n) => n.imgTags?.estilo?.[0] || "", cor: (n) => (n.imgCores?.[0] ? familia(n.imgCores[0]) : ""), projeto: projDe, tipo: (n) => c.tipoNome(n) };
  const grupos = agrupar(vis, chaveDe[E.agrupar], { ordem: E.agrupar === "cor" ? ORDEM_FAMILIA : null });
  const nomeGrupo = (k) => k === "" ? t(E.agrupar === "projeto" ? "design.noProject" : E.agrupar === "conceito" ? "view.noStyle" : "design.none") : E.agrupar === "cor" ? t(`design.hue.${k}`) : k;

  const pct = (x) => Math.round(x * 1000) / 10;
  const dots = (cores, n = 5) => (cores || []).slice(0, n).map((x) => `<i style="background:${corCss(x)}"></i>`).join("");
  const tile = (n) => `<figure class="dzTile${E.sel.has(n.id) ? " sel" : ""}" data-id="${esc(n.id)}" draggable="true">
      <button class="dzAbre" data-abre="${esc(n.id)}" title="${esc(n.titulo)}"><img class="fade" src="${srcImg(n.img)}" alt="${esc(n.imgDescricao || n.titulo)}" loading="lazy" decoding="async" /></button>
      <button class="dzSel" data-sel="${esc(n.id)}" aria-pressed="${esc(E.sel.has(n.id))}" aria-label="${esc(t("design.select"))}"></button>
      ${E.conceito && c.pode ? `<button class="dzTirar" data-tirar="${esc(n.id)}" title="${esc(t("design.remove"))}" aria-label="${esc(t("design.remove"))}">×</button>` : ""}
      <figcaption><b>${esc(n.titulo)}</b><span class="dzDots">${cru(dots(n.imgCores))}</span></figcaption>
      ${n.imgTags ? `<div class="dzTags">${cru(["estilo", "clima", "material"].flatMap((e) => (n.imgTags[e] || []).slice(0, 2).map((v) => `<button class="chip" data-tag="${esc(e + ":" + v)}">${esc(v)}</button>`)).slice(0, 5).join(""))}</div>` : ""}
    </figure>`;

  const filtros = [...[...E.tags].map((k) => `<button class="chip on" data-tag="${esc(k)}">${esc(k.slice(k.indexOf(":") + 1))} ×</button>`),
    E.cor ? `<button class="chip on" data-cor="${esc(E.cor)}"><i class="sw" style="background:${corCss(E.cor)}"></i>${esc(E.cor)} ×</button>` : "",
    E.conceito ? `<button class="chip on" data-foco="${esc(E.conceito)}">${esc(conceitos.find((x) => x.id === E.conceito)?.titulo || "")} ×</button>` : ""].filter(Boolean);

  const maxCont = Math.max(1, ...Object.values(conc).flat().map((x) => x[1]));
  const nuvem = Object.entries(conc).map(([e, lista]) => `<div class="dzEixo"><dt>${esc(t(`img.tag.${e}`))}</dt><dd>${cru(lista.slice(0, 14).map(([v, k]) => {
    const on = E.tags.has(`${e}:${v}`), peso = 0.78 + 0.62 * Math.sqrt(k / maxCont);
    return `<button class="dzC${on ? " on" : ""}" data-tag="${esc(e + ":" + v)}" style="font-size:${esc(peso.toFixed(2))}em" aria-pressed="${esc(on)}">${esc(v)}<small>${esc(k)}</small></button>`;
  }).join(""))}</dd></div>`).join("");

  const cartaoConceito = (x) => {
    const ms = [...membrosDe(x.id)].map((id) => todas.find((n) => n.id === id)).filter(Boolean), p = paletaAgregada(ms, 6);
    const tags = conceitosDe(ms).estilo?.slice(0, 3).map(([v]) => v) || [];
    return `<article class="dzConc${E.conceito === x.id ? " on" : ""}" data-conc="${esc(x.id)}">
      <button class="dzColagem n${esc(Math.min(ms.length, 4))}" data-foco="${esc(x.id)}" title="${esc(t("design.focus"))}">${ms.length ? cru(ms.slice(0, 4).map((n) => `<img class="fade" src="${srcImg(n.img)}" alt="" loading="lazy" />`).join("")) : `<span>${esc(t("design.dropHere"))}</span>`}</button>
      ${p.length ? `<div class="dzFaixa">${cru(p.map((g) => `<i style="background:${corCss(g.cor)};flex:${esc(pct(g.peso))}"></i>`).join(""))}</div>` : ""}
      <button class="dzConcNome" data-abre="${esc(x.id)}"><b>${esc(x.titulo)}</b><small>${esc(t(ms.length === 1 ? "design.images1" : "design.images", { n: ms.length }))}${tags.length ? " · " + esc(tags.join(", ")) : ""}</small></button>
      ${x.texto ? `<p>${esc(x.texto)}</p>` : ""}
    </article>`;
  };

  const marcaPal = marcaCores.map((n) => `<button class="dzMarcaPal" data-abre="${esc(n.id)}" title="${esc(n.titulo)}"><span>${cru(n.cores.map((x) => `<i style="background:${corCss(x)}" title="${esc(x)}"></i>`).join(""))}</span><small>${esc(n.titulo)}</small></button>`).join("");

  raiz.innerHTML = `<div class="dz">
    <div class="dzTopo">
      <visant-segmented class="dzEscopo" aria-label="${esc(t("design.scope"))}"><button value="" aria-pressed="${esc(!E.proj)}">${esc(t("design.scope.all"))}<small>${esc(todas.length)}</small></button>${cru(projetos.map((p) => `<button value="${esc(p.id)}" aria-pressed="${esc(E.proj === p.id)}">${esc(p.titulo)}<small>${esc(p._imgs.size)}</small></button>`).join(""))}</visant-segmented>
      <div class="dzAgrupar" role="group" aria-label="${esc(t("design.group"))}"><span>${esc(t("design.group"))}</span><visant-segmented class="seg">${cru(AGRUPAR.map((a) => `<button value="${esc(a)}" aria-pressed="${esc(E.agrupar === a)}">${esc(t(`design.group.${a}`))}</button>`).join(""))}</visant-segmented></div>
    </div>
    ${base.length ? `<section class="dzDirecao">
      <div class="dzPaleta">
        <h3>${esc(t("design.palette"))}<small>${esc(t(vis.length === 1 ? "design.images1" : "design.images", { n: vis.length }))}</small></h3>
        <div class="dzBarra">${cru(pal.map((g) => `<button class="${E.cor && distancia(E.cor, g.cor) < 1 ? "on" : ""}" data-cor="${esc(g.cor)}" style="flex:${esc(pct(g.peso))};background:${corCss(g.cor)}" title="${esc(g.cor + " · " + Math.round(g.peso * 100) + "%")}"><span>${esc(g.cor)}</span></button>`).join(""))}</div>
        ${marcaPal ? `<h4>${esc(t("design.brandPalette"))}</h4><div class="dzMarcaPals">${cru(marcaPal)}</div>` : ""}
      </div>
      <dl class="dzConceitos">${nuvem ? cru(nuvem) : `<p class="dzVazio">${esc(t("design.noTags"))}</p>`}
        ${semLeitura && c.lerImagens ? `<button class="btn sec dzLer" data-ler>${esc(t("design.read", { n: semLeitura }))}</button>` : ""}</dl>
    </section>` : ""}
    <section class="dzConcs">
      <h3>${esc(t("design.concepts"))}<small>${esc(t("design.conceptsHint"))}</small></h3>
      <div class="dzConcLista">${cru(conceitos.map(cartaoConceito).join(""))}${c.pode ? `<article class="dzConc novo" data-novo><div class="dzColagem n0"><span>+ ${esc(t("design.newConcept"))}</span></div></article>` : ""}</div>
    </section>
    ${sugestoesHTML(c)}
    ${filtros.length ? `<div class="dzFiltros"><span>${esc(t("design.filters"))}</span>${cru(filtros.join(""))}<button class="lnk" data-limpar>${esc(t("design.clearFilters"))}</button></div>` : ""}
    ${!todas.length ? `<div class="dzVazio grande"><b>${esc(t("design.empty"))}</b><p>${esc(t("design.emptyHint"))}</p></div>`
      : !vis.length ? `<div class="dzVazio grande"><b>${esc(t("design.noneMatch"))}</b><button class="btn sec" data-limpar>${esc(t("design.clearFilters"))}</button></div>`
      : cru(grupos.map((g) => `<section class="dzGrupo"><h3>${E.agrupar === "cor" && g.chave ? `<i class="sw" style="background:${corCss(paletaAgregada(g.itens, 1)[0]?.cor)}"></i>` : ""}${esc(nomeGrupo(g.chave))}<small>${esc(g.itens.length)}</small><span class="dzDots">${cru(paletaAgregada(g.itens, 6).map((x) => `<i style="background:${corCss(x.cor)}"></i>`).join(""))}</span></h3><div class="dzMason">${cru(g.itens.map(tile).join(""))}</div></section>`).join(""))}
  </div>
  <div class="dzSelBarra dock" ${E.sel.size ? "" : "hidden"}>
    <b>${esc(t(E.sel.size === 1 ? "design.selected1" : "design.selected", { n: E.sel.size }))}</b>
    ${c.pode ? `<form data-criar><input name="nome" placeholder="${esc(t("design.namePh"))}" autocomplete="off" /><button class="btn">${esc(t("design.create"))}</button></form>
    ${conceitos.length ? `<select data-por aria-label="${esc(t("design.addTo"))}"><option value="">${esc(t("design.addTo"))}…</option>${cru(conceitos.map((x) => `<option value="${esc(x.id)}">${esc(x.titulo)}</option>`).join(""))}</select>` : ""}` : ""}
    <button class="lnk" data-dessel>${esc(t("design.clear"))}</button>
  </div>`;
  c.iconesEm?.(raiz);

  const redesenha = () => desenharDesign(raiz, c);
  const alterna = (set, k) => (set.has(k) ? set.delete(k) : set.add(k));
  const [escopo, agrup] = raiz.querySelectorAll("visant-segmented");
  // o visant-segmented ainda mexe nos próprios botões depois do clique: redesenhar na hora o tira da página no meio disso,
  // e o observador dele (polegar "desconectado") entra em laço. Um quadro depois ele já assentou.
  const depois = () => requestAnimationFrame(redesenha);
  escopo.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; E.proj = b.value; E.sel.clear(); depois(); });
  agrup.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; E.agrupar = b.value; guardar(); depois(); });
  raiz.onclick = async (e) => {
    const el = e.target.closest("[data-tag],[data-cor],[data-foco],[data-abre],[data-sel],[data-limpar],[data-dessel],[data-ler],[data-novo],[data-tirar],[data-levar-sug],[data-dispensa],[data-mais-sug]");
    if (!el || !raiz.contains(el)) return;
    const d = el.dataset;
    if (d.levarSug !== undefined) { el.disabled = true; return c.levarSugestao(d.levarSug); }
    if (d.dispensa !== undefined) return c.dispensarSugestao(d.dispensa);
    if (d.maisSug !== undefined) { E.sugTodas = true; return redesenha(); }
    if (d.sel !== undefined) { alterna(E.sel, d.sel); return redesenha(); }
    if (d.abre !== undefined) {
      if (E.sel.size && el.classList.contains("dzAbre")) { alterna(E.sel, d.abre); return redesenha(); } // selecionando: o clique soma à seleção
      const n = mapa.nos.find((x) => x.id === d.abre); return n && c.abrir(n);
    }
    if (d.tag !== undefined) { alterna(E.tags, d.tag); return redesenha(); }
    if (d.cor !== undefined) { E.cor = E.cor && distancia(E.cor, d.cor) < 1 ? "" : d.cor; return redesenha(); }
    if (d.foco !== undefined) { E.conceito = E.conceito === d.foco ? "" : d.foco; return redesenha(); }
    if (d.limpar !== undefined) { E.tags.clear(); E.cor = ""; E.conceito = ""; return redesenha(); }
    if (d.dessel !== undefined) { E.sel.clear(); return redesenha(); }
    if (d.ler !== undefined) return c.lerImagens();
    if (d.tirar !== undefined) { const x = conceitos.find((k) => k.id === E.conceito); return x && c.ligarConceito(x, [], [d.tirar]); }
    if (d.novo !== undefined) { const f = raiz.querySelector("[data-criar] input"); if (E.sel.size && f) return f.focus(); return c.toast(t("design.selectFirst")); }
  };
  raiz.querySelector("[data-criar]")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const nome = e.target.nome.value.trim(); if (!nome) return e.target.nome.focus();
    const ids = [...E.sel]; E.sel.clear(); await c.criarConceito(nome, ids);
  });
  raiz.querySelector("[data-por]")?.addEventListener("change", async (e) => {
    const x = conceitos.find((k) => k.id === e.target.value); if (!x) return;
    const ids = [...E.sel]; E.sel.clear(); await c.ligarConceito(x, ids, []);
  });
  // arrastar uma imagem pra um conceito liga as duas; pro "novo conceito", seleciona e pede o nome
  raiz.ondragstart = (e) => { const f = e.target.closest?.(".dzTile"); if (!f) return; e.dataTransfer.setData("text/atlas-img", f.dataset.id); e.dataTransfer.effectAllowed = "link"; };
  for (const alvo of raiz.querySelectorAll(".dzConc")) {
    alvo.ondragover = (e) => { if (e.dataTransfer.types.includes("text/atlas-img")) { e.preventDefault(); alvo.classList.add("alvo"); } };
    alvo.ondragleave = () => alvo.classList.remove("alvo");
    alvo.ondrop = async (e) => {
      e.preventDefault(); alvo.classList.remove("alvo"); const id = e.dataTransfer.getData("text/atlas-img"); if (!id) return;
      if (alvo.dataset.novo !== undefined) { E.sel.add(id); redesenha(); return raiz.querySelector("[data-criar] input")?.focus(); }
      const x = conceitos.find((k) => k.id === alvo.dataset.conc); if (x) await c.ligarConceito(x, [id], []);
    };
  }
}
/**
 * Sugestões da biblioteca pra marca (GET /api/mapa/<slug>/sugestoes): cada uma com o motivo nas palavras da marca e,
 * se a cor bate, "paleta próxima". Levar põe a referência no mapa da marca; dispensar some só desta marca.
 */
function sugestoesHTML(c) {
  const { t, esc, cru, srcImg } = c, lista = c.sugestoes || [];
  if (!lista.length) return "";
  const vis = E.sugTodas ? lista : lista.slice(0, 12);
  const card = (x) => `<figure class="dzSugItem">
      <img class="fade" src="${c.mini ? c.mini(x.img) : srcImg(x.img)}" alt="${esc(x.titulo)}" loading="lazy" decoding="async" />
      <figcaption><b>${esc(x.titulo)}</b><span>${esc([...x.motivos, ...(x.cor >= 0.75 ? [t("design.suggestColor")] : [])].join(" · "))}</span></figcaption>
      ${c.pode ? `<div class="dzSugAcoes"><button class="btn mini" data-levar-sug="${esc(x.id)}">${esc(t("design.suggestAdd"))}</button><button class="lnk" data-dispensa="${esc(x.id)}" aria-label="${esc(t("design.suggestSkip"))}" title="${esc(t("design.suggestSkip"))}">×</button></div>` : ""}
    </figure>`;
  return `<section class="dzSug">
      <h3>${esc(t("design.suggest"))}<small>${esc(t("design.suggestHint"))}</small></h3>
      <div class="dzSugLista">${cru(vis.map(card).join(""))}</div>
      ${vis.length < lista.length ? `<button class="lnk" data-mais-sug>${esc(t("design.suggestMore"))} (${esc(lista.length - vis.length)})</button>` : ""}
    </section>`;
}
/** Tira um id do estado (ex.: conceito apagado). */
export const designEstado = E;

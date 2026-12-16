// Fila "Trazer": uma porta pra mídia e link (PLAN-ingestao.md). Cada item vira um cartão que anda sozinho:
// enviando → lendo (paleta já veio; a IA lê as tags) → pronto pra confirmar. O tipo vem sugerido (referência) e troca num clique;
// as relações vêm do servidor com o motivo, as fortes já marcadas. "Pronto" grava as ligações; fechar sem confirmar deixa na raiz.
const PARALELO = 2;
/** URLs num texto colado (uma por linha ou soltas no meio). */
export const urlsDe = (texto) => [...new Set(String(texto || "").match(/https?:\/\/[^\s<>"')]+/g) || [])].slice(0, 30);

export function criarFila(c) {
  const { t, esc, cru, toast, srcImg, corCss, mini } = c;
  const itens = []; let el = null, andando = 0;
  const chave = () => `atlas.trazer.${c.slug()}`, VIVOS = ["fila", "enviando", "lendo"];
  // link ainda não enviado sobrevive a fechar a aba (arquivo não: o navegador não deixa guardar; aí o aviso ao fechar segura)
  const guardar = () => { try { const us = itens.filter((x) => x.url && VIVOS.includes(x.estado) && !x.no).map((x) => x.url); us.length ? localStorage.setItem(chave(), JSON.stringify(us)) : localStorage.removeItem(chave()); } catch { /* sem storage: segue */ } };
  addEventListener("beforeunload", (e) => { if (itens.some((x) => VIVOS.includes(x.estado))) { guardar(); e.preventDefault(); } });

  function montar() {
    if (el) return el;
    el = document.createElement("section");
    el.className = "dock fila"; el.setAttribute("aria-label", t("bring.title")); el.hidden = true;
    el.innerHTML = `<div class="filaCab"><b>${esc(t("bring.title"))}</b><small data-conta></small><button type="button" class="lnk" data-fecha aria-label="${esc(t("common.close"))}">×</button></div>
      <form class="filaEntrada"><input name="url" type="text" inputmode="url" autocomplete="off" placeholder="${esc(t("bring.urlPh"))}" /><button class="btn mini">${esc(t("bring.add"))}</button>
        <label class="btn sec mini">${esc(t("bring.files"))}<input type="file" multiple accept="image/*,.pdf" hidden /></label></form>
      <p class="filaDica">${esc(t("bring.hint"))}</p>
      <ol class="filaLista"></ol>
      <div class="filaPe" hidden><button type="button" class="btn mini" data-tudo>${esc(t("bring.confirmAll"))}</button></div>`;
    document.body.append(el);
    el.querySelector("[data-fecha]").onclick = fechar;
    el.querySelector(".filaEntrada").onsubmit = (e) => { e.preventDefault(); const v = e.target.url.value; e.target.url.value = ""; adicionar({ texto: v }); };
    el.querySelector("input[type=file]").onchange = (e) => { adicionar({ arquivos: e.target.files }); e.target.value = ""; };
    el.querySelector("[data-tudo]").onclick = () => itens.filter((x) => x.estado === "pronto").forEach(confirmar);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-acao]"); if (!b) return;
      const it = itens.find((x) => x.chave === b.closest("li")?.dataset.chave); if (!it) return;
      const a = b.dataset.acao;
      if (a === "rel") { const id = b.dataset.id; it.marcadas.has(id) ? it.marcadas.delete(id) : it.marcadas.add(id); it.mexeu = true; desenhar(it); }
      if (a === "tipo") trocarTipo(it, b.dataset.tipo);
      if (a === "ok") confirmar(it);
      if (a === "tira") { it.estado = "fechado"; desenharTudo(); }
      if (a === "abre" && it.no) c.abrir(it.no.id);
    });
    c.iconesEm?.(el);
    return el;
  }
  const abrir = () => {
    montar().hidden = false; el.querySelector("input[name=url]").focus({ preventScroll: true });
    let ficou = []; try { ficou = JSON.parse(localStorage.getItem(chave()) || "[]"); localStorage.removeItem(chave()); } catch { /* nada guardado */ }
    if (ficou.length) { adicionar({ texto: ficou.join("\n") }); toast(t("bring.resumed", { n: ficou.length })); }
  };
  function fechar() {
    if (!el) return;
    el.hidden = true;
    const ficou = itens.filter((x) => x.estado === "pronto").length;
    if (ficou) toast(t("bring.leftOnRoot", { n: ficou }));
    itens.length = 0; desenharTudo(); c.recarregar();
  }

  /** Entrada única: arquivos (FileList/array), texto colado (acha as URLs), e o nó onde soltou (liga). */
  function adicionar({ arquivos = [], texto = "", liga } = {}) {
    const urls = urlsDe(texto), fs = [...arquivos].filter((f) => /^image\//.test(f.type) || /\.(pdf|jpe?g|png|webp|gif)$/i.test(f.name));
    if (!urls.length && !fs.length) { if (texto || arquivos.length) toast(t("bring.nothing")); return; }
    montar(); el.hidden = false;
    for (const u of urls) itens.push({ chave: Math.random().toString(36).slice(2), url: u, titulo: u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60), estado: "fila", liga, marcadas: new Set() });
    for (const f of fs) itens.push({ chave: Math.random().toString(36).slice(2), arquivo: f, titulo: f.name, estado: "fila", liga, marcadas: new Set() });
    desenharTudo(); andar();
  }

  function andar() {
    while (andando < PARALELO) { const it = itens.find((x) => x.estado === "fila"); if (!it) return; andando++; processar(it).finally(() => { andando--; andar(); }); }
  }
  async function processar(it) {
    it.estado = "enviando"; desenhar(it);
    try {
      const url = `/api/mapa/${encodeURIComponent(c.slug())}/trazer`, liga = it.liga ? { "x-liga": it.liga } : {};
      const nome = it.arquivo && (it.arquivo.name && it.arquivo.name !== "image.png" ? it.arquivo.name : `colado ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "h")}.${(it.arquivo.type.split("/")[1] || "png").replace("jpeg", "jpg")}`);
      const r = it.url ? await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...liga }, body: JSON.stringify({ url: it.url }) })
        : await fetch(url, { method: "POST", headers: { "x-arquivo": encodeURIComponent(nome), "content-type": it.arquivo.type || "application/octet-stream", ...liga }, body: it.arquivo });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { it.estado = "erro"; it.erro = r.status === 413 ? t("drop.tooBig") : r.status === 415 ? t("bring.unsupported") : d.codigo === "enderecoInterno" ? t("bring.internal") : d.codigo === "privado" ? t("bring.private") : d.erro || t("drop.fail"); return desenhar(it); }
      if (d.pdf) { it.estado = "feito"; it.pdf = true; it.titulo = nome; it.nota = d.erro ? t("drop.pdfNoRead") : t("bring.pdfDone", { n: d.nos?.length || 0 }); desenhar(it); return; }
      Object.assign(it, { no: d.no, titulo: d.no.titulo, duplicado: d.duplicado, relacoes: d.relacoes || [] });
      if (!it.mexeu) it.marcadas = new Set(it.relacoes.filter((x) => x.forte).map((x) => x.id));
      // a IA lê a imagem logo em seguida (sem botão); sem crédito/sessão o item fica só com a paleta e o cartão diz
      if (d.no.img && !d.no.imgTags && !d.duplicado) {
        it.estado = "lendo"; desenhar(it);
        const l = await fetch(`/api/mapa/${encodeURIComponent(c.slug())}/imagens/ler`, { method: "POST", body: JSON.stringify({ img: d.no.img }) }).catch(() => null);
        if (l?.ok) {
          const rr = await fetch(`/api/mapa/${encodeURIComponent(c.slug())}/relacoes/${encodeURIComponent(d.no.id)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
          if (rr) { it.no = rr.no; it.relacoes = rr.relacoes; if (!it.mexeu) it.marcadas = new Set(rr.relacoes.filter((x) => x.forte).map((x) => x.id)); }
        } else it.semIa = l?.status === 402 ? t("img.noCredits") : l?.status === 401 || l?.status === 424 ? t("bring.noAi") : t("bring.noAi");
      }
      it.estado = "pronto"; desenhar(it);
    } catch { it.estado = "erro"; it.erro = t("drop.fail"); desenhar(it); }
  }

  async function trocarTipo(it, tipo) {
    if (!it.no || it.no.tipo === tipo) return;
    try { const r = await c.post(`/api/mapa/${encodeURIComponent(c.slug())}/no/${encodeURIComponent(it.no.id)}/tipo`, { tipo }, "PATCH"); it.no.tipo = r.no.tipo; desenhar(it); } catch { toast(t("bring.fail")); }
  }
  async function confirmar(it) {
    if (it.estado !== "pronto") return;
    it.estado = "gravando"; desenhar(it);
    const ids = [...it.marcadas], conceitos = it.relacoes.filter((x) => x.tipo === "conceito" && it.marcadas.has(x.id));
    try {
      await c.post(`/api/mapa/${encodeURIComponent(c.slug())}/ligar`, { de: it.no.id, para: ids.filter((id) => !conceitos.some((k) => k.id === id)), conceito: conceitos.length > 0 });
      for (const k of conceitos) await c.ligarConceitoSilencioso(k.id, it.no.id);
      it.estado = "feito"; it.nota = ids.length ? t("bring.linked", { n: ids.length }) : t("bring.onRoot"); desenhar(it);
      if (!itens.some((x) => ["fila", "enviando", "lendo", "pronto", "gravando"].includes(x.estado))) c.recarregar();
    } catch { it.estado = "pronto"; toast(t("bring.fail")); desenhar(it); }
  }

  const ESTADO = { fila: "bring.s.queue", enviando: "bring.s.sending", lendo: "bring.s.reading", pronto: "bring.s.ready", gravando: "bring.s.saving", feito: "bring.s.done", erro: "bring.s.error" };
  function cartao(it) {
    const no = it.no, img = no?.img && srcImg(no.img) ? mini(no.img) : null;
    const tipos = no && ["referencia", "peca"].includes(no.tipo) && it.estado !== "feito"
      ? `<span class="filaTipo" role="group" aria-label="${esc(t("bring.type"))}">${cru(["referencia", "peca"].map((k) => `<button type="button" data-acao="tipo" data-tipo="${esc(k)}" aria-pressed="${esc(no.tipo === k)}">${esc(t(`bring.t.${k}`))}</button>`).join(""))}</span>` : "";
    const rels = it.relacoes?.length && ["pronto", "lendo"].includes(it.estado)
      ? `<div class="filaRels"><small>${esc(t("bring.linkTo"))}</small>${cru(it.relacoes.map((r) => `<button type="button" class="chip" data-acao="rel" data-id="${esc(r.id)}" aria-pressed="${esc(it.marcadas.has(r.id))}" title="${esc(r.motivos.join(" · "))}"><b>${esc(t(`bring.k.${r.tipo}`))}</b> ${esc(r.titulo)}<span class="por">${esc(r.motivos.slice(0, 2).join(" · "))}</span></button>`).join(""))}</div>`
      : it.estado === "pronto" ? `<p class="filaNota">${esc(t("bring.noRelations"))}</p>` : "";
    const cores = no?.imgCores?.length ? `<span class="filaCores">${cru(no.imgCores.slice(0, 5).map((x) => `<i style="background:${corCss(x)}"></i>`).join(""))}</span>` : "";
    const tags = no?.imgTags ? Object.values(no.imgTags).flat().slice(0, 5).join(" · ") : "";
    return `<li class="filaItem ${esc(it.estado)}" data-chave="${esc(it.chave)}">
      <button type="button" class="filaThumb" data-acao="abre" ${no ? "" : "disabled"} aria-label="${esc(it.titulo)}">${img ? `<img src="${esc(img)}" alt="" />` : `<span>${esc(it.pdf || /\.pdf$/i.test(it.titulo) ? "PDF" : "URL")}</span>`}</button>
      <div class="filaCorpo">
        <div class="filaTopo"><b>${esc(it.titulo)}</b><span class="filaEstado">${esc(t(ESTADO[it.estado] || ESTADO.fila))}${it.duplicado ? ` · ${esc(t("bring.dup"))}` : ""}</span></div>
        ${no?.fonte || cores || tags ? `<div class="filaLeitura">${cru(cores)}<small>${esc([no?.fonte, tags].filter(Boolean).join(" · "))}</small></div>` : ""}
        ${it.semIa ? `<p class="filaNota">${esc(it.semIa)}</p>` : ""}${it.erro ? `<p class="filaNota erro">${esc(it.erro)}</p>` : ""}${it.nota ? `<p class="filaNota">${esc(it.nota)}</p>` : ""}
        ${cru(tipos)}${cru(rels)}
        ${it.estado === "pronto" ? `<div class="filaAcoes"><button type="button" class="btn mini" data-acao="ok">${esc(t("bring.confirm"))}</button></div>` : ""}
      </div>
      ${["erro", "feito", "fila"].includes(it.estado) ? `<button type="button" class="lnk filaTira" data-acao="tira" aria-label="${esc(t("bring.remove"))}">×</button>` : ""}
    </li>`;
  }
  function desenhar(it) {
    guardar();
    if (!el) return;
    const li = el.querySelector(`li[data-chave="${CSS.escape(it.chave)}"]`);
    if (li) li.outerHTML = cartao(it); else desenharTudo();
    rodape();
  }
  function desenharTudo() {
    if (!el) return;
    el.querySelector(".filaLista").innerHTML = itens.filter((x) => x.estado !== "fechado").map(cartao).join("");
    rodape();
  }
  function rodape() {
    const vivos = itens.filter((x) => x.estado !== "fechado"), prontos = vivos.filter((x) => x.estado === "pronto").length;
    el.querySelector("[data-conta]").textContent = vivos.length ? t("bring.count", { n: vivos.length }) : "";
    el.querySelector(".filaPe").hidden = prontos < 2;
    el.querySelector(".filaDica").hidden = vivos.length > 0;
  }
  return { abrir, fechar, adicionar };
}

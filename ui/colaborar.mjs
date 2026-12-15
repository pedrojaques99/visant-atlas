// Colaborar em qualquer item: renomear, marcar, grifar, compartilhar, ocultar (com desfazer), comentar e mencionar.
// Tudo vai pra /api/nota/<chave> (scripts/notas.mjs); a origem (mapa, board, Linear) não muda. DOM montado com textContent.
import { GRIFOS, COR_GRIFO, chaveDo } from "/ui/notas.mjs";
import { urlDoNo } from "/ui/acoes.mjs";

export function criarColaborar(h) {
  // h = { t, EU, slug, toast, post, recarregar(idParaReabrir), pode, iconesEm, irPara, mapa: () => mapa }
  const chave = (no) => chaveDo(no, h.slug);
  const api = (no, sufixo = "") => `/api/nota/${encodeURIComponent(chave(no))}${sufixo}`;
  const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); for (const f of filhos) if (f != null) e.append(f); return e; };
  const icone = (nome, w = 14) => el("img", { alt: "" }, null), ic = (nome) => { const i = icone(nome); i.dataset.icon = nome; return i; };
  const quando = (iso) => { try { return new Date(iso).toLocaleString(document.documentElement.lang || "pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

  // otimista: o que muda só a nota (favorito, grifo) aparece na hora; se o servidor recusar, volta e avisa
  const pendente = new Set();
  function local(no, mud) {
    no.nota = { ...(no.nota || {}) };
    if ("marcado" in mud) no.nota.marcado = !!mud.marcado;
    if ("grifo" in mud) { if (mud.grifo) no.nota.grifo = mud.grifo; else delete no.nota.grifo; }
    const atual = document.getElementById("pColab"); if (atual) { const nova = barra(no); nova.id = "pColab"; atual.replaceWith(nova); }
  }
  async function mudar(no, mud, msg, desfazer) {
    const k = chave(no), otimista = !("oculto" in mud) && !("nome" in mud), antes = otimista ? { marcado: !!no.nota?.marcado, grifo: no.nota?.grifo || null } : null;
    if (otimista) { if (pendente.has(k)) return; pendente.add(k); local(no, mud); }
    try {
      await h.post(api(no), mud, "PATCH");
      await h.recarregar(mud.oculto ? null : no.id);
      h.toast(msg, desfazer ? { rotulo: h.t("colab.undo"), desfaz: true, fazer: async () => { await h.post(api(no), desfazer, "PATCH"); await h.recarregar(no.id); },
        refazer: async () => { await h.post(api(no), mud, "PATCH"); await h.recarregar(mud.oculto ? null : no.id); } } : undefined);
    } catch (e) { if (otimista) local(no, antes); h.toast(e.message); }
    finally { pendente.delete(k); }
  }

  const acoes = {
    renomear(no) {
      const h2 = document.querySelector("#pCabeca h2, #pCorpo h2");
      if (h2 && h2.isContentEditable) { h2.focus(); document.getSelection()?.selectAllChildren(h2); return; }
      const nome = prompt(h.t("colab.rename"), no.titulo); // fora do painel (menu do grafo antes de abrir): o prompt nativo basta
      if (nome != null && nome.trim() !== no.titulo) mudar(no, { nome: nome.trim() }, h.t("colab.renamed"), { nome: no.nota?.nome || "" });
    },
    marcar: (no) => mudar(no, { marcado: !no.nota?.marcado }, h.t(no.nota?.marcado ? "colab.unmarked" : "colab.marked"), { marcado: !!no.nota?.marcado }),
    grifar: (no, cor) => mudar(no, { grifo: cor || null }, h.t(cor ? "colab.highlighted" : "colab.unhighlighted"), { grifo: no.nota?.grifo || null }),
    ocultar: (no) => mudar(no, { oculto: true }, h.t("colab.hidden", { x: no.titulo }), { oculto: false }),
    restaurar: async (k, id) => { await h.post(`/api/nota/${encodeURIComponent(k)}`, { oculto: false }, "PATCH"); await h.recarregar(id); h.toast(h.t("colab.restored")); },
    async compartilhar(no) {
      const url = urlDoNo(location.origin + location.pathname, h.slug, no.id);
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: no.titulo, url }); return; } catch { /* cancelou: cai no copiar */ } }
      try { await navigator.clipboard.writeText(url); h.toast(h.t("acao.copiado")); } catch { h.toast(url); }
    },
    comentar(no) { h.irPara(no.id); requestAnimationFrame(() => { document.querySelector('#pTrilho [aria-label="' + CSS.escape(h.t("colab.comments")) + '"]')?.click(); document.getElementById("comTexto")?.focus(); }); },
  };

  /** Botões do item no topo do painel: marcar, grifar, compartilhar, ocultar. */
  function barra(no) {
    const b = el("span", { className: "colab" });
    const botao = (nome, rotulo, fn, ativo) => { const x = el("button", { type: "button", title: rotulo, ariaLabel: rotulo }, ic(nome)); if (ativo != null) x.setAttribute("aria-pressed", String(!!ativo)); x.onclick = fn; return x; };
    if (h.pode("capturar")) {
      b.append(botao(no.nota?.marcado ? "ph:star-fill" : "ph:star", h.t(no.nota?.marcado ? "colab.unmark" : "colab.mark"), () => acoes.marcar(no), no.nota?.marcado));
      // a paleta de cores fecha no Esc (só ela, não o painel), no clique fora e ao escolher
      const mostrar = (on) => {
        menu.hidden = !on; gb.setAttribute("aria-expanded", String(on));
        if (on) { const fora = (e) => { if (!e.target.closest?.(".grifoCx")) { mostrar(false); document.removeEventListener("pointerdown", fora, true); } }; document.addEventListener("pointerdown", fora, true); menu.querySelector('[aria-pressed="true"]')?.focus(); }
      };
      const gb = botao("ph:highlighter", h.t("colab.highlight"), () => mostrar(menu.hidden), null);
      gb.setAttribute("aria-haspopup", "true"); gb.setAttribute("aria-expanded", "false");
      if (no.nota?.grifo) gb.style.setProperty("--grifo", COR_GRIFO[no.nota.grifo]), gb.classList.add("comGrifo");
      const menu = el("span", { className: "grifos", hidden: true });
      for (const g of [...GRIFOS, null]) {
        const s = el("button", { type: "button", title: h.t(g ? `colab.color.${g}` : "colab.noHighlight"), ariaLabel: h.t(g ? `colab.color.${g}` : "colab.noHighlight") });
        if (g) s.style.setProperty("--grifo", COR_GRIFO[g]); else s.classList.add("nenhum");
        s.setAttribute("aria-pressed", String((no.nota?.grifo || null) === g));
        s.onclick = () => { mostrar(false); acoes.grifar(no, g); };
        menu.append(s);
      }
      const cx = el("span", { className: "grifoCx" }, gb, menu);
      cx.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { e.stopPropagation(); mostrar(false); gb.focus(); } });
      b.append(cx);
    }
    b.append(botao("ph:share-network", h.t("colab.share"), () => acoes.compartilhar(no)));
    if (h.pode("capturar") && !no.raiz && no.id !== "agencia" && (!no.raizMarca || h.slug === "agencia")) b.append(botao(no.raizMarca ? "ph:archive" : "ph:eye-slash", h.t(no.raizMarca ? "acao.no.arquivarMarca" : "colab.hide"), () => acoes.ocultar(no)));
    h.iconesEm(b);
    return b;
  }

  /** Título editável no lugar: Enter grava, Esc desfaz. O nome original fica no title. */
  function tituloEditavel(h2, no) {
    if (!h.pode("capturar") || !h2) return;
    h2.contentEditable = "plaintext-only"; if (h2.contentEditable !== "plaintext-only") h2.contentEditable = "true";
    h2.spellcheck = false; h2.classList.add("editavel"); h2.title = no.tituloOriginal ? h.t("colab.original", { x: no.tituloOriginal }) : h.t("colab.rename");
    const antes = no.titulo;
    h2.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); h2.blur(); } else if (e.key === "Escape") { e.stopPropagation(); h2.textContent = antes; h2.blur(); } };
    h2.onblur = () => { const v = h2.textContent.replace(/\s+/g, " ").trim(); if (!v) { h2.textContent = antes; return; } if (v !== antes) mudar(no, { nome: v === no.tituloOriginal ? "" : v }, h.t("colab.renamed"), { nome: no.nota?.nome || "" }); };
  }

  /** Seção de comentários (vira um ícone do trilho): lista, caixa com @menção, apagar o seu. */
  function comentarios(no) {
    const lista = no.nota?.comentarios || [], rot = h.t("colab.comments");
    const sec = el("section", { className: "sec comentarios" });
    Object.assign(sec.dataset, { rail: "ph:chat-circle", rotulo: rot, n: lista.length || "" });
    sec.append(el("h3", {}, rot, lista.length ? el("b", {}, String(lista.length)) : null));
    const ol = el("ol", { className: "coms" });
    const nomeDe = (id) => (h.EU.pessoas || []).find((p) => p.id === id)?.nome || id;
    for (const c of lista) {
      const li = el("li", {}, el("div", { className: "cab" }, el("b", {}, c.autor?.nome || "?"), el("time", { dateTime: c.quando }, quando(c.quando))));
      const p = el("p", {}); // texto com @menção destacada
      let resto = c.texto; const nomes = (c.mencoes || []).map(nomeDe).sort((a, b) => b.length - a.length);
      while (resto) {
        const achou = nomes.map((n) => ({ n, i: resto.toLowerCase().indexOf("@" + n.toLowerCase()) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)[0];
        if (!achou) { p.append(resto); break; }
        p.append(resto.slice(0, achou.i), el("span", { className: "mencao" }, "@" + achou.n)); resto = resto.slice(achou.i + achou.n.length + 1);
      }
      li.append(p);
      if (c.autor?.pessoa && c.autor.pessoa === h.EU.eu) {
        const x = el("button", { type: "button", className: "apagar", title: h.t("colab.deleteComment"), ariaLabel: h.t("colab.deleteComment") }, ic("ph:x"));
        x.onclick = async () => { try { await h.post(api(no, `/comentario/${encodeURIComponent(c.id)}`), {}, "DELETE"); await h.recarregar(no.id, rot); } catch (e) { h.toast(e.message); } };
        li.append(x);
      }
      ol.append(li);
    }
    if (lista.length) sec.append(ol); else sec.append(el("p", { className: "vazio" }, h.t("colab.noComments")));
    // caixa: @ abre a lista de pessoas; clicar (ou Enter) completa
    const ta = el("textarea", { id: "comTexto", rows: 2, placeholder: h.t("colab.commentPh"), maxLength: 4000 });
    const sug = el("div", { className: "sugMencao", role: "listbox", hidden: true });
    const enviar = el("button", { type: "button", className: "btn", disabled: true }, h.t("colab.send"));
    const termo = () => { const m = ta.value.slice(0, ta.selectionStart).match(/(^|\s)@([\p{L}\w.-]*)$/u); return m ? m[2] : null; };
    const completar = (p) => { const pos = ta.selectionStart, ini = ta.value.slice(0, pos).lastIndexOf("@"); ta.value = ta.value.slice(0, ini) + "@" + p.nome + " " + ta.value.slice(pos); sug.hidden = true; ta.focus(); };
    ta.oninput = () => {
      enviar.disabled = !ta.value.trim();
      const q = termo(); sug.replaceChildren();
      if (q == null) { sug.hidden = true; return; }
      const sem = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      const ps = (h.EU.pessoas || []).filter((p) => sem(p.nome).includes(sem(q))).slice(0, 6);
      for (const p of ps) { const o = el("button", { type: "button", role: "option" }, p.nome); o.onmousedown = (e) => { e.preventDefault(); completar(p); }; sug.append(o); }
      sug.hidden = !ps.length;
    };
    ta.onkeydown = (e) => {
      if (e.key === "Enter" && !sug.hidden && sug.firstElementChild) { e.preventDefault(); sug.firstElementChild.onmousedown(e); return; }
      if (e.key === "Escape" && !sug.hidden) { e.stopPropagation(); sug.hidden = true; return; }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar.click(); }
    };
    enviar.onclick = async () => {
      const texto = ta.value.trim(); if (!texto) return ta.focus();
      enviar.disabled = true;
      try { const r = await h.post(api(no, "/comentario"), { texto }); await h.recarregar(no.id, rot); if (r.comentario?.mencoes?.length) h.toast(h.t("colab.mentioned", { x: r.comentario.mencoes.map(nomeDe).join(", ") })); }
      catch (e) { h.toast(e.message); enviar.disabled = false; }
    };
    sec.append(el("div", { className: "caixaCom" }, ta, sug, el("div", { className: "linha" }, el("small", {}, h.t("colab.mentionHint")), enviar)));
    h.iconesEm(sec);
    return sec;
  }

  return { chave, acoes, barra, tituloEditavel, comentarios };
}

// A cara do modelo de filtro (ui/filtros.mjs): o estado único, a barra de chips ativos e o menu "+ Filtro".
// O menu é o seletor() do app (porte do searchable-select do registry) em modo multi: nada de combobox novo.
// Tudo vira DOM por createElement/textContent: nenhum dado entra em HTML por template.
import { DIMS, PRAZOS, AGRUPAR, ORDENAR, VISTA_PADRAO, vazio, normalizar, mesclar, alternar, ativo, contagens, serializar, ler } from "./filtros.mjs";

const SEP = "\u0001";

/**
 * deps: { t, seletor, iconesEm, ctx(), nos(), dims(), universo(), rotular(dim, valor) -> { rotulo, no?, ord? },
 *         total(), passam(), aoMudar(mudou: string[]) }
 */
export function criarFiltros(deps) {
  const { t, seletor, iconesEm } = deps;
  let f = vazio(), vista = { ...VISTA_PADRAO };
  const barras = new Set(); // cada barra montada: { el, chips, limpar, contagem, aviso }
  let menu = null; // { raiz, gerar }

  const dimsAtivas = () => deps.dims();
  const clona = () => ({ ...f, marca: [...f.marca], estado: [...f.estado], tipo: [...f.tipo], resp: [...f.resp], prazo: [...f.prazo], ...vista });

  /** Só passa o que existe: valores desconhecidos caem (a URL e quem chama de fora são tratados como hostis). */
  function filtrarUniverso(p) {
    const u = deps.universo(), out = { ...p };
    for (const d of ["marca", "estado", "tipo", "resp"]) if (d in out) { const ok = new Set(u[d] || []); out[d] = normalizar({ [d]: out[d] })[d].filter((v) => ok.has(v)); }
    if ("prazo" in out) out.prazo = normalizar({ prazo: out.prazo }).prazo.filter((v) => PRAZOS.includes(v));
    return out;
  }

  function aplicar(p = {}, { silencioso = false } = {}) {
    const { agrupar, ordenar, ...resto } = p || {};
    const nova = mesclar(f, filtrarUniverso(resto));
    const mudou = DIMS.filter((d) => nova[d].join("\u0000") !== f[d].join("\u0000"));
    if (nova.q !== f.q) mudou.push("q");
    const v2 = { agrupar: AGRUPAR.includes(agrupar) ? agrupar : vista.agrupar, ordenar: ORDENAR.includes(ordenar) ? ordenar : vista.ordenar };
    if (v2.agrupar !== vista.agrupar) mudou.push("agrupar");
    if (v2.ordenar !== vista.ordenar) mudou.push("ordenar");
    if (!mudou.length) return clona();
    f = nova; vista = v2;
    if (!silencioso) { deps.aoMudar(mudou); atualizar(); globalThis.dispatchEvent?.(new CustomEvent("atlas:filtros", { detail: clona() })); }
    return clona();
  }
  const limparTudo = () => aplicar({ marca: [], estado: [], tipo: [], resp: [], prazo: [], q: "" });
  const alternarValor = (dim, valor) => aplicar({ [dim]: alternar(f, dim, valor)[dim] });

  /** Restaura da URL (lista branca contra o que existe) sem disparar nada: o app desenha depois. */
  function restaurar(busca) {
    const r = ler(busca, deps.universo());
    f = r.filtros; vista = r.vista;
    return clona();
  }
  const paraUrl = (u) => serializar(f, vista, u);

  // ---------- opções (com contagem facetada) ----------
  function opcoes() {
    const c = contagens(deps.nos(), f, deps.ctx()), out = {};
    for (const d of dimsAtivas()) {
      out[d] = c[d].map(({ valor, n }) => ({ valor, n, ...deps.rotular(d, valor) }))
        .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0) || String(a.rotulo).localeCompare(String(b.rotulo), deps.loc));
    }
    return out;
  }
  const rotuloChip = (dim, valor) => deps.rotular(dim, valor).rotulo;

  // ---------- menu "+ Filtro" ----------
  function montarMenu(raiz) {
    const gerar = () => {
      const o = opcoes();
      return dimsAtivas().filter((d) => o[d].length).map((d) => ({
        titulo: t(`filter.dim.${d}`),
        ops: o[d].map((x) => ({ valor: d + SEP + x.valor, rotulo: x.rotulo, no: x.no, q: x.n, marcado: f[d].includes(x.valor) })),
      }));
    };
    seletor(raiz, {
      grupos: gerar(), valor: "", rotulo: t("filter.menu"), busca: true, multi: true, gatilho: { rotulo: t("filter.add"), icone: "ph:plus" },
      aoMudar: (v) => { const [d, ...r] = v.split(SEP); if (DIMS.includes(d)) alternarValor(d, r.join(SEP)); },
    });
    menu = { raiz, gerar };
    return menu;
  }

  // ---------- barra de chips ativos ----------
  function chipsAtuais() {
    const lista = [];
    for (const d of dimsAtivas()) {
      if (d === "tipo" && f.tipo.length > 3) { // muitos tipos viram um chip só: o mapa não vira um muro de pílulas
        const todos = f.tipo.length >= deps.universo().tipo.length;
        lista.push({ dim: d, valor: null, rotulo: todos ? t("filter.allTypes") : t("filter.types", { n: f.tipo.length }) });
        continue;
      }
      for (const v of f[d]) lista.push({ dim: d, valor: v, rotulo: rotuloChip(d, v) });
    }
    if (f.q) lista.push({ dim: "q", valor: f.q, rotulo: `“${f.q}”` });
    return lista;
  }
  function pintarChips(b) {
    const lista = chipsAtuais();
    b.el.hidden = !lista.length;
    b.chips.replaceChildren();
    for (const c of lista) {
      const nome = t(`filter.dim.${c.dim}`), bt = document.createElement("button");
      bt.type = "button"; bt.className = "fchip";
      bt.setAttribute("aria-label", t("filter.remove", { x: `${nome}: ${c.rotulo}` }));
      bt.title = t("filter.remove", { x: `${nome}: ${c.rotulo}` });
      const d = document.createElement("small"); d.textContent = nome;
      const v = document.createElement("span"); v.textContent = c.rotulo;
      const x = document.createElement("img"); x.dataset.icon = "ph:x"; x.alt = "";
      bt.append(d, v, x);
      bt.onclick = () => {
        const i = [...b.chips.children].indexOf(bt);
        if (c.dim === "q") aplicar({ q: "" }); else if (c.valor === null) aplicar({ [c.dim]: [] }); else alternarValor(c.dim, c.valor);
        // o chip some e leva o foco junto: devolve pro vizinho (ou pro "+ Filtro"), pra o teclado não voltar ao topo da página
        const resto = [...b.chips.children]; (resto[Math.min(i, resto.length - 1)] || menu?.raiz.querySelector("button"))?.focus();
      };
      b.chips.append(bt);
    }
    iconesEm(b.chips);
    b.limpar.hidden = lista.length < 2;
    const { n, total } = deps.contagem();
    const txt = t("filter.count", { n, total });
    b.contagem.textContent = lista.length ? txt : "";
  }
  /** Monta a barra dentro de `el` (a mesma peça no mapa e nas Demandas). */
  function barra(el, { aoLimpar } = {}) {
    el.classList.add("fbar"); el.setAttribute("role", "group"); el.setAttribute("aria-label", t("filter.aria"));
    el.replaceChildren();
    const chips = document.createElement("div"); chips.className = "fchips";
    const limpar = document.createElement("button"); limpar.type = "button"; limpar.className = "fclear"; limpar.textContent = t("filter.clearAll");
    limpar.onclick = () => { limparTudo(); aoLimpar?.(); menu?.raiz.querySelector("button")?.focus(); };
    const contagem = document.createElement("span"); contagem.className = "fcount";
    el.append(chips, limpar, contagem);
    const b = { el, chips, limpar, contagem };
    barras.add(b); pintarChips(b);
    return b;
  }
  // um anúncio só pra tela inteira, fora da barra (que some quando os filtros acabam) e sem falar a cada tecla
  let aviso = null, tAviso = 0;
  const anunciar = () => {
    if (typeof document === "undefined") return; // testes em node: sem tela, sem anúncio
    if (!aviso) { aviso = document.createElement("span"); aviso.className = "sr"; aviso.setAttribute("role", "status"); aviso.setAttribute("aria-live", "polite"); document.body.append(aviso); }
    clearTimeout(tAviso);
    tAviso = setTimeout(() => { const { n, total } = deps.contagem(); aviso.textContent = ativo(f) ? t("filter.count", { n, total }) : t("filter.cleared"); }, 450);
  };
  function atualizar() {
    menu?.raiz.closest(".filtroDock")?.classList.toggle("com", ativo(f));
    for (const b of barras) { if (!b.el.isConnected) { barras.delete(b); continue; } pintarChips(b); }
    anunciar();
    menu?.raiz.__atualizar?.(menu.gerar());
  }

  return {
    get f() { return f; },
    get vista() { return vista; },
    aplicar, limpar: limparTudo, alternar: alternarValor, restaurar, paraUrl, barra, montarMenu, atualizar, opcoes,
    estado: clona, ativo: () => ativo(f),
  };
}

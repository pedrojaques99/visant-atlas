// Paleta Ctrl/⌘+K: <dialog> nativo com combobox + listbox (aria-activedescendant). O foco fica no campo; ↑↓ move a opção, Enter roda, Esc fecha.
import { el, teclas, destacado, dialogoNativo } from "./camada-dom.mjs";
import { itensDaPaleta } from "./acoes.mjs";
import { agrupar, registrarRecente, faixas as faixasDe } from "./ranque.mjs";

const chaveRecentes = (slug) => `atlas.recentes.${slug}`;
const lerRecentes = (slug) => { try { const l = JSON.parse(localStorage.getItem(chaveRecentes(slug))); return Array.isArray(l) ? l.filter((c) => typeof c === "string") : []; } catch { return []; } };
const gravarRecentes = (slug, l) => { try { localStorage.setItem(chaveRecentes(slug), JSON.stringify(l)); } catch {} };

export function criarPaleta({ contexto, glifo }) {
  let ui = null, itens = [], linhas = [], ativo = -1, c = null;

  function montar() {
    const t = (k, v) => c.t(k, v);
    const campo = el("input", { class: "pCampo", type: "text", maxlength: "100", role: "combobox", "aria-expanded": "true", "aria-controls": "paleta-lista", "aria-autocomplete": "list", "aria-label": t("paleta.rotulo"), placeholder: t("paleta.placeholder"), autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go" });
    const lista = el("div", { class: "pLista", id: "paleta-lista", role: "listbox", "aria-label": t("paleta.resultados") });
    const aviso = el("div", { class: "pAviso", role: "status", "aria-live": "polite" });
    const fechar = el("button", { class: "pFecha", type: "button", "aria-label": t("common.close") }, el("kbd", { texto: "Esc" }));
    const rodape = el("div", { class: "pRodape", "aria-hidden": "true" },
      el("span", {}, teclas(["↑", "↓"]), ` ${t("paleta.dica.mover")}`), el("span", {}, teclas(["↵"]), ` ${t("paleta.dica.rodar")}`));
    const base = dialogoNativo({ classe: "paleta", rotulo: t("paleta.rotulo") });
    base.d.append(el("div", { class: "pTopo" }, campo, fechar), lista, aviso, rodape);
    fechar.onclick = () => base.fechar();
    campo.addEventListener("input", () => pintar());
    campo.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return base.fechar(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (linhas.length) mover((ativo + (e.key === "ArrowDown" ? 1 : -1) + linhas.length) % linhas.length); }
      else if (e.key === "Enter") { e.preventDefault(); if (e.isComposing) return; rodar(ativo); }
      else if (e.key === "Escape") { e.preventDefault(); base.fechar(); }
    });
    lista.addEventListener("click", (e) => { const o = e.target.closest("[role=option]"); if (o) rodar(Number(o.dataset.i)); });
    lista.addEventListener("pointermove", (e) => { const o = e.target.closest("[role=option]"); if (o && Number(o.dataset.i) !== ativo) mover(Number(o.dataset.i), false); });
    return { ...base, campo, lista, aviso };
  }

  function mover(i, rolar = true) {
    ativo = i;
    for (const o of ui.lista.querySelectorAll("[role=option]")) { const on = Number(o.dataset.i) === i; o.setAttribute("aria-selected", String(on)); if (on && rolar) o.scrollIntoView({ block: "nearest" }); }
    if (i >= 0) ui.campo.setAttribute("aria-activedescendant", `paleta-op-${i}`); else ui.campo.removeAttribute("aria-activedescendant");
  }

  // achou pelo que o item diz (tag da imagem, voz da marca), não pelo nome: o subtítulo mostra o trecho que bateu, destacado
  function sub(item, q, fx) {
    const base = item.sub || "";
    if (!q.trim() || fx?.length || !item.extra) return base && el("span", { class: "pSub", texto: base });
    const f = faixasDe(item.extra, q); if (!f.length) return base && el("span", { class: "pSub", texto: base });
    const ini = Math.max(0, f[0][0] - 28), fim = Math.min(item.extra.length, f[f.length - 1][1] + 40), corte = item.extra.slice(ini, fim);
    const trecho = (ini ? "…" : "") + corte + (fim < item.extra.length ? "…" : ""), d = ini ? 1 - ini : -ini;
    return el("span", { class: "pSub" }, base ? `${base} · ` : "", destacado(trecho, f.map(([a, b]) => [a + d, b + d]).filter(([a, b]) => a >= 0 && b <= trecho.length)));
  }

  function pintar() {
    const q = ui.campo.value, grupos = agrupar(itens, q, lerRecentes(c.slug));
    linhas = []; ui.lista.replaceChildren();
    for (const g of grupos) {
      const tit = el("div", { class: "pGrupoT", id: `paleta-g-${g.grupo}`, role: "presentation", texto: c.t(`paleta.grupo.${g.grupo}`) });
      const caixa = el("div", { class: "pGrupo", role: "group", "aria-labelledby": tit.id });
      for (const { item, faixas } of g.linhas) {
        const i = linhas.push(item) - 1;
        const gl = el("span", { class: "gl", "aria-hidden": "true" }); if (item.no) gl.append(glifo(item.no, 14));
        caixa.append(el("div", { class: "pOp", id: `paleta-op-${i}`, role: "option", "aria-selected": "false", "data-i": i },
          gl, el("span", { class: "pTexto" }, el("span", { class: "pRotulo" }, destacado(item.rotulo, faixas)), sub(item, q, faixas))));
      }
      ui.lista.append(tit, caixa);
    }
    if (!linhas.length) ui.lista.append(el("p", { class: "pVazio", texto: c.t("paleta.vazio") }));
    ui.aviso.textContent = q.trim() ? c.t("paleta.contagem", { n: linhas.length }) : "";
    mover(linhas.length ? 0 : -1, false);
    ui.lista.scrollTop = 0;
  }

  function rodar(i) {
    const item = linhas[i]; if (!item) return;
    gravarRecentes(c.slug, registrarRecente(lerRecentes(c.slug), item.chave));
    ui.fechar();
    requestAnimationFrame(() => item.executar()); // depois do fechar: o foco já voltou e a ação (abrir painel, outra camada) não disputa com o <dialog>
  }

  return {
    get aberta() { return !!ui?.d.open; },
    abrir(texto = "") {
      c = contexto(); if (c.app.dialogoAberto()) return;
      ui ||= montar();
      if (ui.d.open) return;
      itens = itensDaPaleta(c); ui.campo.value = texto; pintar(); ui.abrir(); ui.campo.focus();
    },
    fechar() { ui?.fechar(); },
  };
}

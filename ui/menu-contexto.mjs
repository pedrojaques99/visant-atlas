// Menu de contexto (botão direito, tecla de menu, Shift+F10): popover nativo com role=menu. O navegador cuida do clique fora e do Esc;
// aqui entram o teclado (↑↓ Home End Enter), o posicionamento dentro da tela e devolver o foco a quem abriu.
// Os alvos vêm do DOM por `data-no` (linha de Demandas, card do Quadro, linha de marca) ou do grafo (app.mjs chama menuNo).
import { el } from "./camada-dom.mjs";
import { acoesDoAlvo } from "./acoes.mjs";

const PH = "https://unpkg.com/@phosphor-icons/core@2.1.1/assets/";
const ONDE = [["#quadro .linhaD", "demandas"], ["#legGrupos .marcaItem", "marca"], ["#quadro .card", "quadro"]];
const ehCampo = (e) => !!e.closest("input, textarea, select, [contenteditable=''], [contenteditable=true], dialog, [popover]");

export function criarMenu({ contexto, resolver, posicaoDoSelecionado }) {
  let pop = null, gatilho = null;

  function fechar() { if (pop?.matches(":popover-open")) pop.hidePopover(); }

  function abrir({ no, onde, x, y, gatilho: g }) {
    const c = contexto(), itens = acoesDoAlvo(c, no, onde);
    if (!itens.length) return false;
    fechar(); pop?.remove();
    gatilho = g || document.activeElement;
    pop = el("div", { class: "menuCtx", popover: "auto", role: "menu", "aria-label": c.t("menu.rotulo", { x: no.titulo || c.t("menu.mapa") }) },
      itens.map((it) => el("button", { type: "button", role: "menuitem", tabindex: "-1", "data-id": it.id, texto: it.rotulo })));
    const botoes = [...pop.children];
    // ícone como máscara (herda a cor do texto, meio apagado) e um fio entre seções
    botoes.forEach((b, i) => {
      const it = itens[i];
      if (it.icone) { const ph = it.icone.replace(/-fill$/, ""), peso = it.icone.endsWith("-fill") ? "fill" : "regular"; const ico = el("span", { class: "ico", "aria-hidden": "true" }); ico.style.setProperty("--ico", `url("${PH}${peso}/${ph}${peso === "regular" ? "" : "-fill"}.svg")`); b.prepend(ico); }
      if (i && itens[i - 1].secao !== it.secao) b.classList.add("novaSecao");
      if (it.perigo) b.classList.add("perigo");
    });
    itens.forEach((it, i) => (botoes[i].onclick = () => { fechar(); requestAnimationFrame(() => it.executar()); }));
    pop.addEventListener("keydown", (e) => {
      const i = botoes.indexOf(document.activeElement), vai = (k) => { e.preventDefault(); botoes[(k + botoes.length) % botoes.length].focus(); };
      if (e.key === "ArrowDown") vai(i + 1); else if (e.key === "ArrowUp") vai(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") vai(0); else if (e.key === "End") vai(botoes.length - 1);
      else if (e.key === "Escape") { e.preventDefault(); fechar(); }
      else if (e.key === "Tab") { e.preventDefault(); fechar(); }
      e.stopPropagation(); // o Esc do app.mjs fecharia o painel; as letras acionariam os atalhos do mapa
    });
    const meu = pop; pop.addEventListener("toggle", (e) => { if (e.newState === "closed" && pop === meu) { pop?.remove(); const g = gatilho; gatilho = null; pop = null; if (g?.isConnected) g.focus({ preventScroll: true }); } });
    document.body.append(pop);
    pop.showPopover();
    const r = pop.getBoundingClientRect(), m = 8;
    pop.style.left = `${Math.max(m, Math.min(x, innerWidth - r.width - m))}px`;
    pop.style.top = `${Math.max(m, Math.min(y, innerHeight - r.height - m))}px`;
    botoes[0].focus({ preventScroll: true });
    return true;
  }

  // Delegado: linha de Demandas, card do Quadro, linha de marca (mouse), ou o mesmo elemento em foco (tecla de menu / Shift+F10).
  document.addEventListener("contextmenu", (e) => {
    if (ehCampo(e.target)) return;
    const alvo = e.target.closest("[data-no], #quadro .card[data-id]");
    if (alvo) {
      const onde = ONDE.find(([sel]) => alvo.matches(sel))?.[1], no = onde && resolver(alvo.dataset.no ?? alvo.dataset.id, onde);
      if (!no) return;
      const doTeclado = e.button === 0 && !e.ctrlKey && e.detail === 0, r = alvo.getBoundingClientRect();
      if (abrir({ no, onde, x: doTeclado ? r.left + 24 : e.clientX, y: doTeclado ? r.top + r.height / 2 : e.clientY, gatilho: alvo })) e.preventDefault();
      return;
    }
    // tecla de menu com o foco solto: vale pro nó aberto no painel, no ponto onde ele está no mapa
    if (e.button === 0 && !e.ctrlKey && e.detail === 0 && (e.target === document.body || e.target.closest?.("#grafo, #painel"))) { const s = posicaoDoSelecionado(); if (s && abrir({ no: s.no, onde: "grafo", x: s.x, y: s.y })) e.preventDefault(); }
  });

  return {
    /** Botão direito num nó do grafo (force-graph entrega o nó e o evento). */
    abrirNoGrafo(no, ev) { if (abrir({ no, onde: "grafo", x: ev.clientX, y: ev.clientY, gatilho: document.activeElement })) ev.preventDefault(); },
    /** Botão direito no fundo do mapa: ações do mapa inteiro (buscar, mostrar tudo, favoritos, restaurar, soltar posições). */
    abrirNoFundo(ev) { if (abrir({ no: { titulo: "" }, onde: "fundo", x: ev.clientX, y: ev.clientY, gatilho: document.activeElement })) ev.preventDefault(); },
    fechar,
  };
}

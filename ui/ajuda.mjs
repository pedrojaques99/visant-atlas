// Ajuda do `?`: a lista de atalhos sai do registro de ações (ui/acoes.mjs), então não tem como ficar diferente do que existe.
import { el, teclas, dialogoNativo } from "./camada-dom.mjs";
import { listaAtalhos } from "./acoes.mjs";

const GRUPOS = ["geral", "mapa", "menu"];

export function criarAjuda({ contexto }) {
  let ui = null;
  return {
    abrir() {
      const c = contexto(); if (c.app.dialogoAberto()) return;
      if (!ui) {
        ui = dialogoNativo({ classe: "ajuda", rotulo: c.t("ajuda.titulo") });
        ui.corpo = el("div", { class: "aCorpo" });
        const fechar = el("button", { class: "pFecha", type: "button", "aria-label": c.t("common.close") }, el("kbd", { texto: "Esc" }));
        fechar.onclick = () => ui.fechar();
        ui.d.append(el("div", { class: "aTopo" }, el("h2", { texto: c.t("ajuda.titulo") }), fechar), ui.corpo);
      }
      const todos = listaAtalhos(c);
      ui.corpo.replaceChildren(...GRUPOS.map((g) => {
        const itens = todos.filter((a) => a.grupo === g); if (!itens.length) return null;
        return el("section", { class: "aGrupo", "aria-labelledby": `ajuda-g-${g}` }, el("h3", { id: `ajuda-g-${g}`, texto: c.t(`ajuda.grupo.${g}`) }),
          el("dl", {}, itens.map((a) => el("div", { class: "aLinha" }, el("dt", {}, a.teclas.flatMap((k, i) => [i ? el("span", { class: "ou", texto: c.t("ajuda.ou") }) : null, teclas(k)])), el("dd", { texto: a.rotulo })))));
      }));
      ui.abrir();
      ui.d.querySelector(".pFecha").focus({ preventScroll: true });
    },
    fechar() { ui?.fechar(); },
  };
}

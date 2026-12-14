// Peças de DOM das três camadas (paleta, menu, ajuda). Tudo entra por textContent/atributo: nenhum HTML montado a partir de dado,
// então título de nó (dado não confiável) nunca vira marcação.
export function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "texto") e.textContent = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat().filter(Boolean));
  return e;
}

/** <kbd> por tecla, juntas num span. */
export const teclas = (lista) => el("span", { class: "teclas" }, lista.map((t) => el("kbd", { texto: t })));

/** Texto com o trecho que casou em <mark> (faixas = [[ini, fim], …] no texto original). */
export function destacado(texto, faixas) {
  if (!faixas?.length) return document.createTextNode(texto);
  const f = document.createDocumentFragment();
  let i = 0;
  for (const [a, b] of faixas) { if (a > i) f.append(texto.slice(i, a)); f.append(el("mark", { texto: texto.slice(a, b) })); i = b; }
  if (i < texto.length) f.append(texto.slice(i));
  return f;
}

/** <dialog> nativo da camada: o teclado dentro dele não vaza pros atalhos da página (Esc não fecha o painel, "f" não foca), e o foco volta a quem abriu. */
export function dialogoNativo({ classe, rotulo }) {
  const d = el("dialog", { class: `camada ${classe}`, "aria-label": rotulo });
  let gatilho = null;
  d.addEventListener("keydown", (e) => e.stopPropagation());
  d.addEventListener("click", (e) => { if (e.target !== d || !e.clientX) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); }); // clique no véu, fora da caixa
  d.addEventListener("close", () => { const g = gatilho; gatilho = null; if (g?.isConnected && (document.activeElement === document.body || !document.activeElement)) g.focus({ preventScroll: true }); });
  document.body.append(d);
  return { d, abrir() { gatilho = document.activeElement; d.showModal(); }, fechar() { d.close(); } };
}

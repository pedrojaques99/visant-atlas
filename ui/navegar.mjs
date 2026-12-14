// Navegação do canvas, como num editor de design: o force-graph já dá arrastar o fundo, roda do mouse = zoom e pinça no toque.
// Aqui entra o resto que a mão espera:
//  · botão do meio (roda clicada) arrastando = mover o mapa, de qualquer ponto, até em cima de um nó
//  · Espaço segurado + arrastar = mover (cursor de mão)
//  · trackpad: dois dedos movem o mapa, pinça (ctrl+roda) dá zoom no ponto do cursor
//  · Shift+roda = mover na horizontal; Ctrl+roda = zoom no cursor (mouse também)
//  · toque: segurar o dedo parado abre o menu do item (ou do mapa, no vazio)
//  · teclado com o mapa em foco: setas movem (Shift = passo maior), + e − dão zoom no centro
// A roda comum do mouse segue sendo zoom (padrão de mapa); só o trackpad vira "mover".
const ehCampo = (e) => !!e.target?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable=true], [contenteditable=plaintext-only], dialog[open], [popover]:popover-open");

export function ligarNavegacao(G, el, { ativo = () => true, segurar = null, minZoom = 0.06, maxZoom = 12 } = {}) {
  const centro = () => { const r = el.getBoundingClientRect(); return G.screen2GraphCoords(r.width / 2, r.height / 2); };
  const mover = (dx, dy) => { const k = G.zoom(), c = centro(); G.centerAt(c.x - dx / k, c.y - dy / k); };
  const zoomEm = (fator, sx, sy, ms = 0) => {
    const k = G.zoom(), k2 = Math.min(maxZoom, Math.max(minZoom, k * fator)); if (k2 === k) return;
    const p = G.screen2GraphCoords(sx, sy), c = centro(), s = k / k2;
    G.zoom(k2, ms); G.centerAt(p.x + (c.x - p.x) * s, p.y + (c.y - p.y) * s, ms);
  };

  // ---- arrastar com o botão do meio ou com Espaço ----
  let espaco = false, arrasto = null;
  const cursor = () => el.classList.toggle("mao", espaco || !!arrasto), segurando = () => el.classList.toggle("segurando", !!arrasto);
  addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat || ehCampo(e) || !ativo()) return;
    if (document.activeElement && document.activeElement !== document.body && !el.contains(document.activeElement)) return; // espaço num botão continua clicando o botão
    e.preventDefault(); espaco = true; cursor();
  });
  addEventListener("keyup", (e) => { if (e.code === "Space") { espaco = false; cursor(); } });
  addEventListener("blur", () => { espaco = false; arrasto = null; cursor(); segurando(); });

  const comecar = (e) => {
    if (!ativo() || !(e.button === 1 || (e.button === 0 && espaco))) return;
    e.preventDefault(); e.stopPropagation(); // nem o d3-zoom nem o arrasto de nó pegam: quem move é a mão
    arrasto = { x: e.clientX, y: e.clientY, id: e.pointerId };
    el.setPointerCapture?.(e.pointerId); cursor(); segurando();
  };
  el.addEventListener("pointerdown", comecar, { capture: true });
  el.addEventListener("mousedown", (e) => { if (e.button === 1 || (e.button === 0 && espaco)) { e.preventDefault(); e.stopPropagation(); } }, { capture: true }); // sem rolagem automática do navegador
  el.addEventListener("auxclick", (e) => e.button === 1 && e.preventDefault());
  el.addEventListener("pointermove", (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    e.stopPropagation(); mover(e.clientX - arrasto.x, e.clientY - arrasto.y); arrasto.x = e.clientX; arrasto.y = e.clientY;
  }, { capture: true });
  const soltar = (e) => { if (!arrasto || e.pointerId !== arrasto.id) return; e.stopPropagation(); arrasto = null; cursor(); segurando(); };
  el.addEventListener("pointerup", soltar, { capture: true });
  el.addEventListener("pointercancel", soltar, { capture: true });
  // o clique que encerra um arrasto com Espaço não abre o nó embaixo
  el.addEventListener("click", (e) => { if (espaco) { e.stopPropagation(); e.preventDefault(); } }, { capture: true });

  // ---- toque: segurar o dedo parado ~½s abre o menu (o botão direito de quem não tem mouse) ----
  let toque = null, engoleClique = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !segurar || !ativo()) return;
    clearTimeout(toque?.t);
    toque = { x: e.clientX, y: e.clientY, t: setTimeout(() => { engoleClique = true; navigator.vibrate?.(8); const r = el.getBoundingClientRect(); segurar({ clientX: toque.x, clientY: toque.y, preventDefault() {} }, toque.x - r.left, toque.y - r.top); toque = null; }, 520) };
  }, { capture: true });
  el.addEventListener("pointermove", (e) => { if (toque && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 8) { clearTimeout(toque.t); toque = null; } }, { capture: true });
  for (const tipo of ["pointerup", "pointercancel"]) el.addEventListener(tipo, () => { if (toque) { clearTimeout(toque.t); toque = null; } }, { capture: true });
  el.addEventListener("click", (e) => { if (engoleClique) { engoleClique = false; e.stopPropagation(); e.preventDefault(); } }, { capture: true });
  el.addEventListener("contextmenu", (e) => { if (engoleClique) e.preventDefault(); }, { capture: true });

  // ---- roda e trackpad ----
  el.addEventListener("wheel", (e) => {
    if (!ativo()) return;
    const r = el.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1, dx = e.deltaX * px, dy = e.deltaY * px;
    const mouse = e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 50 && Number.isInteger(dy)); // roda de mouse: degraus grandes e inteiros
    let fez = true;
    if (e.ctrlKey || e.metaKey) zoomEm(Math.exp(-dy * (mouse ? 0.002 : 0.01)), sx, sy); // pinça do trackpad chega como ctrl+roda
    else if (e.shiftKey) mover(-(dx || dy), 0);
    else if (!mouse) mover(-dx, -dy); // dois dedos no trackpad: mover
    else fez = false; // roda do mouse: o zoom do force-graph
    if (fez) { e.preventDefault(); e.stopPropagation(); }
  }, { capture: true, passive: false });

  // ---- teclado (só com o mapa em foco ou nada focado) ----
  addEventListener("keydown", (e) => {
    if (!ativo() || ehCampo(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement; if (a && a !== document.body && !el.contains(a)) return;
    const passo = e.shiftKey ? 240 : 80, r = el.getBoundingClientRect();
    const mapa = { ArrowLeft: () => mover(passo, 0), ArrowRight: () => mover(-passo, 0), ArrowUp: () => mover(0, passo), ArrowDown: () => mover(0, -passo),
      "+": () => zoomEm(1.3, r.width / 2, r.height / 2, 200), "=": () => zoomEm(1.3, r.width / 2, r.height / 2, 200),
      "-": () => zoomEm(1 / 1.3, r.width / 2, r.height / 2, 200), "_": () => zoomEm(1 / 1.3, r.width / 2, r.height / 2, 200) }[e.key]; // o 0 já é "mostrar tudo" (acoes.mjs)
    if (!mapa) return;
    e.preventDefault(); mapa();
  });

  return { mover, zoomEm };
}

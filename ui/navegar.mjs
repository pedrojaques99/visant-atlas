// Navegação do canvas, como num editor de design: o force-graph dá arrastar o fundo e a pinça no toque; o resto mora aqui.
//  · botão do meio (roda clicada) arrastando = mover o mapa, de qualquer ponto, até em cima de um nó
//  · Espaço segurado + arrastar = mover (cursor de mão)
//  · roda do mouse = zoom suave em degraus finos, preso no ponto do cursor (cada degrau vira um deslizar curto)
//  · trackpad: dois dedos e pinça dão zoom no cursor (pra mover: arrastar, ou Shift+rolar)
//  · Shift+roda = mover na horizontal; Ctrl+roda = zoom no cursor (mouse também)
//  · toque: segurar o dedo parado abre o menu do item (ou do mapa, no vazio)
//  · teclado com o mapa em foco: setas movem (Shift = passo maior), + e − dão zoom no centro
// Movimento: o que a mão está fazendo segue a mão, sem atraso (arrastar, trackpad, pinça). O que vem por consequência desliza:
// soltar um arrasto rápido deixa o mapa correr e frear (inércia), o degrau da roda e as setas chegam num deslizar curto.
// Com "reduzir movimento" no sistema tudo isso vira instantâneo.
const ehCampo = (e) => !!e.target?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable=true], [contenteditable=plaintext-only], dialog[open], [popover]:popover-open");
// degraus de zoom finos: ~9% por clique da roda (100px), ~6% por gesto curto do trackpad, 12% por tecla; segurar/rolar mais = mais degraus
const PASSO_RODA = 0.0009, PASSO_TRACKPAD = 0.006, PASSO_TECLA = 1.12;
const reduzido = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ligarNavegacao(G, el, { ativo = () => true, segurar = null, minZoom = 0.06, maxZoom = 12 } = {}) {
  const tela = () => el.getBoundingClientRect();
  const limita = (k) => Math.min(maxZoom, Math.max(minZoom, k));
  let proprio = 0; // >0 enquanto quem mexe na câmera somos nós (o onZoom não confunde com a mão)
  const aplicar = (k, cx, cy) => { proprio++; if (k !== G.zoom()) G.zoom(k); G.centerAt(cx, cy); proprio--; };

  // ---- câmera com alvo: um laço de quadros aproxima zoom e centro do alvo (exponencial, ~120ms pra chegar) ----
  // zoom é ancorado: o ponto do mapa `ancora` fica sob o ponto de tela `s` durante todo o caminho.
  let alvo = null, inercia = null, laco = 0, ultimo = 0;
  const parar = () => { alvo = null; inercia = null; };
  const passo = (t) => {
    const dt = Math.min(48, t - (ultimo || t)); ultimo = t;
    if (alvo) {
      const a = 1 - Math.exp(-dt / 55), k = G.zoom(), r = tela();
      const k2 = Math.abs(alvo.k - k) / alvo.k < 0.002 ? alvo.k : Math.exp(Math.log(k) + (Math.log(alvo.k) - Math.log(k)) * a);
      let cx, cy;
      if (alvo.ancora) { cx = alvo.ancora.x - (alvo.s.x - r.width / 2) / k2; cy = alvo.ancora.y - (alvo.s.y - r.height / 2) / k2; }
      else { const c = G.centerAt(); cx = c.x + (alvo.cx - c.x) * a; cy = c.y + (alvo.cy - c.y) * a; if (Math.hypot(alvo.cx - cx, alvo.cy - cy) * k2 < 0.3) { cx = alvo.cx; cy = alvo.cy; } }
      aplicar(k2, cx, cy);
      if (k2 === alvo.k && (alvo.ancora || (cx === alvo.cx && cy === alvo.cy))) alvo = null;
    } else if (inercia) {
      const k = G.zoom(), c = G.centerAt();
      aplicar(k, c.x - (inercia.vx * dt) / k, c.y - (inercia.vy * dt) / k);
      const f = Math.pow(0.88, dt / 16); inercia.vx *= f; inercia.vy *= f;
      if (Math.hypot(inercia.vx, inercia.vy) < 0.02) inercia = null;
    }
    laco = alvo || inercia ? requestAnimationFrame(passo) : 0;
    if (!laco) ultimo = 0;
  };
  const rodar = () => { if (!laco) laco = requestAnimationFrame(passo); };

  const mover = (dx, dy) => { parar(); const k = G.zoom(), c = G.centerAt(); aplicar(k, c.x - dx / k, c.y - dy / k); }; // direto: a mão manda
  const deslizar = (dx, dy) => { // por consequência (setas): chega num deslizar curto
    const k = G.zoom(), base = alvo && !alvo.ancora ? alvo : G.centerAt(), cx = (base.cx ?? base.x) - dx / k, cy = (base.cy ?? base.y) - dy / k;
    inercia = null; if (reduzido()) return aplicar(k, cx, cy);
    alvo = { k, cx, cy }; rodar();
  };
  const zoomEm = (fator, sx, sy, suave = true) => {
    const r = tela(), k = G.zoom(), destino = limita((alvo?.ancora ? alvo.k : k) * fator); inercia = null;
    const ancora = G.screen2GraphCoords(sx, sy);
    if (!suave || reduzido()) { alvo = null; return aplicar(destino, ancora.x - (sx - r.width / 2) / destino, ancora.y - (sy - r.height / 2) / destino); }
    alvo = { k: destino, ancora, s: { x: sx, y: sy } }; rodar();
  };

  // ---- inércia do arrasto do fundo (o do force-graph): lê a mão pelo onZoom, solta com a velocidade dos últimos ~80ms ----
  let amostras = [], mao = false;
  el.addEventListener("pointerdown", () => { mao = true; parar(); amostras = []; }, { capture: true });
  addEventListener("pointerup", () => { mao = false; if (!arrasto) el.classList.remove("segurando"); }, { capture: true });
  const lancar = () => {
    const agora = performance.now(), rec = amostras.filter((a) => agora - a.t < 90); amostras = [];
    if (reduzido() || rec.length < 2 || agora - rec.at(-1).t > 40) return; // parou antes de soltar: não corre
    const a = rec[0], b = rec.at(-1), dt = Math.max(8, b.t - a.t), k = G.zoom();
    const vx = ((a.cx - b.cx) * k) / dt, vy = ((a.cy - b.cy) * k) / dt; // px de tela por ms, no sentido da mão
    if (Math.hypot(vx, vy) < 0.15) return;
    inercia = { vx: Math.max(-2.5, Math.min(2.5, vx)), vy: Math.max(-2.5, Math.min(2.5, vy)) }; rodar();
  };
  const anotar = (cx, cy) => { const t = performance.now(); amostras.push({ t, cx, cy }); if (amostras.length > 12) amostras.shift(); };
  G.onZoom((c) => { if (!proprio && mao) { anotar(c.x, c.y); el.classList.add("segurando"); } }); // o force-graph entrega o centro junto da transformação; arrastando o fundo, mão fechada
  G.onZoomEnd(() => { if (!proprio && !arrasto) lancar(); });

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

  el.addEventListener("pointerdown", (e) => {
    if (!ativo() || !(e.button === 1 || (e.button === 0 && espaco))) return;
    e.preventDefault(); e.stopPropagation(); // nem o d3-zoom nem o arrasto de nó pegam: quem move é a mão
    arrasto = { x: e.clientX, y: e.clientY, id: e.pointerId }; parar(); amostras = [];
    el.setPointerCapture?.(e.pointerId); cursor(); segurando();
  }, { capture: true });
  el.addEventListener("mousedown", (e) => { if (e.button === 1 || (e.button === 0 && espaco)) { e.preventDefault(); e.stopPropagation(); } }, { capture: true }); // sem rolagem automática do navegador
  el.addEventListener("auxclick", (e) => e.button === 1 && e.preventDefault());
  el.addEventListener("pointermove", (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    e.stopPropagation(); mover(e.clientX - arrasto.x, e.clientY - arrasto.y); arrasto.x = e.clientX; arrasto.y = e.clientY;
    const c = G.centerAt(); anotar(c.x, c.y);
  }, { capture: true });
  const soltar = (e) => { if (!arrasto || e.pointerId !== arrasto.id) return; e.stopPropagation(); arrasto = null; cursor(); segurando(); lancar(); };
  el.addEventListener("pointerup", soltar, { capture: true });
  el.addEventListener("pointercancel", soltar, { capture: true });
  el.addEventListener("click", (e) => { if (espaco) { e.stopPropagation(); e.preventDefault(); } }, { capture: true }); // o clique que encerra um arrasto com Espaço não abre o nó embaixo

  // ---- toque: segurar o dedo parado ~½s abre o menu (o botão direito de quem não tem mouse) ----
  let toque = null, engoleClique = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !segurar || !ativo()) return;
    clearTimeout(toque?.t);
    toque = { x: e.clientX, y: e.clientY, t: setTimeout(() => { engoleClique = true; navigator.vibrate?.(8); const r = tela(); segurar({ clientX: toque.x, clientY: toque.y, preventDefault() {} }, toque.x - r.left, toque.y - r.top); toque = null; }, 520) };
  }, { capture: true });
  el.addEventListener("pointermove", (e) => { if (toque && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 8) { clearTimeout(toque.t); toque = null; } }, { capture: true });
  for (const tipo of ["pointerup", "pointercancel"]) el.addEventListener(tipo, () => { if (toque) { clearTimeout(toque.t); toque = null; } }, { capture: true });
  el.addEventListener("click", (e) => { if (engoleClique) { engoleClique = false; e.stopPropagation(); e.preventDefault(); } }, { capture: true });
  el.addEventListener("contextmenu", (e) => { if (engoleClique) e.preventDefault(); }, { capture: true });

  // ---- roda e trackpad ----
  el.addEventListener("wheel", (e) => {
    if (!ativo()) return;
    e.preventDefault(); e.stopPropagation(); // a roda é toda nossa (o zoom do d3 era em degraus secos)
    const r = tela(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1, dx = e.deltaX * px, dy = e.deltaY * px;
    const mouse = e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 50 && Number.isInteger(dy)); // roda de mouse: degraus grandes e inteiros
    if (e.ctrlKey || e.metaKey) zoomEm(Math.exp(-dy * (mouse ? PASSO_RODA : PASSO_TRACKPAD)), sx, sy, mouse); // pinça do trackpad chega como ctrl+roda: segue o dedo
    else if (e.shiftKey) mouse ? deslizar(-(dx || dy), 0) : mover(-(dx || dy), 0);
    else zoomEm(Math.exp(-dy * (mouse ? PASSO_RODA : PASSO_TRACKPAD)), sx, sy, mouse); // sem tecla, roda e trackpad são zoom no cursor (o degrau da roda desliza; o trackpad segue o dedo)
  }, { capture: true, passive: false });

  // ---- teclado (só com o mapa em foco ou nada focado) ----
  addEventListener("keydown", (e) => {
    if (!ativo() || ehCampo(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement; if (a && a !== document.body && !el.contains(a)) return;
    const p = e.shiftKey ? 320 : 120, r = tela(), meio = [r.width / 2, r.height / 2];
    const acao = { ArrowLeft: () => deslizar(p, 0), ArrowRight: () => deslizar(-p, 0), ArrowUp: () => deslizar(0, p), ArrowDown: () => deslizar(0, -p),
      "+": () => zoomEm(PASSO_TECLA, ...meio), "=": () => zoomEm(PASSO_TECLA, ...meio), "-": () => zoomEm(1 / PASSO_TECLA, ...meio), "_": () => zoomEm(1 / PASSO_TECLA, ...meio) }[e.key]; // o 0 já é "mostrar tudo" (acoes.mjs)
    if (!acao) return;
    e.preventDefault(); acao();
  });

  return { mover, deslizar, zoomEm, parar };
}

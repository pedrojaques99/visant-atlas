// gerado por scripts/vanilla-e.mjs a partir de registry/visant/vanilla/kanban.js; edite a fonte, não este
/**
 * <visant-kanban>: o kanban da casa sem React, como custom element que MELHORA colunas já desenhadas.
 *
 * O app desenha as colunas e os cards do jeito dele (ícone, chips, i18n); esta peça só dá o gesto:
 * arrastar (mouse, toque, caneta), reordenar, mover entre colunas com regra de quem aceita o quê,
 * pouso visível, teclado (Alt+setas) e anúncio pra leitor de tela. O arrasto é do SortableJS
 * (validado, com fallback de toque); nada de DnD escrito à mão.
 *
 *   <visant-kanban>
 *     <section data-col="review" data-label="Em aprovação" data-accepts="tarefa">
 *       <h3>Em aprovação</h3>
 *       <div data-list>
 *         <button data-id="T-1" data-kind="tarefa">…</button>
 *       </div>
 *     </section>
 *   </visant-kanban>
 *
 * Regras:
 * - `data-accepts` na coluna: tipos (data-kind) que ela recebe de OUTRA coluna, separados por espaço;
 *   `*` aceita tudo; ausente ou vazio, não recebe nada. Reordenar dentro da própria coluna vale sempre
 *   (desligue com data-sort="false").
 * - Card com `data-fixo` não arrasta. Só filhos com `data-id` são cards.
 *
 * Evento `visant-refuse` (bubbles): {id, kind, to, label} quando o card é solto sobre coluna que não aceita;
 * o card volta sozinho, o app decide se explica.
 *
 * Evento `visant-move` (bubbles, cancelable), disparado depois do gesto. Não é `move`: o SortableJS
 * já dispara um `move` nativo nas listas, que borbulha até aqui sem `detail`.
 *   detail = { id, kind, from, to, index, oldIndex, item, revert() }
 *   preventDefault() desfaz na hora; `revert()` desfaz depois (ex.: o servidor recusou).
 *
 * Rótulos: o leitor de tela ouve `data-label` do card e da coluna (senão o texto). Textos em
 * `el.textos = { voltou, posicao, semColuna }` (padrão em português).
 *
 * Tokens: --foreground, --border, --dur-base, --ease-out (e --kb-* por cima).
 */
import Sortable from "https://esm.sh/sortablejs@1.15.7";

const CSS = `
:where(visant-kanban) { display: contents; }
:where(visant-kanban) :where([data-id]:not([data-fixo])) { cursor: grab; touch-action: manipulation; }
:where(visant-kanban.vk-arrastando) :where([data-id]) { cursor: grabbing; }
/* pegar: afunda um tico antes de levantar (o press da casa) */
:where(visant-kanban) :where(.vk-pego) { scale: .98; transition: scale var(--dur-press, 120ms) var(--ease-out, ease); }
/* o buraco onde o card vai cair: um rebaixo, não um fantasma meio-transparente */
:where(visant-kanban) :where(.vk-buraco) { background: var(--kb-slot, color-mix(in srgb, var(--foreground, CanvasText) 5%, transparent)) !important;
  box-shadow: inset 0 0 0 1px var(--kb-slot-line, color-mix(in srgb, var(--foreground, CanvasText) 14%, transparent)) !important; }
:where(visant-kanban) :where(.vk-buraco) > * { visibility: hidden; }
/* o card na mão: levanta, inclina um tico (rotate/scale são propriedades soltas: o Sortable usa transform pra posicionar) */
:where(.vk-arrasto) { rotate: 1.5deg; scale: 1.02; opacity: 1 !important; cursor: grabbing;
  box-shadow: 0 18px 40px -12px color-mix(in srgb, black 65%, transparent), 0 0 0 1px var(--kb-line, color-mix(in srgb, var(--foreground, CanvasText) 12%, transparent)) !important; }
/* durante o gesto, coluna que não aceita recua; a que aceita ganha um fundo de chegada */
:where(visant-kanban.vk-arrastando) :where([data-col].vk-recusa) { opacity: .42; transition: opacity var(--dur-base, 200ms) var(--ease-out, ease); }
:where(visant-kanban.vk-arrastando) :where([data-col].vk-aceita) :where([data-list]) { border-radius: 12px;
  background: color-mix(in srgb, var(--foreground, CanvasText) 3%, transparent); transition: background var(--dur-base, 200ms) var(--ease-out, ease); }
/* pousou: um anel que acende e some, sem mexer no layout. EXCEÇÃO a motion/slow-ui-duration: 600ms é um aviso que se apaga sozinho, não bloqueia nem responde a gesto */
@keyframes vk-pouso { from { box-shadow: 0 0 0 2px var(--kb-land, color-mix(in srgb, var(--foreground, CanvasText) 55%, transparent)); } to { box-shadow: 0 0 0 2px transparent; } }
:where(visant-kanban) :where(.vk-pousou) { animation: vk-pouso 600ms var(--ease-out, ease) 1; }
:where(visant-kanban) :where(.vk-voltou) { animation: vk-pouso 600ms var(--ease-out, ease) 1; --kb-land: color-mix(in srgb, var(--destructive, tomato) 70%, transparent); }
:where(.vk-fala) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { :where(.vk-arrasto) { rotate: none; scale: none; } :where(visant-kanban) :where(.vk-pousou, .vk-voltou) { animation-duration: 1ms; } }
`;

let estiloPosto = false;
function porEstilo() {
  if (estiloPosto || typeof document === "undefined") return;
  estiloPosto = true;
  const s = new CSSStyleSheet();
  s.replaceSync(CSS);
  document.adoptedStyleSheets = [s, ...document.adoptedStyleSheets];
}

let seq = 0;
const TEXTOS = { voltou: "{card}: voltou", posicao: "{card}: posição {n}", moveu: "{card} → {col}", semColuna: "{card}: nenhuma coluna aceita para este lado" };
const fmt = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

export class VisantKanban extends HTMLElement {
  connectedCallback() {
    porEstilo();
    if (this._pronto) return;
    this._pronto = true;
    this.textos = { ...TEXTOS, ...(this.textos || {}) };
    this._grupo = `vk-${++seq}`;
    this._sortables = [];
    this._fala = Object.assign(document.createElement("div"), { className: "vk-fala" });
    this._fala.setAttribute("aria-live", "polite");
    document.body.append(this._fala);
    new MutationObserver(() => this._montar()).observe(this, { childList: true });
    this.addEventListener("keydown", (e) => this._tecla(e));
    this._montar();
  }

  disconnectedCallback() {
    for (const s of this._sortables) s.destroy();
    this._sortables = [];
    this._fala?.remove();
    this._pronto = false;
  }

  _colunas() { return [...this.querySelectorAll("[data-col]")]; }
  _lista(col) { return col.querySelector("[data-list]") || col; }
  _colDe(el) { return el.closest("[data-col]"); }
  _cards(lista) { return [...lista.children].filter((c) => c.matches("[data-id]")); }
  _aceita(col, card) {
    const a = (col.dataset.accepts || "").split(/\s+/).filter(Boolean);
    return a.includes("*") || a.includes(card.dataset.kind);
  }

  _montar() {
    for (const s of this._sortables) s.destroy();
    const css = getComputedStyle(this);
    const ms = parseFloat(css.getPropertyValue("--dur-base")) || 200;
    const ease = css.getPropertyValue("--ease-out").trim() || "cubic-bezier(.23,1,.32,1)";
    this._sortables = this._colunas().map((col) => Sortable.create(this._lista(col), {
      group: { name: this._grupo, pull: true, put: (to, _from, drag) => this._aceita(this._colDe(to.el), drag) },
      sort: col.dataset.sort !== "false",
      draggable: "[data-id]",
      filter: "[data-fixo]",
      preventOnFilter: false, // clique em card fixo continua clique
      animation: ms,
      easing: ease,
      emptyInsertThreshold: 24,
      scroll: true, bubbleScroll: true, scrollSensitivity: 72, scrollSpeed: 14, // perto da borda, a coluna e o quadro rolam
      chosenClass: "vk-pego",
      forceFallback: true, // o card na mão é desenhado por nós (classe .vk-arrasto), igual em todo navegador
      fallbackOnBody: true,
      fallbackTolerance: 4, // até 4px ainda é clique: abrir o card não vira arrasto
      delay: 180, delayOnTouchOnly: true, // no toque, segurar pra pegar; deslizar rola a coluna
      ghostClass: "vk-buraco",
      dragClass: "vk-arrasto",
      fallbackClass: "vk-arrasto",
      onStart: (e) => {
        this.classList.add("vk-arrastando");
        this._mao = null;
        this._segue = (ev) => {
          const c = document.querySelector("body > .vk-arrasto"); if (c) this._mao = c.getBoundingClientRect();
          const t = ev.touches?.[0] || ev; if (t.clientX != null) this._ponto = [t.clientX, t.clientY];
        };
        addEventListener("pointermove", this._segue, { passive: true }); addEventListener("mousemove", this._segue, { passive: true }); addEventListener("touchmove", this._segue, { passive: true });
        const origem = this._colDe(e.from);
        for (const c of this._colunas()) {
          const ok = c === origem ? col.dataset.sort !== "false" : this._aceita(c, e.item);
          c.classList.toggle("vk-aceita", ok); c.classList.toggle("vk-recusa", !ok);
        }
      },
      onEnd: (e) => {
        this.classList.remove("vk-arrastando");
        for (const ev of ["pointermove", "mousemove", "touchmove"]) removeEventListener(ev, this._segue);
        if (this._mao) this._pousar(e.item, this._mao, true);
        // soltou em cima de uma coluna que não aceita: o card volta, e o app ganha a chance de dizer por quê
        const [x, y] = this._ponto || [];
        const recusou = x != null && this._colunas().find((c) => c.classList.contains("vk-recusa") && (({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom)(c.getBoundingClientRect()));
        this._ponto = null;
        for (const c of this._colunas()) c.classList.remove("vk-aceita", "vk-recusa");
        if (recusou) {
          // o caminho até ali pode ter passado por outra coluna (o Sortable deixa o card na última que aceitou):
          // soltar numa coluna que recusa é desistir, o card volta pra origem e nenhum visant-move sai
          if (e.from !== e.to || e.oldDraggableIndex !== e.newDraggableIndex) this._desfazer(e.item, e.from, e.oldDraggableIndex);
          else this._pulso(e.item, "vk-voltou");
          this.dispatchEvent(new CustomEvent("visant-refuse", { bubbles: true, detail: { id: e.item.dataset.id, kind: e.item.dataset.kind, to: recusou.dataset.col, label: recusou.dataset.label || recusou.dataset.col } }));
          return;
        }
        if (e.from === e.to && e.oldDraggableIndex === e.newDraggableIndex) return;
        this._avisar(e.item, e.from, e.to, e.oldDraggableIndex, e.newDraggableIndex);
      },
    }));
  }

  _calmo() { return matchMedia("(prefers-reduced-motion: reduce)").matches; }
  _tempo() { const c = getComputedStyle(this); return { ms: parseFloat(c.getPropertyValue("--dur-base")) || 200, ease: c.getPropertyValue("--ease-out").trim() || "cubic-bezier(.23,1,.32,1)" }; }

  /** Pouso (FLIP): o card sai de onde estava na tela e voa até o lugar novo, em vez de aparecer lá. */
  _pousar(item, de, naMao = false) {
    if (this._calmo()) return;
    const para = item.getBoundingClientRect(), dx = de.left - para.left, dy = de.top - para.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const { ms, ease } = this._tempo();
    const inicio = naMao ? `translate(${dx}px, ${dy}px) rotate(1.5deg) scale(1.02)` : `translate(${dx}px, ${dy}px)`;
    item.animate([{ transform: inicio, zIndex: 5 }, { transform: "none", zIndex: 5 }], { duration: ms + 60, easing: ease });
  }

  /** Muda o DOM e anima o card do lugar antigo pro novo. */
  _moverCom(item, mudar) {
    const foco = item.contains(document.activeElement), antes = item.getBoundingClientRect();
    mudar(); // mover um nó no DOM tira o foco dele: quem estava no teclado não pode perder o lugar
    if (foco) item.focus({ preventScroll: true });
    this._pousar(item, antes);
  }

  /** Põe o card de volta onde estava, voando, com um sinal de que voltou. */
  _desfazer(item, de, i) {
    this._moverCom(item, () => { const irmaos = this._cards(de).filter((c) => c !== item); de.insertBefore(item, irmaos[i] || null); });
    this._pulso(item, "vk-voltou");
  }

  _pulso(item, cls) { item.classList.remove("vk-pousou", "vk-voltou"); void item.offsetWidth; item.classList.add(cls); setTimeout(() => item.classList.remove(cls), 650); }

  _avisar(item, de, para, oldIndex, index) {
    const fromCol = this._colDe(de), toCol = this._colDe(para);
    let desfeito = false;
    const revert = () => { if (desfeito) return; desfeito = true; this._desfazer(item, de, oldIndex); this._falar(fmt(this.textos.voltou, { card: this._rotulo(item) })); };
    const ev = new CustomEvent("visant-move", { bubbles: true, cancelable: true, detail: {
      id: item.dataset.id, kind: item.dataset.kind, from: fromCol?.dataset.col, to: toCol?.dataset.col, index, oldIndex, item, revert } });
    if (!this.dispatchEvent(ev)) return revert();
    this._pulso(item, "vk-pousou");
    const v = { card: this._rotulo(item), n: index + 1, col: this._nomeCol(toCol) };
    this._falar(fmt(fromCol === toCol ? this.textos.posicao : this.textos.moveu, v));
  }

  _rotulo(item) { return item.dataset.label || item.getAttribute("aria-label") || item.textContent.trim().replace(/\s+/g, " ").slice(0, 60); }
  _nomeCol(col) { return col?.dataset.label || col?.dataset.col || ""; }
  _falar(t) { this._fala.textContent = ""; requestAnimationFrame(() => (this._fala.textContent = t)); }

  // Alt+↑/↓ reordena; Alt+←/→ leva pra próxima coluna que aceita (mesma altura, ou o fim).
  _tecla(e) {
    if (!e.altKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const item = e.target.closest?.("[data-id]");
    if (!item || item.hasAttribute("data-fixo") || !this.contains(item)) return;
    e.preventDefault();
    const de = item.parentElement, col = this._colDe(de), cards = this._cards(de), i = cards.indexOf(item);
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (col.dataset.sort === "false") return;
      const j = e.key === "ArrowUp" ? i - 1 : i + 1;
      if (j < 0 || j >= cards.length) return;
      this._moverCom(item, () => de.insertBefore(item, e.key === "ArrowUp" ? cards[j] : cards[j].nextSibling));
      item.focus();
      return this._avisar(item, de, de, i, j);
    }
    const cols = this._colunas(), passo = e.key === "ArrowLeft" ? -1 : 1;
    for (let k = cols.indexOf(col) + passo; k >= 0 && k < cols.length; k += passo) {
      if (!this._aceita(cols[k], item)) continue;
      const para = this._lista(cols[k]), alvo = this._cards(para), j = Math.min(i, alvo.length);
      this._moverCom(item, () => para.insertBefore(item, alvo[j] || null));
      item.focus();
      return this._avisar(item, de, para, i, j);
    }
    this._falar(fmt(this.textos.semColuna, { card: this._rotulo(item) }));
  }
}

if (typeof customElements !== "undefined" && !customElements.get("visant-kanban")) customElements.define("visant-kanban", VisantKanban);

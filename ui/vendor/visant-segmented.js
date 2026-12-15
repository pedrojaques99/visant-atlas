// gerado por scripts/vanilla-e.mjs a partir de registry/visant/vanilla/segmented.js; edite a fonte, não este
/**
 * <visant-segmented>: o segmented-control da casa sem React, como custom element sem dependência.
 *
 * Mesma anatomia da peça React (registry/visant/ui/segmented-control.tsx): UM polegar que anda por
 * `transform`, medido no botão ativo; fio de cabelo entre vizinhos inativos que some ao lado do
 * ativo; roving tabindex (um Tab pro grupo; setas, Home e End trocam).
 *
 * Por que sem Lit: esta peça não desenha dado, ela MELHORA botões que já existem. Os filhos ficam
 * no light DOM com o conteúdo que o app quiser (ícone, contador, texto traduzido), e sem JS
 * continuam botões que funcionam. Lit fica pras peças que renderizam dados (kanban, toast).
 *
 *   <visant-segmented value="lista" aria-label="Visão">
 *     <button value="lista">Lista</button>
 *     <button value="grade"><svg …/> Grade <b>3</b></button>
 *   </visant-segmented>
 *   el.addEventListener("change", (e) => e.detail.value)   // ou el.value = "grade"
 *
 * Atalho: <option value="x">Rótulo</option> vira <button value="x">Rótulo</button>.
 *
 * App que redesenha os botões (innerHTML) e controla o estado sozinho: mande `aria-pressed="true"`
 * no botão ativo e ele vale depois de cada redesenho; as setas disparam `click()` no botão, então o
 * handler do próprio app roda igual ao clique do mouse.
 * React 19: <visant-segmented value={v} onchange={(e) => setV(e.detail.value)}>…</visant-segmented>
 *
 * Atributos: value, size="sm", animation="slide|spring|stretch|fade".
 * Estilo: tudo em :where(), especificidade zero; o app sobrescreve sem !important.
 * Tokens: --muted, --background, --foreground, --muted-foreground, --border, --ring,
 * --dur-base, --dur-fast, --ease-out; e por cima --seg-track, --seg-thumb, --seg-radius, --seg-line,
 * --seg-inset (folga do polegar até a borda), --seg-thumb-radius, --seg-thumb-shadow.
 */
const ATRASO_ESTICA = 70; // ms: no stretch, a borda de trás espera a da frente
const CSS = `
:where(visant-segmented) { --_r: var(--seg-radius, 12px); --_dur: var(--dur-base, 200ms); --_fast: var(--dur-fast, 160ms);
  --_ease: var(--ease-out, cubic-bezier(.23,1,.32,1)); --_line: var(--seg-line, var(--border, color-mix(in srgb, CanvasText 10%, transparent)));
  --_thumb: var(--seg-thumb, var(--background, Canvas));
  position: relative; isolation: isolate; display: inline-flex; align-items: center; padding: 4px; border-radius: var(--_r);
  background: var(--seg-track, color-mix(in srgb, var(--muted, color-mix(in srgb, CanvasText 15%, Canvas)) 50%, transparent)); }
:where(visant-segmented) > :where(button) { all: unset; box-sizing: border-box; position: relative; flex: 1; display: inline-flex;
  align-items: center; justify-content: center; gap: 6px; padding: 6px 12px; border-radius: calc(var(--_r) - 4px); cursor: pointer;
  font: inherit; font-size: 12px; font-weight: 500; line-height: 16px; white-space: nowrap;
  color: var(--muted-foreground, color-mix(in srgb, CanvasText 65%, Canvas)); transition: color var(--_fast) var(--_ease), transform var(--_fast) var(--_ease); }
:where(visant-segmented[size="sm"]) > :where(button) { font-size: 11px; padding: 4px 8px; }
:where(visant-segmented) > :where(button:hover, button[aria-pressed="true"]) { color: var(--foreground, CanvasText); }
:where(visant-segmented) > :where(button:active) { transform: scale(.97); }
:where(visant-segmented) > :where(button:focus-visible) { outline: 2px solid var(--ring, color-mix(in srgb, var(--foreground, CanvasText) 45%, transparent)); outline-offset: 0; }
:where(visant-segmented) > :where(button.vs-fio)::before { content: ""; position: absolute; top: 6px; bottom: 6px; left: 0; width: 1px; background: var(--_line); }
:where(visant-segmented) > :where(.vs-polegar) { position: absolute; z-index: -1; top: var(--seg-inset, 4px); bottom: var(--seg-inset, 4px); left: 0; pointer-events: none;
  width: var(--vs-w, 0); transform: translateX(var(--vs-x, 0)); border-radius: var(--seg-thumb-radius, calc(var(--_r) - 4px)); background: var(--_thumb);
  box-shadow: var(--seg-thumb-shadow, 0 1px 2px color-mix(in srgb, black 12%, transparent), 0 0 0 1px var(--_line)); }
:where(visant-segmented.vs-viva) > :where(.vs-polegar) { transition: transform var(--_dur) var(--_ease), width var(--_dur) var(--_ease); }
:where(visant-segmented.vs-viva[animation="spring"]) > :where(.vs-polegar) { transition-duration: 280ms; transition-timing-function: cubic-bezier(.34,1.36,.64,1); } /* EXCEÇÃO a motion/hardcoded-curve: espelho do EASE_MOLA_CSS de lib/motion */
:where(visant-segmented[animation="stretch"]) > :where(.vs-polegar) { width: auto; transform: none; left: var(--vs-l, 0); right: var(--vs-r, 0); }
:where(visant-segmented.vs-viva[animation="stretch"]) > :where(.vs-polegar) { transition: left var(--_dur) var(--_ease) var(--vs-dl, 0ms), right var(--_dur) var(--_ease) var(--vs-dr, 0ms); }
:where(visant-segmented.vs-viva[animation="fade"]) > :where(.vs-polegar) { transition: opacity var(--_fast) linear; }
:where(visant-segmented.vs-troca[animation="fade"]) > :where(.vs-polegar) { opacity: 0; transition: none; }
@media (pointer: coarse) { :where(visant-segmented) > :where(button)::after { content: ""; position: absolute; inset: -10px 0; } }
@media (prefers-reduced-motion: reduce) { :where(visant-segmented) > * { transition-duration: 1ms !important; } }
`;

let estiloPosto = false;
function porEstilo() {
  if (estiloPosto || typeof document === "undefined") return;
  estiloPosto = true;
  const s = new CSSStyleSheet();
  s.replaceSync(CSS);
  document.adoptedStyleSheets = [s, ...document.adoptedStyleSheets]; // primeiro: o CSS do app vem depois e ganha
}

export class VisantSegmented extends HTMLElement {
  static observedAttributes = ["value"];

  connectedCallback() {
    porEstilo();
    if (this._pronto) return this._medir();
    this._pronto = true;
    for (const o of this.querySelectorAll(":scope > option")) {
      const b = document.createElement("button");
      b.value = o.value; b.innerHTML = o.innerHTML;
      for (const a of ["aria-label", "title"]) if (o.hasAttribute(a)) b.setAttribute(a, o.getAttribute(a));
      o.replaceWith(b);
    }
    for (const b of this._botoes()) b.type = "button";
    this._polegar = Object.assign(document.createElement("span"), { className: "vs-polegar" });
    this._polegar.setAttribute("aria-hidden", "true");
    this.prepend(this._polegar);
    if (!this.hasAttribute("role")) this.setAttribute("role", "group");
    if (!this.hasAttribute("value")) {
      const b = this._botoes().find((x) => x.getAttribute("aria-pressed") === "true") || this._botoes()[0];
      if (b) this.setAttribute("value", this._val(b));
    }
    this.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b && b.parentElement === this && !b.disabled) this._escolher(b);
    });
    this.addEventListener("keydown", (e) => this._tecla(e));
    // botões redesenhados pelo app: o aria-pressed que veio no HTML diz quem é o ativo
    // e o app que marca aria-pressed por conta própria (depois de iniciar, ou sem redesenhar) também vale
    new MutationObserver(() => this._redesenhou()).observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
    this._ro = new ResizeObserver(() => this._medir());
    this._ro.observe(this);
    this._pintar();
    // primeiro desenho sem viagem: só anima depois que já está no lugar
    requestAnimationFrame(() => requestAnimationFrame(() => this.classList.add("vs-viva")));
  }

  disconnectedCallback() { this._ro?.disconnect(); }

  _redesenhou() {
    // fora da página (o app trocou o innerHTML do pai no meio do clique): não mexe. Repor o polegar aqui
    // gera outra mutação, o observador volta, e como "isConnected" nunca vira true a aba congela.
    if (!this.isConnected) return;
    if (this._polegar.parentNode !== this) this.prepend(this._polegar); // innerHTML do app levou o polegar junto
    for (const b of this._botoes()) b.type = "button";
    const marcado = this._botoes().find((b) => b.getAttribute("aria-pressed") === "true");
    if (marcado && this._val(marcado) !== this.value) this.setAttribute("value", this._val(marcado)); // attributeChanged repinta
    else this._pintar();
  }

  attributeChangedCallback(_n, antes, agora) { if (this._pronto && antes !== agora) this._pintar(); }

  get value() { return this.getAttribute("value"); }
  set value(v) { this.setAttribute("value", v); }

  _botoes() { return [...this.children].filter((c) => c.tagName === "BUTTON"); }
  _val(b) { return b.value || b.dataset.value || b.textContent.trim(); }
  _ativo() { const bs = this._botoes(); return Math.max(0, bs.findIndex((b) => this._val(b) === this.value)); }

  _pintar() {
    const bs = this._botoes(), i = this._ativo();
    bs.forEach((b, k) => {
      // só escreve se mudou: o observador de aria-pressed ouviria a própria escrita e entraria em laço
      if (b.getAttribute("aria-pressed") !== String(k === i)) b.setAttribute("aria-pressed", String(k === i));
      b.tabIndex = k === i ? 0 : -1; // compara índice: valor que não bate cai no 0 e o grupo segue tabulável
      b.classList.toggle("vs-fio", k > 0 && k !== i && k - 1 !== i);
      this._ro?.observe(b);
    });
    this._medir();
  }

  _medir() {
    const b = this._botoes()[this._ativo()];
    if (!b || !this._polegar) return;
    const l = b.offsetLeft, w = b.offsetWidth;
    this.style.setProperty("--vs-x", `${l}px`);
    this.style.setProperty("--vs-w", `${w}px`);
    this.style.setProperty("--vs-l", `${l}px`);
    this.style.setProperty("--vs-r", `${this.clientWidth - l - w}px`);
  }

  _escolher(b, foco = false) {
    const v = this._val(b);
    if (v === this.value) return;
    const de = this._ativo(), para = this._botoes().indexOf(b), d = Math.sign(para - de);
    this.style.setProperty("--vs-dl", d > 0 ? `${ATRASO_ESTICA}ms` : "0ms");
    this.style.setProperty("--vs-dr", d < 0 ? `${ATRASO_ESTICA}ms` : "0ms");
    if (this.getAttribute("animation") === "fade") { this.classList.add("vs-troca"); requestAnimationFrame(() => this.classList.remove("vs-troca")); }
    const ev = new CustomEvent("change", { detail: { value: v }, bubbles: true, cancelable: true });
    if (!this.dispatchEvent(ev)) return; // preventDefault() = o app decide (modo controlado)
    this.value = v;
    if (foco) b.focus();
  }

  _tecla(e) {
    const bs = this._botoes().filter((b) => !b.disabled);
    const i = Math.max(0, bs.findIndex((b) => this._val(b) === this.value)), n = bs.length;
    const alvo = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: n - 1 }[e.key];
    if (alvo === undefined || !n) return;
    e.preventDefault();
    const b = bs[(alvo + n) % n];
    b.click(); // o mesmo caminho do mouse: o handler do app roda e o nosso também
    (this._botoes().find((x) => this._val(x) === this._val(b)) || b).focus(); // o app pode ter redesenhado
  }
}

if (typeof customElements !== "undefined" && !customElements.get("visant-segmented")) customElements.define("visant-segmented", VisantSegmented);

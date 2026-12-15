// Desfazer e refazer (Ctrl/⌘+Z, Ctrl/⌘+Shift+Z ou Ctrl+Y): UMA pilha pro mapa inteiro.
// Quem mexe registra { rotulo, desfazer, refazer? }; o botão "desfazer" do toast e o teclado andam na mesma pilha.
// Puro, sem DOM: roda no node:test.
export function criarHistorico({ limite = 40 } = {}) {
  const atras = [], frente = [];
  let ocupado = false; // uma volta por vez: Ctrl+Z segurado não dispara cinco pedidos ao mesmo tempo
  async function rodar(e, campo, para) {
    ocupado = true;
    try { await e[campo](); if (e.refazer) para.push(e); return e; }
    finally { ocupado = false; }
  }
  return {
    /** Guarda o que acabou de acontecer. Mexer de novo apaga o que dava pra refazer (como todo editor). */
    registrar(e) {
      if (typeof e?.desfazer !== "function") return null;
      atras.push(e); if (atras.length > limite) atras.shift();
      frente.length = 0; return e;
    },
    /** Ctrl+Z: volta o último. null quando não há nada (ou já está voltando). */
    async desfazer() { if (ocupado || !atras.length) return null; return rodar(atras.pop(), "desfazer", frente); },
    /** Ctrl+Shift+Z: refaz o último desfeito. */
    async refazer() { if (ocupado || !frente.length) return null; return rodar(frente.pop(), "refazer", atras); },
    /** Desfazer UMA entrada específica (o botão do toast): sai da pilha onde estiver. */
    async desfazerEste(e) {
      const i = atras.indexOf(e); if (ocupado || i < 0) return null;
      atras.splice(i, 1); return rodar(e, "desfazer", frente);
    },
    tamanho: () => ({ atras: atras.length, frente: frente.length }),
  };
}

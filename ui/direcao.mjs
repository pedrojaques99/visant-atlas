// Árvore de direção de arte: lê o mapa de uma marca e organiza as decisões de gosto em eixos
// (cor, tipografia, imagem…). Puro, sem DOM: a UI, o servidor (prompt das sugestões) e o MCP usam o mesmo.
//
// Eixo de um nó, em ordem: o campo `eixo` gravado; o eixo do elemento de marca a que ele se liga;
// o do nó que ele inspira (referência); palavra-chave no título/texto; senão "conceito".
// Fonte da verdade (classe "fonte") fica de fora: diz qual arquivo manda, não como a marca parece.

export const EIXOS = [
  { id: "conceito", icone: "ph:compass", palavras: [] },
  { id: "cor", icone: "ph:palette", palavras: ["cor", "cores", "paleta", "color", "colour", "palette", "azul", "areia", "neon", "dourado", "sand", "blue", "gold"] },
  { id: "tipografia", icone: "ph:text-aa", palavras: ["tipografia", "serif", "serifa", "sans", "grotesk", "letra", "letras", "typeface", "typography", "font", "lettering", "caligrafia"] },
  { id: "logo", icone: "ph:seal", palavras: ["logo", "logotipo", "wordmark", "selo", "seal", "símbolo", "symbol", "monograma", "monogram", "assinatura"] },
  { id: "imagem", icone: "ph:camera", palavras: ["foto", "fotos", "fotografia", "imagem", "imagens", "photo", "photos", "photography", "stock", "ilustração", "illustration"] },
  { id: "grafismo", icone: "ph:shapes", palavras: ["grafismo", "padrão", "pattern", "textura", "texture", "mapa", "map", "grid", "layout", "composição", "linha", "line"] },
  { id: "materia", icone: "ph:package", palavras: ["papel", "paper", "kraft", "material", "acabamento", "finish", "verniz", "relevo", "textura tátil"] },
  { id: "voz", icone: "ph:chat-circle-text", palavras: ["voz", "voice", "naming", "nome", "nomes", "name", "names", "copy", "tagline", "slogan", "tom de voz"] },
];
const POR_ID = Object.fromEntries(EIXOS.map((e) => [e.id, e]));
export const eixoValido = (id) => !!POR_ID[id];

const semAcento = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const RX = Object.fromEntries(EIXOS.filter((e) => e.palavras.length).map((e) => [e.id, new RegExp(`\\b(${e.palavras.map(semAcento).join("|")})\\b`)]));

/** Eixo pelo texto, ou null. O primeiro eixo da lista que bate ganha (cor antes de grafismo: "mapa de cor" é cor). */
export function eixoDoTexto(texto) {
  const t = semAcento(texto);
  for (const e of EIXOS) if (RX[e.id]?.test(t)) return e.id;
  return null;
}

export const ehGosto = (n) => n.tipo === "decisao" && n.classe !== "fonte";

/**
 * @returns {{ conceito: object, ramos: Array, lacunas: string[] }}
 * ramos: um por eixo com conteúdo, na ordem de EIXOS; cada um com vigentes, regras (força "restrição": proibido ou obrigatório), abertas, trocadas,
 * referencias, sugestoes (pendentes de origem "sugestão") e pecas (o que as decisões do eixo moldaram).
 */
export function arvore(mapa) {
  const nos = mapa.nos || [], arestas = mapa.arestas || [];
  const por = new Map(nos.map((n) => [n.id, n]));
  const saem = new Map();
  for (const a of arestas) (saem.get(a.de) || saem.set(a.de, []).get(a.de)).push(a);

  const eixoElemento = new Map(nos.filter((n) => n.tipo === "elemento").map((n) => [n.id, n.eixo || eixoDoTexto(n.titulo) || eixoDoTexto(n.texto)]));
  const memo = new Map();
  const eixoDe = (n, fundo = 0) => {
    if (memo.has(n.id)) return memo.get(n.id);
    let e = eixoValido(n.eixo) ? n.eixo : null;
    for (const a of saem.get(n.id) || []) { if (e) break; if (eixoElemento.get(a.para)) e = eixoElemento.get(a.para); }
    if (!e && n.tipo === "referencia" && fundo < 2) for (const a of saem.get(n.id) || []) { const alvo = por.get(a.para); if (alvo && ehGosto(alvo)) { e = eixoDe(alvo, fundo + 1); if (e !== "conceito") break; } }
    e ||= eixoDoTexto(n.titulo) || eixoDoTexto(`${n.oque || ""} ${n.texto || ""}`) || "conceito"; // o título manda: "Logo" com texto "grotesk" é logo
    memo.set(n.id, e); return e;
  };

  const virou = new Map(arestas.filter((a) => a.tipo === "substitui").map((a) => [a.para, a.de]));
  const ramos = new Map(EIXOS.map((e) => [e.id, { id: e.id, icone: e.icone, vigentes: [], regras: [], abertas: [], trocadas: [], referencias: [], sugestoes: [], pecas: [] }]));
  for (const n of nos) {
    if (n.tipo === "referencia") { ramos.get(eixoDe(n)).referencias.push(n); continue; }
    if (!ehGosto(n)) continue;
    const r = ramos.get(eixoDe(n));
    if (n.status === "substituida") r.trocadas.push({ no: n, virou: por.get(virou.get(n.id) || n.substituidaPor) || null });
    else if (n.status === "aberta") r.abertas.push(n);
    else if (n.forca === "restricao") r.regras.push(n);
    else r.vigentes.push(n);
  }
  for (const p of mapa.pendentes || []) if (p.origem === "sugestão") ramos.get(eixoValido(p.eixo) ? p.eixo : "conceito").sugestoes.push(p);
  for (const r of ramos.values()) {
    const ids = new Set([...r.vigentes, ...r.regras].map((n) => n.id)), vistas = new Set();
    for (const id of ids) for (const a of saem.get(id) || []) { const p = por.get(a.para); if (p?.tipo === "peca" && !vistas.has(p.id)) { vistas.add(p.id); r.pecas.push(p); } }
  }
  const tem = (r) => r.vigentes.length + r.regras.length + r.abertas.length + r.trocadas.length + r.referencias.length + r.sugestoes.length > 0;
  const raiz = nos.find((n) => n.raiz) || {};
  return {
    conceito: { id: raiz.id, titulo: raiz.titulo || mapa.marca, texto: raiz.texto || "" },
    ramos: [...ramos.values()].filter(tem),
    lacunas: EIXOS.map((e) => e.id).filter((id) => id !== "conceito" && !tem(ramos.get(id))),
  };
}

/** Texto compacto da árvore pra um prompt ou pra um agente: o que vale, o que é proibido e o que falta, por eixo. */
export function resumoArvore(mapa) {
  const a = arvore(mapa), item = (n) => `${n.id}: ${n.titulo}${n.oque ? " (" + n.oque + ")" : ""}`;
  return {
    conceito: a.conceito.texto,
    eixos: Object.fromEntries(a.ramos.map((r) => [r.id, {
      vale: r.vigentes.map(item), proibido: r.regras.map(item), emAberto: r.abertas.map(item),
      trocado: r.trocadas.map(({ no, virou }) => `${no.titulo} → ${virou?.titulo || "?"}`),
      referencias: r.referencias.map((n) => `${n.id}: ${n.titulo}${n.texto ? " (" + n.texto + ")" : ""}`),
      sugerido: r.sugestoes.map((s) => s.titulo),
    }])),
    semDirecao: a.lacunas,
  };
}

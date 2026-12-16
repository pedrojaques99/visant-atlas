// Relações sugeridas pra um item que acabou de entrar no mapa: com que projeto, conceito, elemento, peça ou referência
// ele combina, e por quê. Puro (sem rede, sem disco): recebe o mapa já com imgTags/imgCores aplicados.
// Cada candidato é visto pelo que diz de si e pelo que tem em volta (um projeto é o texto dele + as imagens ligadas nele).
// Nota = palavras em comum (pesadas por raridade no mapa, idf) + paleta próxima; o motivo vem nas palavras do próprio mapa.
import { paletaAgregada } from "../ui/design.mjs";
import { afinidadeCor } from "./sugerir-refs.mjs";

const PARADAS = new Set(["para", "com", "uma", "uns", "das", "dos", "que", "por", "mais", "como", "sem", "sobre", "entre", "este", "essa", "esse", "isso", "the", "and", "with", "for", "from", "this", "that", "image", "imagem", "foto", "photo", "design", "marca", "brand", "visual"]);
const sem = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Palavras (forma sem acento → como foi escrita, a primeira vez). */
function palavras(...textos) {
  const m = new Map();
  for (const t of textos) for (const w of String(t || "").toLowerCase().split(/[^\p{L}0-9]+/u)) {
    if (w.length < 4 || PARADAS.has(sem(w)) || /^\d+$/.test(w)) continue;
    const k = sem(w).replace(/(s|es)$/, ""); if (!m.has(k)) m.set(k, w); // plural simples: "madeiras" = "madeira"
  }
  return m;
}
const textoDo = (n) => [n.titulo, n.texto, n.imgDescricao, ...Object.values(n.imgTags || {}).flat()];
export const TIPOS_ALVO = ["projeto", "elemento", "peca", "referencia"];
const ehConceito = (n) => n.tipo === "nota" && n.sub === "conceito";

/** Tipo da ligação do item novo pro candidato (o que o grafo já sabe desenhar). */
export const tipoLigacao = (alvo) => (alvo.tipo === "referencia" ? "compartilha" : ehConceito(alvo) ? "anota" : "inspira");

/**
 * Até `n` candidatos do `mapa` pro `item` (um nó, mesmo que ainda não esteja no mapa), do mais forte pro mais fraco:
 * [{ id, titulo, tipo, nota 0..1, motivos: [palavras], cor 0..1, ligacao }]. `forte: true` nos que já vêm marcados.
 */
export function relacoesSugeridas(item, mapa, { n = 6 } = {}) {
  const porId = new Map(mapa.nos.map((x) => [x.id, x])), viz = new Map();
  for (const a of mapa.arestas || []) { for (const [x, y] of [[a.de, a.para], [a.para, a.de]]) { if (!viz.has(x)) viz.set(x, []); viz.get(x).push(y); } }
  const cands = mapa.nos.filter((x) => x.id !== item.id && !x.raiz && !x.raizMarca && x.status !== "substituida" && (TIPOS_ALVO.includes(x.tipo) || ehConceito(x)));
  if (!cands.length) return [];
  // perfil de cada candidato: ele + o que está ligado nele (vizinhos com imagem contam pela leitura da imagem)
  const perfis = cands.map((c) => {
    const vs = (viz.get(c.id) || []).map((id) => porId.get(id)).filter(Boolean).filter((v) => !v.raiz && !v.raizMarca);
    const juntos = c.tipo === "projeto" || ehConceito(c) ? vs : [];
    return { c, ws: palavras(...textoDo(c), ...juntos.flatMap((v) => [v.titulo, ...Object.values(v.imgTags || {}).flat()])), cores: paletaAgregada([c, ...juntos].filter((v) => v.imgCores?.length), 6) };
  });
  const df = new Map(); for (const p of perfis) for (const k of p.ws.keys()) df.set(k, (df.get(k) || 0) + 1);
  const idf = (k) => Math.log(1 + perfis.length / (df.get(k) || 1));
  const meu = palavras(...textoDo(item)), totMeu = [...meu.keys()].reduce((s, k) => s + idf(k), 0) || 1;
  const notas = perfis.map(({ c, ws, cores }) => {
    const comuns = [...meu.keys()].filter((k) => ws.has(k)).sort((a, b) => idf(b) - idf(a));
    const txt = Math.min(1, comuns.reduce((s, k) => s + idf(k), 0) / totMeu * 1.6);
    const cor = item.imgCores?.length && cores.length ? afinidadeCor(item.imgCores, cores) : 0;
    const nota = cor ? 0.65 * txt + 0.35 * cor : txt;
    const motivos = comuns.slice(0, 3).map((k) => meu.get(k));
    if (cor >= 0.75) motivos.push("paleta próxima");
    return { id: c.id, titulo: c.titulo, tipo: ehConceito(c) ? "conceito" : c.tipo, nota: +nota.toFixed(3), cor: +cor.toFixed(2), motivos, ligacao: tipoLigacao(c) };
  }).filter((x) => x.motivos.length && x.nota >= 0.12).sort((a, b) => b.nota - a.nota);
  // variedade: no máximo 3 referências; projeto e conceito primeiro quando empatam (dizem mais onde o item mora)
  const saida = [], refs = { n: 0 };
  for (const x of notas) { if (x.tipo === "referencia" && refs.n >= 3) continue; if (x.tipo === "referencia") refs.n++; saida.push(x); if (saida.length >= n) break; }
  const topo = saida[0]?.nota || 0;
  for (const x of saida) x.forte = x.nota >= 0.35 && x.nota >= topo * 0.7;
  return saida;
}

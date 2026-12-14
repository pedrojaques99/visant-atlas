// Notas: o que as pessoas fazem em cima de um item (renomear, marcar, grifar, ocultar, comentar, mencionar),
// guardado à parte em dados/_notas.json. Não mexe no mapa, no board nem no Linear: o sync nunca apaga isso, e tudo tem volta.
// Puro (sem fs): o servidor lê e grava; aqui só as regras.

import { GRIFOS, chaveDo } from "../ui/notas.mjs";
export { GRIFOS, chaveDo };
const MAX_NOME = 120, MAX_TEXTO = 4000, MAX_COMENTARIOS = 500;

export const chaveValida = (k) => typeof k === "string" && k.length <= 200 && /^[\w.@:-]+$/.test(k);

/** Marca dona da chave (pra conferir acesso): `roane:raiz` → roane; tarefa → cliente dela no board; pessoa/lição → null (agência). */
export function marcaDaChave(chave, board) {
  if (/^(p|l):/.test(chave)) return null;
  if (chave.includes(":")) return chave.split(":")[0];
  const t = (board?.tarefas || []).find((x) => x.id === chave);
  if (t?.cliente) return board.clientes?.find((c) => c.id === t.cliente)?.mapa || t.cliente;
  const j = (board?.jobs || []).find((x) => x.id === chave);
  if (j?.cliente) return board.clientes?.find((c) => c.id === j.cliente)?.mapa || j.cliente;
  return null;
}

const limpo = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max);

/** Aplica uma mudança simples (nome, marcado, grifo, oculto, fichaOculta ±). Devolve a nota nova (ou null se ficou vazia). */
export function mudar(nota = {}, mud = {}) {
  const n = { ...nota, fichaOculta: [...(nota.fichaOculta || [])], comentarios: [...(nota.comentarios || [])] };
  if ("nome" in mud) { const v = limpo(mud.nome, MAX_NOME); if (v) n.nome = v; else delete n.nome; }
  if ("marcado" in mud) { if (mud.marcado) n.marcado = true; else delete n.marcado; }
  if ("grifo" in mud) { if (GRIFOS.includes(mud.grifo)) n.grifo = mud.grifo; else delete n.grifo; }
  if ("oculto" in mud) { if (mud.oculto) n.oculto = true; else delete n.oculto; }
  const item = (v) => (typeof v === "string" && v.length <= 300 && /^(deal|contrato|proposta|peca|link):/.test(v) ? v : null);
  if (item(mud.ocultarFicha) && !n.fichaOculta.includes(mud.ocultarFicha)) n.fichaOculta.push(mud.ocultarFicha);
  if (item(mud.mostrarFicha)) n.fichaOculta = n.fichaOculta.filter((x) => x !== mud.mostrarFicha);
  if (!n.fichaOculta.length) delete n.fichaOculta;
  if (!n.comentarios.length) delete n.comentarios;
  return Object.keys(n).length ? n : null;
}

/** Ids das pessoas citadas com @: casa `@Nome` (ou um apelido em `casa`) sem acento nem caixa. */
export function mencoes(texto, pessoas = []) {
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const t = norm(texto), achou = new Set();
  for (const p of pessoas) for (const nome of [p.nome, ...(p.casa || [])].filter(Boolean)) {
    const n = norm(nome).trim(); if (!n) continue;
    if (new RegExp(`(^|\\s)@${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(t)) achou.add(p.id);
  }
  return [...achou];
}

/** Novo comentário (texto limpo, menções resolvidas). */
export function comentar(nota = {}, { texto, autor, pessoas, agora = new Date(), id }) {
  const tx = limpo(texto, MAX_TEXTO);
  if (!tx) throw Object.assign(new Error("Comentário vazio."), { status: 400 });
  const lista = nota.comentarios || [];
  if (lista.length >= MAX_COMENTARIOS) throw Object.assign(new Error("Comentários demais neste item."), { status: 413 });
  const c = { id: id || Math.random().toString(36).slice(2, 10), autor: { pessoa: autor?.pessoa || null, nome: limpo(autor?.nome || "Alguém", 80) }, texto: tx, quando: agora.toISOString(), mencoes: mencoes(tx, pessoas) };
  return { nota: { ...nota, comentarios: [...lista, c] }, comentario: c };
}

/** Tira um comentário: só o autor ou quem pode tudo. */
export function descomentar(nota = {}, id, { pessoa, admin }) {
  const c = (nota.comentarios || []).find((x) => x.id === id);
  if (!c) throw Object.assign(new Error("Comentário não existe."), { status: 404 });
  if (!admin && (!pessoa || c.autor?.pessoa !== pessoa)) throw Object.assign(new Error("Só quem escreveu apaga o comentário."), { status: 403 });
  return mudar({ ...nota, comentarios: nota.comentarios.filter((x) => x.id !== id) }, {});
}

/** Veste o mapa com as notas: cada nó ganha `nota` (e `titulo` renomeado, com `tituloOriginal`); ocultos saem
 *  (e vão pra `ocultos`, pra dar volta). Não muta a entrada. */
export function aplicarNotas(mapa, notas, slug) {
  if (!notas || !Object.keys(notas).length) return mapa;
  const ocultos = [], nos = [];
  // arquivar a marca (o selo dela na agência) leva junto tudo o que é dela naquele mapa; restaurar o selo traz tudo de volta
  const arquivadas = new Set(mapa.nos.filter((n) => n.raizMarca && n.marca && notas[chaveDo(n, slug)]?.oculto).map((n) => n.marca));
  for (const n of mapa.nos) {
    if (!n.raiz && !n.raizMarca && arquivadas.has(n.marca)) continue;
    const k = chaveDo(n, slug), nota = k && notas[k];
    if (!nota) { nos.push(n); continue; }
    const v = { ...n, nota: { ...nota, chave: k } };
    if (nota.nome && nota.nome !== n.titulo) Object.assign(v, { titulo: nota.nome, tituloOriginal: n.titulo });
    if (nota.oculto && !n.raiz && n.id !== "agencia") { ocultos.push({ id: n.id, chave: k, titulo: v.titulo, tipo: n.tipo }); continue; }
    nos.push(v);
  }
  const ids = new Set(nos.map((n) => n.id));
  return { ...mapa, nos, arestas: mapa.arestas.filter((a) => ids.has(a.de) && ids.has(a.para)), ...(ocultos.length ? { ocultos } : {}) };
}

/** Comentários que citam `pessoa`, mais novos primeiro: [{ chave, ...comentario }]. */
export function mencoesDe(notas, pessoa) {
  if (!pessoa) return [];
  const out = [];
  for (const [chave, n] of Object.entries(notas || {})) for (const c of n.comentarios || []) if (c.mencoes?.includes(pessoa)) out.push({ chave, ...c });
  return out.sort((a, b) => b.quando.localeCompare(a.quando));
}

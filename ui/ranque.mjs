// Busca da paleta: acento dobrado (pt-BR), termos em qualquer ordem, um erro de digitação tolerado, faixas pra destacar o trecho.
// O miolo é o uFuzzy (vendorizado em ui/vendor); aqui só a dobra de acento, o corte e a lista de recentes. Puro: roda no node:test.
import uFuzzy from "./vendor/uFuzzy.mjs";

const uf = new uFuzzy({ intraMode: 1 });
/** minúsculas e sem acento, caractere a caractere: o índice da faixa vale no texto original. */
export const dobrar = (s) => uFuzzy.latinize([String(s ?? "")])[0].toLowerCase();

/** itens: [{ chave, haystack, ... }]. Sem consulta, devolve todos na ordem dada. Com consulta, só os que casam, do melhor pro pior. */
export function buscar(itens, consulta) {
  const q = dobrar(consulta).trim();
  if (!q) return itens.map((item) => ({ item }));
  const palheiro = itens.map((i) => dobrar(i.haystack));
  const [idxs, info, ordem] = uf.search(palheiro, q, 3);
  if (!idxs?.length) return [];
  return (info && ordem ? ordem.map((k) => info.idx[k]) : idxs).map((i) => ({ item: itens[i] }));
}

/** Pares [início, fim) do trecho de `texto` que casa com a consulta (vazio se o texto sozinho não casa). */
export function faixas(texto, consulta) {
  const q = dobrar(consulta).trim();
  if (!q || !texto) return [];
  const [idxs, info] = uf.search([dobrar(texto)], q, 3);
  const r = idxs?.length && info?.ranges?.[0];
  if (!r) return [];
  const pares = []; for (let i = 0; i < r.length; i += 2) pares.push([r[i], r[i + 1]]);
  return pares;
}

export const LIMITES = { recentes: 6, ir: 6, acoes: 8, marcas: 5, nos: 12 };
/**
 * O que a paleta mostra, em grupos. Sem consulta: recentes primeiro, depois ir pra, ações e marcas (nó só quando já foi aberto).
 * Com consulta: só o que casa, e o grupo do melhor resultado vem primeiro. Cada linha leva as faixas pra destacar.
 */
export function agrupar(itens, consulta, recentes = [], limites = LIMITES) {
  const q = String(consulta || "").trim();
  if (!q) {
    const porChave = new Map(itens.map((i) => [i.chave, i]));
    const rec = recentes.map((c) => porChave.get(c)).filter(Boolean).slice(0, limites.recentes);
    const usados = new Set(rec.map((i) => i.chave));
    return [{ grupo: "recentes", itens: rec }, ...["ir", "acoes", "marcas"].map((g) => ({ grupo: g, itens: itens.filter((i) => i.grupo === g && !usados.has(i.chave)).slice(0, limites[g]) }))]
      .filter((g) => g.itens.length).map((g) => ({ grupo: g.grupo, linhas: g.itens.map((item) => ({ item, faixas: [] })) }));
  }
  const ordem = [], por = {};
  for (const { item } of buscar(itens, q)) {
    if (!por[item.grupo]) { por[item.grupo] = []; ordem.push(item.grupo); }
    por[item.grupo].push({ item, faixas: faixas(item.rotulo, q) });
  }
  // quem casa pelo nome vem antes de quem casa só pelo que diz (tag, voz da marca); dentro de cada metade, a ordem do uFuzzy
  return ordem.map((grupo) => ({ grupo, linhas: [...por[grupo].filter((l) => l.faixas.length), ...por[grupo].filter((l) => !l.faixas.length)].slice(0, limites[grupo]) }));
}

/** Recentes: o mais novo na frente, sem repetir, no máximo `max`. */
export const registrarRecente = (lista, chave, max = 8) => [chave, ...(lista || []).filter((c) => c !== chave)].slice(0, max);

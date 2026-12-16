// Uso e gasto (PLAN-uso.md): cada ação de IA ou ingestão vira uma linha em dados/_uso.jsonl do workspace.
// Um ponto só: a rota roda a ação em medir(meta, fn); cada provedor de IA chama anotar() com o gasto que a API devolveu.
// Cada workspace (na nuvem, cada conta) tem o seu arquivo: o isolamento vem de graça.
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ws } from "./lugar.mjs";

const contexto = new AsyncLocalStorage();
export const arqUso = () => join(ws().dados, "_uso.jsonl");

/** Chamado pelos provedores de IA: soma o gasto na ação em andamento (fora de medir(), não faz nada). */
export function anotar({ provedor, modelo, creditos = 0, tokensIn = 0, tokensOut = 0, usd = 0 } = {}) {
  const s = contexto.getStore(); if (!s) return;
  s.chamadas++; s.creditos += +creditos || 0; s.tokensIn += +tokensIn || 0; s.tokensOut += +tokensOut || 0; s.usd += +usd || 0;
  if (provedor) s.provedor = provedor; if (modelo) s.modelo = modelo;
}

/** Roda fn medindo; grava uma linha com { tipo, mapa, quem, cargo } + o gasto anotado. O resultado (ou erro) de fn passa adiante. */
export async function medir(meta, fn) {
  const s = { chamadas: 0, creditos: 0, tokensIn: 0, tokensOut: 0, usd: 0, provedor: meta.provedor, modelo: undefined }, t0 = Date.now();
  let ok = true, erro, itens = meta.itens;
  try {
    const r = await contexto.run(s, fn);
    if (r && typeof r === "object") { if (r.erro && !r.lidas) { ok = false; erro = String(r.erro).slice(0, 80); } if (Number.isFinite(r.lidas)) itens = r.lidas; }
    return r;
  } catch (e) { ok = false; erro = e.codigo || String(e.message).slice(0, 80); throw e; }
  finally { registrar({ ...meta, itens, ok, erro, ms: Date.now() - t0, ...s }); }
}

/** Grava a linha (nunca derruba a ação: sem disco, perde só o registro). */
export function registrar(ev) {
  try {
    const linha = Object.fromEntries(Object.entries({ em: new Date().toISOString(), ...ev, usd: ev.usd ? +ev.usd.toFixed(5) : undefined }).filter(([, v]) => v !== undefined && v !== "" && v !== 0)); // zero e vazio não ocupam linha
    mkdirSync(ws().dados, { recursive: true }); appendFileSync(arqUso(), JSON.stringify(linha) + "\n");
  } catch { /* registro é bônus */ }
}

/** Linhas dos últimos `dias` (linha quebrada é pulada). */
export function lerUso({ dias = 30, agora = Date.now() } = {}) {
  if (!existsSync(arqUso())) return [];
  const desde = agora - dias * 864e5;
  return readFileSync(arqUso(), "utf8").split("\n").flatMap((l) => { try { const x = JSON.parse(l); return Date.parse(x.em) >= desde ? [x] : []; } catch { return []; } });
}

/** Agregado puro: totais e as quebras por membro, tipo, mapa e dia, do maior gasto pro menor. */
export function resumoUso(evs) {
  const soma = (lista) => lista.reduce((t, x) => ({ acoes: t.acoes + 1, creditos: t.creditos + (x.creditos || 0), tokens: t.tokens + (x.tokensIn || 0) + (x.tokensOut || 0), usd: t.usd + (x.usd || 0), falhas: t.falhas + (x.ok === false ? 1 : 0), itens: t.itens + (x.itens || 0) }), { acoes: 0, creditos: 0, tokens: 0, usd: 0, falhas: 0, itens: 0 });
  const agrupa = (f) => evs.reduce((m, x) => { const k = f(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); return m; }, new Map());
  const por = (chave) => [...agrupa(chave)].map(([k, l]) => ({ chave: k, ...soma(l) })).sort((a, b) => b.creditos - a.creditos || b.tokens - a.tokens || b.acoes - a.acoes);
  return {
    total: soma(evs),
    membro: por((x) => x.quem || x.cargo || "—"),
    tipo: por((x) => x.tipo || "—"),
    mapa: por((x) => x.mapa || "—"),
    provedor: por((x) => [x.provedor, x.modelo].filter(Boolean).join(" · ") || "sem IA"),
    dia: por((x) => String(x.em).slice(0, 10)).sort((a, b) => a.chave.localeCompare(b.chave)),
  };
}

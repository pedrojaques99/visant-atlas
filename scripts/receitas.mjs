// Receita = como uma ferramenta vira tarefas no Atlas. Mora em receitas/<nome>.json; o conector do
// atlas.config.json aponta pra uma receita e pode sobrescrever qualquer campo (args, campos, url...).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "./lugar.mjs";

const DIR = join(RAIZ, "receitas");
export const receitas = () => readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => ({ id: f.slice(0, -5), ...JSON.parse(readFileSync(join(DIR, f), "utf8")) }));
export function receita(id) { const f = join(DIR, `${id}.json`); return existsSync(f) ? { id, ...JSON.parse(readFileSync(f, "utf8")) } : null; }

/** Conector do config + receita dele, o config vencendo campo a campo. */
export function resolver(c) {
  const r = c.receita ? receita(c.receita) || {} : {};
  return { ...r, ...c, tarefas: r.tarefas || c.tarefas ? { ...r.tarefas, ...c.tarefas, args: { ...r.tarefas?.args, ...c.tarefas?.args }, campos: { ...r.tarefas?.campos, ...c.tarefas?.campos } } : undefined };
}

/** Lê "a.b.c" num objeto; se der em objeto com nome/name, usa o nome. */
export function pegar(o, caminho) {
  let v = caminho.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
  if (v && typeof v === "object") v = v.name ?? v.nome ?? v.login ?? v.title ?? JSON.stringify(v);
  return v == null ? undefined : String(v);
}
export const mapear = (itens, campos) => itens.map((it) => Object.fromEntries(Object.entries(campos).map(([k, cam]) => [k, pegar(it, cam)]).filter(([, v]) => v !== undefined && v !== "")));

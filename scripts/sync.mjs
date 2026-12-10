// Sincroniza as tarefas de todos os conectores com "tarefas" no atlas.config.json pra dados/_board.json.
// Mantém o que foi feito à mão em cada tarefa (a `liga` com uma decisão ou peça). Uso: npm run sync [-- <conector>]
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { DADOS, ATLAS, config } from "./lugar.mjs";
import { chamar, fechar } from "./mcp.mjs";
import { resolver, mapear } from "./receitas.mjs";

export async function puxar(c) {
  const t = c.tarefas;
  if (c.arquivo) return mapear(parse(readFileSync(resolve(ATLAS, c.arquivo), "utf8"), { columns: true, skip_empty_lines: true, bom: true }), t.campos);
  const res = await chamar(c.id, t.ferramenta, t.args || {});
  const lista = t.lista ? t.lista.split(".").reduce((x, k) => x?.[k], res) : res;
  if (!Array.isArray(lista)) throw new Error(`${c.id}: a resposta de ${t.ferramenta} não tem uma lista em "${t.lista || "(raiz)"}"`);
  return mapear(lista, t.campos);
}

export function juntar(board, fonte, novas) {
  const antigas = new Map(board.tarefas.filter((x) => x.fonte === fonte).map((x) => [x.id, x]));
  const outras = board.tarefas.filter((x) => x.fonte !== fonte);
  return { ...board, tarefas: [...outras, ...novas.map((n) => ({ ...n, fonte, ...(antigas.get(n.id)?.liga && { liga: antigas.get(n.id).liga }) }))] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const so = process.argv[2];
  const arq = join(DADOS, "_board.json");
  let board = existsSync(arq) ? JSON.parse(readFileSync(arq, "utf8")) : { pessoas: [], clientes: [], jobs: [], tarefas: [] };
  for (const c of config().conectores.map(resolver).filter((c) => c.tarefas && (!so || c.id === so))) {
    try { const n = await puxar(c); board = juntar(board, c.id, n); console.log(`${c.id}: ${n.length} tarefas`); }
    catch (e) { console.error(`${c.id}: ${e.message}`); }
  }
  board.sincronizado = new Date().toISOString();
  writeFileSync(arq + ".tmp", JSON.stringify(board, null, 2)); renameSync(arq + ".tmp", arq);
  await fechar();
}

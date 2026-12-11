// Onde moram os dados de quem usa o Atlas. O código é público; o workspace é privado e fica fora do git.
// Lá dentro: atlas.config.json, dados/, midia/. Todo código lê o workspace por ws(), nunca por caminho fixo.
// - local (padrão): ws() é sempre ATLAS_DIR (padrão ./workspace), como sempre foi.
// - nuvem (ATLAS_MODO=nuvem): cada requisição roda dentro do workspace da conta (noWorkspace), via AsyncLocalStorage.
//   Fora de uma requisição não há workspace: ws() falha em vez de cair num padrão e misturar contas.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, cpSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// .env da raiz (segredos). Nunca é impresso.
for (const l of existsSync(join(RAIZ, ".env")) ? readFileSync(join(RAIZ, ".env"), "utf8").split(/\r?\n/) : []) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

export const NUVEM = process.env.ATLAS_MODO === "nuvem";

/** Os caminhos de um workspace a partir da pasta dele. */
export const workspace = (raiz) => ({ raiz, dados: join(raiz, "dados"), midia: join(raiz, "midia"), configArq: join(raiz, "atlas.config.json"), sessoes: join(raiz, "sessoes-visant.json") });
const LOCAL = workspace(resolve(RAIZ, process.env.ATLAS_DIR || "workspace"));
const atual = new AsyncLocalStorage();

/** O workspace da requisição atual. */
export function ws() {
  const w = atual.getStore();
  if (w) return w;
  if (NUVEM) throw new Error("sem workspace: no modo nuvem todo acesso a dados roda dentro de uma requisição");
  return LOCAL;
}
/** Roda fn dentro do workspace `raiz` (tudo que fn chamar, mesmo depois de um await, vê esse ws()). `extra` vai junto (ex.: tokenVisant). */
export const noWorkspace = (raiz, fn, extra = {}) => atual.run({ ...workspace(raiz), ...extra }, fn);

/** Cria um workspace a partir do exemplo (o mesmo do npm run init). */
export const semear = (raiz) => cpSync(join(RAIZ, "exemplo"), raiz, { recursive: true });

const PADRAO = { org: { nome: "My studio", resumo: "Every brand, task and lesson in one map." }, conectores: [], ia: { provedor: null } };
/** Config do workspace, com padrão pra cada campo que faltar. */
export function config() {
  const arq = ws().configArq, c = existsSync(arq) ? JSON.parse(readFileSync(arq, "utf8")) : {};
  return { ...PADRAO, ...c, org: { ...PADRAO.org, ...c.org }, ia: { ...PADRAO.ia, ...c.ia } };
}

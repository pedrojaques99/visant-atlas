// Onde moram os dados de quem usa o Atlas. O código é público; o workspace é privado e fica fora do git.
// ATLAS_DIR aponta pra ele (padrão: ./workspace). Lá dentro: atlas.config.json, dados/, midia/.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// .env da raiz (segredos). Nunca é impresso.
for (const l of existsSync(join(RAIZ, ".env")) ? readFileSync(join(RAIZ, ".env"), "utf8").split(/\r?\n/) : []) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

export const ATLAS = resolve(RAIZ, process.env.ATLAS_DIR || "workspace");
export const DADOS = join(ATLAS, "dados");
export const MIDIA = join(ATLAS, "midia");
export const CONFIG_ARQ = join(ATLAS, "atlas.config.json");

const PADRAO = { org: { nome: "My studio", resumo: "Every brand, task and lesson in one map." }, conectores: [], ia: { provedor: null } };
/** Config do workspace, com padrão pra cada campo que faltar. */
export function config() {
  const c = existsSync(CONFIG_ARQ) ? JSON.parse(readFileSync(CONFIG_ARQ, "utf8")) : {};
  return { ...PADRAO, ...c, org: { ...PADRAO.org, ...c.org }, ia: { ...PADRAO.ia, ...c.ia } };
}

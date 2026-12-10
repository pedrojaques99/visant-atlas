// Acessos: quem pode ver e fazer o quê. Uma regra só, usada pelo servidor em toda resposta e toda ação. Puro (sem disco).
// Plano: PLAN-acessos.md. Dado que o cargo não vê é podado aqui, nunca só escondido na tela.
import { createHash } from "node:crypto";

export const hashToken = (t) => createHash("sha256").update(String(t)).digest("hex");

/** Quem é a pessoa: { pessoa, cargo, nome, permite:Set }. `pessoa` null = cargo puro (prévia de cargo). */
export function quem(acessos, { pessoa, cargo } = {}) {
  const p = pessoa ? acessos.pessoas[pessoa] : null;
  const c = cargo || p?.cargo;
  const base = acessos.cargos[c];
  if (!base) return null;
  const permite = new Set(base.permite);
  for (const x of p?.permite || []) permite.add(x);
  for (const x of p?.nega || []) permite.delete(x);
  return { pessoa: pessoa || null, cargo: c, nome: base.nome, permite };
}

export const pode = (q, coisa) => !!q?.permite.has(coisa);

/** Pessoa dona do token (o arquivo guarda só o hash). */
export function pessoaDoToken(acessos, token) {
  if (!token) return null;
  const h = hashToken(token);
  return Object.entries(acessos.tokens || {}).find(([, v]) => v.hash === h)?.[0] || null;
}

const CAMPOS_COMERCIAIS = ["deals", "propostas"];
function podarFicha(f, q) {
  if (!f) return f;
  const out = { ...f };
  if (!pode(q, "comercial")) { for (const k of CAMPOS_COMERCIAIS) delete out[k]; out.contratos = (out.contratos || []).map(({ pgto, ...c }) => c); }
  if (!pode(q, "contratos")) delete out.contratos;
  return out;
}

/** Poda um mapa (de marca ou da agência) pro que `q` pode ver. Não muta a entrada. */
export function podarMapa(mapa, q) {
  if (!q) return { ...mapa, nos: [], arestas: [] };
  let nos = mapa.nos.map((n) => (n.ficha ? { ...n, ficha: podarFicha(n.ficha, q) } : n));
  if (!pode(q, "todasMarcas")) {
    // freelancer: só as marcas onde tem tarefa, a agência, ele mesmo e lições aprovadas
    const minhas = new Set(nos.filter((n) => n.tipo === "tarefa" && n.resp === q.pessoa).map((n) => n.marca).filter(Boolean));
    const fica = (n) => n.id === "agencia" || n.id === `p:${q.pessoa}` || (n.tipo === "licao" ? n.status === "aprovada" : n.id.startsWith("p:") ? false : !n.marca || minhas.has(n.marca));
    nos = nos.filter((n) => fica(n) && !(n.tipo === "tarefa" && n.resp !== q.pessoa));
  }
  if (!pode(q, "gosto")) nos = nos.filter((n) => n.tipo !== "decisao");
  const ids = new Set(nos.map((n) => n.id));
  return { ...mapa, nos, arestas: mapa.arestas.filter((a) => ids.has(a.de) && ids.has(a.para)), acesso: { cargo: q.cargo, nome: q.nome, pessoa: q.pessoa, permite: [...q.permite] } };
}

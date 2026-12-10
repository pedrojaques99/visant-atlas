// Quem está pedindo. Na própria máquina (loopback, sem proxy na frente) é o dono, com cargo admin.
// Em qualquer outro lugar, só com o link pessoal: /?t=<token> vira um cookie HttpOnly e o token sai da URL.
// Sem identidade fora da máquina: 401. Regras do que cada um vê e faz: scripts/acessos.mjs.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DADOS } from "./lugar.mjs";
import { quem, pessoaDoToken } from "./acessos.mjs";

const COOKIE = "atlas_t";
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;

export const lerAcessos = () => {
  const f = join(DADOS, "_acessos.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { cargos: { admin: { nome: "Admin", permite: [] } }, pessoas: {}, tokens: {} };
};

/** Pedido feito na própria máquina, sem proxy no meio (um proxy reverso manda X-Forwarded-For). */
export const ehLocal = (req) => LOOPBACK.test(req.socket.remoteAddress || "") && !req.headers["x-forwarded-for"] && !req.headers.forwarded;

const tokenDoCookie = (req) => (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === COOKIE)?.[1];

/** { q, local } onde q é o resultado de quem() ou null. */
export function identificar(req) {
  const acessos = lerAcessos();
  if (ehLocal(req)) {
    const admin = quem(acessos, { cargo: "admin" });
    // o dono na própria máquina pode tudo, mesmo que o _acessos.json ainda não liste nada
    return { q: admin || { pessoa: null, cargo: "admin", nome: "Admin", permite: new Set(Object.values(acessos.cargos).flatMap((c) => c.permite)) }, local: true };
  }
  const pessoa = pessoaDoToken(acessos, tokenDoCookie(req));
  return { q: pessoa ? quem(acessos, { pessoa }) : null, local: false };
}

/** /?t=<token> → grava o cookie e redireciona pra mesma URL sem o token. Devolve true se respondeu. */
export function trocarToken(req, res, url) {
  const t = url.searchParams.get("t");
  if (!t) return false;
  url.searchParams.delete("t");
  const seguro = req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted ? "; Secure" : "";
  res.writeHead(302, { "set-cookie": `${COOKIE}=${encodeURIComponent(t)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${seguro}`, location: url.pathname + url.search, "cache-control": "no-store" });
  res.end();
  return true;
}

/** Pode ver esta marca? Quem não tem "todasMarcas" só vê as marcas onde tem tarefa. */
export function veMarca(q, slug, board) {
  if (!q) return false;
  if (q.permite.has("todasMarcas")) return true;
  return (board.tarefas || []).some((t) => t.resp === q.pessoa && (t.cliente === slug || String(t.liga || "").startsWith(`${slug}:`)));
}

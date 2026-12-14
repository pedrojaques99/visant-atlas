// Quem está pedindo. Na própria máquina (loopback, sem proxy na frente) é o dono, com cargo admin.
// Em qualquer outro lugar, só com o link pessoal: /?t=<token> vira um cookie HttpOnly e o token sai da URL.
// Sem identidade fora da máquina: 401. Na nuvem quem diz se é dono é a sessão Visant (server.mjs → identificar(req, { dono })),
// e o convite traz também o workspace: /?w=<id>&t=<token> (o cookie atlas_w diz em qual workspace o token vale). Regras do que cada um vê e faz: scripts/acessos.mjs.
import { readFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { ws } from "./lugar.mjs";
import { quem, pessoaDoToken, pessoaDoSub } from "./acessos.mjs";

export const COOKIE = "atlas_t", COMO = "atlas_como", WS = "atlas_w", CONVITE = "atlas_convite";
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;

export const lerAcessos = () => {
  const f = join(ws().dados, "_acessos.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { cargos: { admin: { nome: "Admin", permite: [] } }, pessoas: {}, tokens: {} };
};

export const gravarAcessos = (a) => { const f = join(ws().dados, "_acessos.json"); writeFileSync(f + ".tmp", JSON.stringify(a, null, 2)); renameSync(f + ".tmp", f); };

const HOST_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:(\d+))?$/i;
/**
 * Host é a própria máquina na porta em que o Atlas escuta: barra DNS rebinding (um domínio de fora apontado pro 127.0.0.1).
 * Sem porta vale a padrão do http (80), como o navegador entende: "http://localhost" não é o Atlas na 5208.
 */
const hostLocal = (req, host = req.headers.host) => { const m = HOST_LOCAL.exec(String(host || "")); return !!m && Number(m[3] || 80) === req.socket.localPort; };
/** Origin de um pedido local que escreve: só a própria página (http://localhost:<porta>…). */
export const origemLocal = (req) => { try { const o = new URL(req.headers.origin); return o.protocol === "http:" && hostLocal(req, o.host); } catch { return false; } };
/** Pedido feito na própria máquina, sem proxy no meio (um proxy reverso manda X-Forwarded-For), com Host da própria máquina. */
export const ehLocal = (req) => LOOPBACK.test(req.socket.remoteAddress || "") && !req.headers["x-forwarded-for"] && !req.headers.forwarded && hostLocal(req);

export const cookie = (req, nome) => { const v = (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === nome)?.[1]; return v ? decodeURIComponent(v) : null; };

/** Prévia do admin: `v` é um cargo ou uma pessoa de _acessos.json. Devolve o quem() de lá, ou null. */
function previaDe(acessos, v) {
  if (!v) return null;
  if (acessos.cargos[v]) return quem(acessos, { cargo: v });
  if (acessos.pessoas[v]) return quem(acessos, { pessoa: v });
  return null;
}

/**
 * { q, local, previa } onde q é o resultado de quem() ou null.
 * Com o cookie de prévia e a permissão "previa", q passa a ser o cargo (ou a pessoa) da prévia,
 * local vira false e tudo passa pela mesma poda de quem acessa de fora.
 */
export function identificar(req, { dono, sub, porSub } = {}) {
  const acessos = lerAcessos();
  let r;
  if (dono ?? ehLocal(req)) {
    const admin = quem(acessos, { cargo: "admin" });
    // o dono na própria máquina pode tudo, mesmo que o _acessos.json ainda não liste nada
    r = { q: admin || { pessoa: null, cargo: "admin", nome: "Admin", permite: new Set(Object.values(acessos.cargos).flatMap((c) => c.permite)) }, local: true };
  } else {
    // porSub (Bearer na nuvem): o convite aceito por esta conta; senão o link pessoal (cookie) preso a ela
    const pessoa = porSub ? pessoaDoSub(acessos, sub) : pessoaDoToken(acessos, cookie(req, COOKIE), sub);
    r = { q: pessoa ? quem(acessos, { pessoa }) : null, local: false };
  }
  const como = r.q?.permite.has("previa") ? previaDe(acessos, cookie(req, COMO)) : null;
  return como ? { q: como, local: false, previa: { de: r.q, como: cookie(req, COMO) } } : r;
}

/** Quem pode servir de prévia: cargo com todas as marcas vira uma opção; os outros, uma por pessoa (sem pessoa não há tarefa pra mostrar). */
export function opcoesPrevia(acessos, nomeDe = (id) => id) {
  const ops = [];
  for (const [id, c] of Object.entries(acessos.cargos)) {
    if (id === "admin") continue;
    if (c.permite.includes("todasMarcas")) ops.push({ valor: id, cargo: c.nome, nome: c.nome });
    else for (const [p, v] of Object.entries(acessos.pessoas)) if (v.cargo === id) ops.push({ valor: p, cargo: c.nome, nome: nomeDe(p) });
  }
  return ops;
}

/**
 * /?t=<token> → grava o cookie e redireciona pra mesma URL sem o token. Devolve true se respondeu.
 * Na nuvem (`nuvem`), /?w=&t= não abre nada ainda: guarda o convite num cookie curto (atlas_convite) e a página pede
 * pra pessoa aceitar com a conta da Visant dela (POST /api/convite/aceitar), que prende o token àquela conta.
 */
export function trocarToken(req, res, url, { nuvem = false } = {}) {
  const t = url.searchParams.get("t"), como = url.searchParams.get("como"), w = url.searchParams.get("w");
  if (!t && como === null) return false;
  url.searchParams.delete("t"); url.searchParams.delete("como"); url.searchParams.delete("w");
  const seguro = req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted ? "; Secure" : "";
  const cookies = [];
  if (t && nuvem) { if (w && /^[a-f0-9]{32}$/.test(w)) cookies.push(`${CONVITE}=${w}.${encodeURIComponent(t)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${seguro}`); }
  else if (t) cookies.push(`${COOKIE}=${encodeURIComponent(t)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${seguro}`);
  // prévia: dura a sessão do navegador; ?como= vazio encerra
  if (como !== null) cookies.push(como ? `${COMO}=${encodeURIComponent(como)}; HttpOnly; SameSite=Lax; Path=/${seguro}` : `${COMO}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  // Location sempre relativo ao próprio site: "//outro.site" (ou "/.//outro.site", que o URL vira "//") não sai daqui
  res.writeHead(302, { "set-cookie": cookies, location: "/" + url.pathname.replace(/^[/\\]+/, "") + url.search, "cache-control": "no-store" });
  res.end();
  return true;
}

/** Pode ver esta marca? Quem não tem "todasMarcas" só vê as marcas onde tem tarefa. */
export function veMarca(q, slug, board) {
  if (!q) return false;
  if (q.permite.has("todasMarcas")) return true;
  if ((board.clientes || []).some((c) => (c.id === slug || c.mapa === slug) && c.equipe?.includes(q.pessoa))) return true; // integrante do projeto
  return (board.tarefas || []).some((t) => t.resp === q.pessoa && (t.cliente === slug || String(t.liga || "").startsWith(`${slug}:`)));
}

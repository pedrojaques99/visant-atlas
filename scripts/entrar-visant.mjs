// "Entrar com Visant": login OPCIONAL, só pra mostrar quem é (nome e foto). Nada no Atlas depende dele.
// OAuth 2.1 + PKCE, escopo identity, cliente público da casa (visant-atlas, sem segredo).
// Guia da plataforma: visantlabs-os/docs/ENTRAR-COM-VISANT.md.
// - code_verifier fica só na memória do servidor; o navegador recebe só o state (cookie HttpOnly).
// - A troca do code e o /oauth/userinfo acontecem aqui. O access_token é descartado logo depois (o guia
//   manda: login não guarda token). Na sessão fica só o perfil, num arquivo do workspace (fora do git).
// - Por enquanto só na própria máquina: o endereço de volta cadastrado é http://localhost/... (qualquer porta).
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const CLIENT_ID = "visant-atlas";
export const VOLTA = "/api/auth/callback/visant";
const COOKIE_ESTADO = "atlas_visant_estado", COOKIE_SESSAO = "atlas_visant";
const VIDA_ESTADO = 10 * 60 * 1000;
const VIDA_SESSAO = 30 * 24 * 3600 * 1000;

const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256 = (s) => createHash("sha256").update(s).digest();
export const desafio = (verifier) => b64url(sha256(verifier));
const cookie = (req, nome) => { const v = (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === nome)?.[1]; return v ? decodeURIComponent(v) : null; };
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const ir = (res, para, cookies = []) => { res.writeHead(302, { location: para, "cache-control": "no-store", ...(cookies.length && { "set-cookie": cookies }) }); res.end(); };

/**
 * arquivo: onde guardar as sessões (perfil, nunca token). api: base do servidor Visant (VISANT_API troca pra testar local).
 * fetch: injetável nos testes.
 */
export function criarEntrar({ arquivo, api = process.env.VISANT_API || "https://api.visantlabs.com", fetch = globalThis.fetch, agora = Date.now } = {}) {
  const pendentes = new Map(); // state → { verifier, volta, ate }
  const ler = () => { try { return existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, "utf8")) : {}; } catch { return {}; } };
  const gravar = (s) => { mkdirSync(dirname(arquivo), { recursive: true }); writeFileSync(arquivo + ".tmp", JSON.stringify(s, null, 2)); renameSync(arquivo + ".tmp", arquivo); };
  const chave = (sid) => createHash("sha256").update(sid).digest("base64url"); // no arquivo vai o hash do id, não o id do cookie

  function conta(req) {
    const sid = cookie(req, COOKIE_SESSAO); if (!sid) return null;
    const s = ler()[chave(sid)];
    return s && s.ate > agora() ? s.perfil : null;
  }

  /** Responde as rotas de login. Devolve true se respondeu. */
  async function rota(req, res, url, { local }) {
    const p = url.pathname;
    if (p === "/api/auth/visant/eu" && req.method === "GET") return json(res, 200, { disponivel: local, conta: conta(req) }), true;

    if (p === "/api/auth/visant/sair" && req.method === "POST") {
      const sid = cookie(req, COOKIE_SESSAO);
      if (sid) { const s = ler(); if (s[chave(sid)]) { delete s[chave(sid)]; gravar(s); } }
      res.writeHead(204, { "set-cookie": `${COOKIE_SESSAO}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`, "cache-control": "no-store" }); res.end();
      return true;
    }

    if (p === "/api/auth/visant/entrar" && req.method === "GET") {
      if (!local) return json(res, 403, { erro: "Entrar com Visant por enquanto só funciona na própria máquina." }), true;
      const host = String(req.headers.host || "");
      const porta = host.match(/:(\d+)$/)?.[1];
      // o endereço cadastrado é "localhost": vindo de 127.0.0.1, passa pro localhost antes (o cookie do state é por host)
      if (!/^localhost(:\d+)?$/.test(host)) return ir(res, `http://localhost${porta ? ":" + porta : ""}${p}`), true;
      const state = b64url(randomBytes(24)), verifier = b64url(randomBytes(48)), volta = `http://${host}${VOLTA}`;
      for (const [k, v] of pendentes) if (v.ate < agora()) pendentes.delete(k);
      pendentes.set(state, { verifier, volta, ate: agora() + VIDA_ESTADO });
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: volta, response_type: "code", scope: "identity", state, code_challenge: desafio(verifier), code_challenge_method: "S256" });
      return ir(res, `${api}/oauth/authorize?${q}`, [`${COOKIE_ESTADO}=${state}; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=${VIDA_ESTADO / 1000}`]), true;
    }

    if (p === VOLTA && req.method === "GET") {
      const limpa = `${COOKIE_ESTADO}=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0`;
      const state = url.searchParams.get("state"), pend = state && pendentes.get(state);
      if (state) pendentes.delete(state); // state vale uma vez só
      if (url.searchParams.get("error")) return ir(res, `/?visant=${url.searchParams.get("error") === "access_denied" ? "recusado" : "erro"}`, [limpa]), true;
      if (!pend || pend.ate < agora() || cookie(req, COOKIE_ESTADO) !== state || !url.searchParams.get("code")) return ir(res, "/?visant=erro", [limpa]), true;
      try {
        const tk = await fetch(`${api}/oauth/token`, {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code"), code_verifier: pend.verifier, client_id: CLIENT_ID, redirect_uri: pend.volta }),
        });
        if (!tk.ok) throw new Error(`token ${tk.status}`);
        const { access_token } = await tk.json();
        if (!access_token) throw new Error("token sem access_token");
        const ui = await fetch(`${api}/oauth/userinfo`, { headers: { authorization: `Bearer ${access_token}`, accept: "application/json" } });
        if (!ui.ok) throw new Error(`userinfo ${ui.status}`);
        const u = await ui.json();
        if (!u?.sub) throw new Error("userinfo sem sub");
        // a chave é o sub (nunca o e-mail); o token sai de escopo aqui e não é gravado
        const perfil = { sub: String(u.sub), nome: u.name || u.preferred_username || u.email || "", usuario: u.preferred_username || null, email: u.email || null, foto: u.picture || null };
        const sid = b64url(randomBytes(32)), s = ler();
        for (const [k, v] of Object.entries(s)) if (!(v.ate > agora())) delete s[k];
        s[chave(sid)] = { perfil, ate: agora() + VIDA_SESSAO }; gravar(s);
        return ir(res, "/", [limpa, `${COOKIE_SESSAO}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${VIDA_SESSAO / 1000}`]), true;
      } catch (e) {
        console.error("Entrar com Visant falhou:", e.message); // só o status, nunca o token nem o code
        return ir(res, "/?visant=erro", [limpa]), true;
      }
    }
    return false;
  }
  return { rota, conta };
}

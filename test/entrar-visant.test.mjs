// node:test: "Entrar com Visant" sem rede. O fetch é falso; confere PKCE, state, troca no servidor e que token não vai pro disco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarEntrar, desafio, CLIENT_ID } from "../scripts/entrar-visant.mjs";

const API = "https://api.exemplo.test";

function pedido(caminho, { cookie = "", host = "localhost:5208", method = "GET" } = {}) {
  const req = { method, headers: { host, cookie } }, url = new URL(caminho, `http://${host}`);
  const res = { status: 0, headers: {}, corpo: "", writeHead(s, h = {}) { this.status = s; this.headers = h; }, end(c = "") { this.corpo = c; } };
  return { req, res, url };
}
const cookies = (res) => [].concat(res.headers["set-cookie"] || []);
const valorCookie = (res, nome) => cookies(res).find((c) => c.startsWith(nome + "="))?.split(";")[0].slice(nome.length + 1);

function montar(respostas = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-entrar-")), chamadas = [];
  const fetch = async (u, o = {}) => {
    chamadas.push({ u: String(u), o });
    if (String(u).endsWith("/oauth/token")) return respostas.token || { ok: true, status: 200, json: async () => ({ access_token: "AT-SECRETO", token_type: "Bearer", expires_in: 3600, refresh_token: "RT-SECRETO", scope: "identity" }) };
    if (String(u).endsWith("/oauth/userinfo")) return respostas.userinfo || { ok: true, status: 200, json: async () => ({ sub: "abc123", name: "Maria Silva", preferred_username: "maria", email: "maria@exemplo.com", picture: "https://x/y.png" }) };
    throw new Error("url inesperada " + u);
  };
  const arquivo = join(dir, "sessoes-visant.json");
  return { e: criarEntrar({ arquivo, api: API, fetch }), chamadas, arquivo, fim: () => rmSync(dir, { recursive: true, force: true }) };
}

async function comecar(e) {
  const { req, res, url } = pedido("/api/auth/visant/entrar");
  assert.equal(await e.rota(req, res, url, { local: true }), true);
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.location);
  return { loc, state: loc.searchParams.get("state"), ck: valorCookie(res, "atlas_visant_estado"), res };
}

test("entrar redireciona pro authorize com PKCE S256, scope identity e redirect localhost", async () => {
  const { e, fim } = montar();
  const { loc, state, ck, res } = await comecar(e);
  assert.ok(ck && !ck.includes(state), "o cookie de início vai cifrado");
  assert.equal(loc.origin + loc.pathname, `${API}/oauth/authorize`);
  const q = loc.searchParams;
  assert.equal(q.get("client_id"), CLIENT_ID);
  assert.equal(q.get("redirect_uri"), "http://localhost:5208/api/auth/callback/visant");
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("scope"), "identity");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.match(q.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(q.get("state"), state);
  assert.ok(!q.has("code_verifier"));
  assert.match(cookies(res)[0], /HttpOnly; SameSite=Lax; Path=\/api\/auth/);
  fim();
});

test("de 127.0.0.1 passa pro localhost antes (endereço cadastrado é localhost)", async () => {
  const { e, fim } = montar();
  const { req, res, url } = pedido("/api/auth/visant/entrar", { host: "127.0.0.1:5208" });
  await e.rota(req, res, url, { local: true });
  assert.equal(res.headers.location, "http://localhost:5208/api/auth/visant/entrar");
  fim();
});

test("fora da máquina: não entra, e /eu diz que não está disponível", async () => {
  const { e, fim } = montar();
  let p = pedido("/api/auth/visant/entrar"); await e.rota(p.req, p.res, p.url, { local: false }); assert.equal(p.res.status, 403);
  p = pedido("/api/auth/visant/eu"); await e.rota(p.req, p.res, p.url, { local: false });
  assert.deepEqual(JSON.parse(p.res.corpo), { disponivel: false, conta: null });
  fim();
});

test("callback troca o code no servidor com o verifier, busca userinfo e guarda só o perfil", async () => {
  const { e, chamadas, arquivo, fim } = montar();
  const { loc, state, ck } = await comecar(e);
  const { req, res, url } = pedido(`/api/auth/callback/visant?code=COD&state=${state}`, { cookie: `atlas_visant_estado=${ck}` });
  await e.rota(req, res, url, { local: true });
  assert.equal(res.status, 302); assert.equal(res.headers.location, "/");

  const tk = chamadas.find((c) => c.u === `${API}/oauth/token`);
  const corpo = new URLSearchParams(String(tk.o.body));
  assert.equal(corpo.get("grant_type"), "authorization_code");
  assert.equal(corpo.get("code"), "COD");
  assert.equal(corpo.get("client_id"), CLIENT_ID);
  assert.equal(corpo.get("redirect_uri"), "http://localhost:5208/api/auth/callback/visant");
  assert.equal(desafio(corpo.get("code_verifier")), loc.searchParams.get("code_challenge")); // o verifier bate com o challenge
  assert.ok(!corpo.has("client_secret"));
  const ui = chamadas.find((c) => c.u === `${API}/oauth/userinfo`);
  assert.equal(ui.o.headers.authorization, "Bearer AT-SECRETO");

  const disco = readFileSync(arquivo, "utf8");
  assert.ok(!disco.includes("AT-SECRETO") && !disco.includes("RT-SECRETO"), "token não pode ir pro disco");
  const sid = valorCookie(res, "atlas_visant");
  assert.ok(sid && !disco.includes(sid), "no disco vai o hash do id, não o id");
  assert.match(cookies(res).find((c) => c.startsWith("atlas_visant=")), /HttpOnly; SameSite=Lax; Path=\//);

  const eu = pedido("/api/auth/visant/eu", { cookie: `atlas_visant=${sid}` });
  await e.rota(eu.req, eu.res, eu.url, { local: true });
  const { conta } = JSON.parse(eu.res.corpo);
  assert.equal(conta.sub, "abc123"); assert.equal(conta.nome, "Maria Silva"); assert.equal(conta.foto, "https://x/y.png");

  const sai = pedido("/api/auth/visant/sair", { cookie: `atlas_visant=${sid}`, method: "POST" });
  await e.rota(sai.req, sai.res, sai.url, { local: true });
  assert.equal(sai.res.status, 204);
  assert.equal(e.conta(eu.req), null);
  fim();
});

test("state errado, reusado ou sem cookie: recusa sem chamar o token", async () => {
  const { e, chamadas, fim } = montar();
  const { state, ck: bom } = await comecar(e);
  for (const [qs, ck] of [[`code=C&state=outro`, `atlas_visant_estado=${bom}`], [`code=C&state=${state}`, ""], [`code=C&state=${state}`, `atlas_visant_estado=outro`], [`code=C&state=${state}`, `atlas_visant_estado=${bom.slice(0, -4)}AAAA`]]) {
    const p = pedido(`/api/auth/callback/visant?${qs}`, { cookie: ck }); await e.rota(p.req, p.res, p.url, { local: true });
    assert.equal(p.res.headers.location, "/?visant=erro");
  }
  assert.equal(chamadas.length, 0);
  fim();
});

test("pessoa recusou (access_denied) e token negado viram aviso, sem sessão", async () => {
  const { e, fim } = montar({ token: { ok: false, status: 400, json: async () => ({ error: "invalid_grant" }) } });
  let { state, ck } = await comecar(e);
  let p = pedido(`/api/auth/callback/visant?error=access_denied&state=${state}`, { cookie: `atlas_visant_estado=${ck}` });
  await e.rota(p.req, p.res, p.url, { local: true }); assert.equal(p.res.headers.location, "/?visant=recusado");
  ({ state, ck } = await comecar(e));
  p = pedido(`/api/auth/callback/visant?code=C&state=${state}`, { cookie: `atlas_visant_estado=${ck}` });
  const log = console.error; let logado = ""; console.error = (...a) => (logado += a.join(" "));
  try { await e.rota(p.req, p.res, p.url, { local: true }); } finally { console.error = log; }
  assert.equal(p.res.headers.location, "/?visant=erro");
  assert.ok(!valorCookie(p.res, "atlas_visant"));
  assert.ok(!/C&|COD|AT-/.test(logado));
  fim();
});

test("nuvem: scope identity generate, volta na URL pública, cookies Secure, tokens cifrados e refresh que gira", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-entrar-")), arquivo = join(dir, "s.json"), chamadas = [];
  let agora = 1_000_000, n = 0;
  const fetch = async (u, o = {}) => {
    chamadas.push({ u: String(u), o });
    if (String(u).endsWith("/oauth/userinfo")) return { ok: true, status: 200, json: async () => ({ sub: "abc123", name: "Maria" }) };
    const corpo = new URLSearchParams(String(o.body));
    if (corpo.get("grant_type") === "refresh_token") { n++; await new Promise((r) => setTimeout(r, 20)); return { ok: true, status: 200, json: async () => ({ access_token: `AT-NOVO-${n}`, refresh_token: `RT-NOVO-${n}`, expires_in: 3600 }) }; }
    return { ok: true, status: 200, json: async () => ({ access_token: "AT-SECRETO", refresh_token: "RT-SECRETO", expires_in: 3600 }) };
  };
  const e = criarEntrar({ arquivo, api: API, fetch, agora: () => agora, nuvem: true, urlPublica: "https://atlas.exemplo.test/", segredo: "s3gredo-de-teste-com-32-caracteres-ou-mais" });
  let p = pedido("/api/auth/visant/entrar", { host: "10.0.0.5:5208" });
  await e.rota(p.req, p.res, p.url, { local: false });
  const loc = new URL(p.res.headers.location), state = loc.searchParams.get("state"), ck = valorCookie(p.res, "__Host-atlas_visant_estado");
  assert.equal(loc.searchParams.get("scope"), "identity generate");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://atlas.exemplo.test/api/auth/callback/visant");
  assert.match(cookies(p.res)[0], /; Secure$/);
  p = pedido(`/api/auth/callback/visant?code=C&state=${state}`, { cookie: `__Host-atlas_visant_estado=${ck}` });
  await e.rota(p.req, p.res, p.url, { local: false });
  assert.equal(p.res.headers.location, "/");
  assert.match(cookies(p.res).find((c) => c.startsWith("__Host-atlas_visant=")), /; Secure$/);
  const sid = valorCookie(p.res, "__Host-atlas_visant"), req = { headers: { cookie: `__Host-atlas_visant=${sid}` } };
  const disco = () => readFileSync(arquivo, "utf8");
  assert.ok(!/AT-SECRETO|RT-SECRETO/.test(disco()), "token vai cifrado");
  assert.equal(await e.token(req), "AT-SECRETO");
  agora += 3600 * 1000; // venceu: dois pedidos juntos fazem um refresh só, com o refresh token original
  assert.deepEqual(await Promise.all([e.token(req), e.token(req)]), ["AT-NOVO-1", "AT-NOVO-1"]);
  const refresh = chamadas.filter((c) => new URLSearchParams(String(c.o.body)).get("grant_type") === "refresh_token");
  assert.equal(refresh.length, 1); assert.equal(new URLSearchParams(String(refresh[0].o.body)).get("refresh_token"), "RT-SECRETO");
  agora += 3600 * 1000; await e.token(req); // o próximo refresh usa o token que girou
  assert.equal(new URLSearchParams(String(chamadas.at(-1).o.body)).get("refresh_token"), "RT-NOVO-1");
  assert.ok(!/RT-NOVO|AT-NOVO/.test(disco()));
  rmSync(dir, { recursive: true, force: true });
});

test("início sem estado no servidor: 3000 inícios de um atacante não travam o login de ninguém; cookie forjado, vencido ou reusado é recusado", async () => {
  let agora = 5_000_000;
  const fetch = async (u) => String(u).endsWith("/oauth/userinfo") ? { ok: true, status: 200, json: async () => ({ sub: "u1" }) } : { ok: true, status: 200, json: async () => ({ access_token: "AT", refresh_token: "RT", expires_in: 3600 }) };
  const dir = mkdtempSync(join(tmpdir(), "atlas-entrar-"));
  const e = criarEntrar({ arquivo: join(dir, "s.json"), api: API, fetch, agora: () => agora, nuvem: true, urlPublica: "https://atlas.exemplo.test", segredo: "s3gredo-de-teste-com-32-caracteres-ou-mais", proxies: 1 });
  const inicio = async (xff) => { const p = pedido("/api/auth/visant/entrar"); p.req.headers["x-forwarded-for"] = xff; await e.rota(p.req, p.res, p.url, { local: false }); return p.res; };
  let bloqueados = 0;
  // o atacante forja o começo do X-Forwarded-For; o proxy confiável (1) escreve o IP real dele no fim
  for (let i = 0; i < 3000; i++) if ((await inicio(`10.0.${i >> 8}.${i & 255}, 203.0.113.66`)).status === 429) bloqueados++;
  assert.ok(bloqueados >= 2900, "o atacante é limitado pelo IP real, não pelo que forja");
  const r = await inicio("198.51.100.7");
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.location), state = loc.searchParams.get("state"), ck = valorCookie(r, "__Host-atlas_visant_estado");
  const volta = async (st, c) => { const p = pedido(`/api/auth/callback/visant?code=C&state=${st}`, { cookie: `__Host-atlas_visant_estado=${c}` }); await e.rota(p.req, p.res, p.url, { local: false }); return p.res; };
  const ok = await volta(state, ck);
  assert.equal(ok.headers.location, "/"); assert.ok(valorCookie(ok, "__Host-atlas_visant"));
  assert.match(cookies(ok).find((c) => c.startsWith("__Host-atlas_visant_estado=")), /Max-Age=0/, "o callback apaga o cookie de início");
  assert.equal((await volta(state, ck)).headers.location, "/?visant=erro", "reusado");
  const r2 = await inicio("198.51.100.8"), st2 = new URL(r2.headers.location).searchParams.get("state"), ck2 = valorCookie(r2, "__Host-atlas_visant_estado");
  const { cofre } = await import("../scripts/entrar-visant.mjs");
  const forjado = cofre("outra-chave-qualquer-com-32-caracteres-ou-mais").cifrar(JSON.stringify({ s: st2, v: "x", volta: "https://evil.example/cb", exp: agora + 600000 }));
  assert.equal((await volta(st2, forjado)).headers.location, "/?visant=erro", "forjado");
  agora += 11 * 60 * 1000;
  assert.equal((await volta(st2, ck2)).headers.location, "/?visant=erro", "vencido");
  rmSync(dir, { recursive: true, force: true });
});

test("nuvem em https: cookies __Host- com Secure e Path=/; um cookie de início sem o prefixo é ignorado", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-entrar-"));
  const fetch = async (u) => String(u).endsWith("/oauth/userinfo") ? { ok: true, status: 200, json: async () => ({ sub: "u1" }) } : { ok: true, status: 200, json: async () => ({ access_token: "AT", refresh_token: "RT", expires_in: 3600 }) };
  const e = criarEntrar({ arquivo: join(dir, "s.json"), api: API, fetch, nuvem: true, urlPublica: "https://atlas.exemplo.test", segredo: "s3gredo-de-teste-com-32-caracteres-ou-mais" });
  let p = pedido("/api/auth/visant/entrar"); await e.rota(p.req, p.res, p.url, { local: false });
  const [estado] = cookies(p.res), state = new URL(p.res.headers.location).searchParams.get("state"), ck = valorCookie(p.res, "__Host-atlas_visant_estado");
  assert.match(estado, /^__Host-atlas_visant_estado=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=600; Secure$/);
  assert.ok(!/Domain=/i.test(estado));
  // o mesmo cookie plantado sem o prefixo (um subdomínio consegue) não vale
  let q = pedido(`/api/auth/callback/visant?code=C&state=${state}`, { cookie: `atlas_visant_estado=${ck}` }); await e.rota(q.req, q.res, q.url, { local: false });
  assert.equal(q.res.headers.location, "/?visant=erro");
  ({ p } = { p: pedido("/api/auth/visant/entrar") }); await e.rota(p.req, p.res, p.url, { local: false });
  const st2 = new URL(p.res.headers.location).searchParams.get("state"), ck2 = valorCookie(p.res, "__Host-atlas_visant_estado");
  q = pedido(`/api/auth/callback/visant?code=C&state=${st2}`, { cookie: `__Host-atlas_visant_estado=${ck2}` }); await e.rota(q.req, q.res, q.url, { local: false });
  assert.equal(q.res.headers.location, "/");
  const sessao = cookies(q.res).find((c) => c.startsWith("__Host-atlas_visant="));
  assert.match(sessao, /; Path=\/; Max-Age=\d+; Secure$/);
  assert.ok(cookies(q.res).every((c) => c.startsWith("__Host-") && /; Secure$/.test(c)));
  const sid = valorCookie(q.res, "__Host-atlas_visant");
  assert.equal(e.conta({ headers: { cookie: `atlas_visant=${sid}` } }), null, "sem o prefixo a sessão não vale");
  const sai = pedido("/api/auth/visant/sair", { cookie: `__Host-atlas_visant=${sid}`, method: "POST" }); await e.rota(sai.req, sai.res, sai.url, { local: false });
  assert.ok(cookies(sai.res).some((c) => c.startsWith("__Host-atlas_visant=; ")));
  rmSync(dir, { recursive: true, force: true });
});

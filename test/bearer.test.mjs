// node:test: agente falando com o Atlas na nuvem, com tokens por audiência (RFC 8707). A Visant é falsa (servidor
// local) e segue o contrato do Labs (docs/ENTRAR-COM-VISANT.md, "Servidores de recurso"): /oauth/introspect e a troca
// RFC 8693 em /oauth/token, os dois só com o segredo do visant-atlas; /oauth/device/code e o refresh com resource dão
// token com aud do Atlas; /api/ai/json só aceita aud do Labs. O Bearer chega no workspace certo (com convite só se
// aceito), token de outra audiência ou revogado é 401, sem o segredo o Bearer é 503 e o cookie segue, a IA pedida pelo
// MCP vai com o token trocado, e o segredo não aparece em resposta nem em log.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createServer as tcp } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { hashToken } from "../scripts/acessos.mjs";
import { criarSessaoMcp } from "../scripts/mcp-sessao.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const SEGREDO_CLIENTE = "segredo-do-cliente-atlas-NAO-PODE-VAZAR-9f3k";
const BASIC_CERTO = "Basic " + Buffer.from(`visant-atlas:${encodeURIComponent(SEGREDO_CLIENTE)}`).toString("base64");
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const lerJwt = (tk) => { try { return JSON.parse(Buffer.from(String(tk).split(".")[1], "base64url").toString("utf8")); } catch { return null; } };
const portaLivre = () => new Promise((ok) => { const s = tcp().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });

// ---------- Visant falsa (contrato do Labs) ----------
let API, apiUrl, AUD_ATLAS, AUD_LABS;
const AUD_BOARD = "https://www.visant.co";
/** JWT de mentira no formato do da Visant. A Visant falsa só aceita assinatura "assinado". */
const jwt = (sub, { aud = AUD_ATLAS, scope = "identity generate", sig = "assinado", exp = Math.floor(Date.now() / 1000) + 3600, cliente = "visant-atlas" } = {}) =>
  [b64({ alg: "HS256" }), b64({ sub, aud, scope, client_id: cliente, exp, iat: Math.floor(Date.now() / 1000) }), sig].join(".");
const visant = { introspect: 0, trocas: [], ia: [], device: [], refresh: {}, pendentes: 1, revogados: new Set(), segura: null, comSegredo: new Set() };
/** Token válido (assinado, no prazo, grant vivo) ou null. */
const valido = (tk) => { const pl = lerJwt(tk); return pl && String(tk).split(".")[2] === "assinado" && pl.exp * 1000 > Date.now() && !visant.revogados.has(pl.sub) ? pl : null; };
function falsa(req, res) {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const ok = (code, o) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    // por onde o segredo do Atlas passou (cabeçalho ou corpo): só pode ser introspect e token
    if (String(req.headers.authorization || "").startsWith("Basic ") || b.includes(encodeURIComponent(SEGREDO_CLIENTE)) || b.includes(SEGREDO_CLIENTE)) visant.comSegredo.add(req.url);
    const autenticado = req.headers.authorization === BASIC_CERTO;
    const f = Object.fromEntries(new URLSearchParams(b));
    if (req.url === "/oauth/introspect") {
      visant.introspect++;
      if (!autenticado) return ok(401, { error: "invalid_client", error_description: "Client authentication failed" });
      if (!f.token) return ok(400, { error: "invalid_request" });
      const pl = valido(f.token);
      if (!pl || pl.aud !== AUD_ATLAS) return ok(200, { active: false }); // outra audiência, vencido, revogado
      return ok(200, { active: true, sub: pl.sub, client_id: pl.client_id, scope: pl.scope, aud: AUD_ATLAS, exp: pl.exp, iat: pl.iat, email: `${pl.sub}@exemplo.test`, email_verified: true });
    }
    if (req.url === "/api/ai/json") { // a IA demora quando o teste segura; só aceita token com aud do Labs e generate
      const tk = String(req.headers.authorization || "").replace(/^Bearer /, ""), pl = valido(tk);
      visant.ia.push(pl);
      if (!pl || pl.aud !== AUD_LABS) return ok(401, { error: "invalid_token" });
      if (!pl.scope.split(" ").includes("generate")) return ok(403, { error: "insufficient_scope" });
      const solta = () => ok(200, { json: { decisoes: [{ titulo: "da-ia", oque: "x", porque: "", quem: "", classe: "gosto", forca: "preferencia", status: "vigente", alcance: "marca", alvos: [], trecho: "", resolve: "" }] }, usage: { credits: 1 } });
      return visant.segura ? visant.segura.then(solta) : solta();
    }
    if (req.url === "/oauth/device/code") { const j = JSON.parse(b); visant.device.push(j); return ok(200, { device_code: "DC1", user_code: "ABCD-EFGH", verification_uri: `${apiUrl}/oauth/device`, verification_uri_complete: `${apiUrl}/oauth/device?code=ABCD-EFGH`, expires_in: 600, interval: 5 }); }
    if (req.url === "/oauth/token") {
      if (f.grant_type === "urn:ietf:params:oauth:grant-type:token-exchange") {
        if (!autenticado) return ok(401, { error: "invalid_client", error_description: "Client authentication failed" });
        visant.trocas.push(f);
        if (f.subject_token_type !== "urn:ietf:params:oauth:token-type:access_token") return ok(400, { error: "invalid_request" });
        if (f.resource && f.resource !== `${apiUrl}/api/mcp` && f.resource !== AUD_BOARD) return ok(400, { error: "invalid_target" });
        const pl = valido(f.subject_token);
        if (!pl || pl.aud !== AUD_ATLAS) return ok(400, { error: "invalid_grant", error_description: "Invalid or expired subject_token" });
        const destino = f.resource === AUD_BOARD ? AUD_BOARD : AUD_LABS, teto = destino === AUD_LABS ? ["read", "generate"] : ["board"];
        const pedidos = String(f.scope || "").split(" ").filter(Boolean);
        const escopo = pl.scope.split(" ").filter((s) => teto.includes(s) && (!pedidos.length || pedidos.includes(s)));
        if (!escopo.length) return ok(400, { error: "invalid_scope" });
        return ok(200, { access_token: jwt(pl.sub, { aud: destino, scope: escopo.join(" "), exp: Math.floor(Date.now() / 1000) + 600 }), issued_token_type: "urn:ietf:params:oauth:token-type:access_token", token_type: "Bearer", expires_in: 600, scope: escopo.join(" ") });
      }
      if (f.client_id !== "visant-atlas") return ok(400, { error: "invalid_client" });
      if (f.grant_type === "urn:ietf:params:oauth:grant-type:device_code") {
        if (visant.pendentes-- > 0) return ok(400, { error: "authorization_pending" });
        const aud = visant.device.at(-1)?.resource === AUD_ATLAS ? AUD_ATLAS : AUD_LABS;
        return ok(200, { access_token: jwt("conta-a", { aud }), refresh_token: "RT1", expires_in: 3600, token_type: "Bearer" });
      }
      if (f.grant_type === "refresh_token") {
        const n = visant.refresh[f.refresh_token]; if (!n) return ok(400, { error: "invalid_grant" });
        // refresh com resource do Atlas: token só pro Atlas, sem refresh novo e sem girar
        if (f.resource === AUD_ATLAS) return ok(200, { access_token: jwt(n.sub), expires_in: 3600, token_type: "Bearer", scope: "identity generate" });
        delete visant.refresh[f.refresh_token]; // refresh comum: gira e devolve token do Labs
        return ok(200, { access_token: jwt(n.sub, { aud: AUD_LABS }), refresh_token: n.proximo, expires_in: 3600 });
      }
    }
    ok(404, {});
  });
}

let S, S2, dir, dir2, porta;
const respostas = []; // tudo o que o Atlas respondeu nos testes (o segredo nunca pode aparecer)
before(async () => {
  API = createServer(falsa).listen(0); await new Promise((ok) => API.once("listening", ok));
  apiUrl = `http://127.0.0.1:${API.address().port}`; AUD_LABS = `${apiUrl}/api/mcp`;
  // a audiência do Atlas é a origem pública dele: aqui, o próprio endereço do servidor de teste
  porta = await portaLivre(); AUD_ATLAS = `http://127.0.0.1:${porta}`;
  dir = mkdtempSync(join(tmpdir(), "atlas-bearer-")); dir2 = mkdtempSync(join(tmpdir(), "atlas-bearer-sem-"));
  const env = { ATLAS_MODO: "nuvem", ATLAS_SEGREDO: SEGREDO, VISANT_API: apiUrl, ATLAS_TAXA_MIN: "60" };
  S = await subirServidor({ ...env, PORT: String(porta), NUVEM_DIR: dir, ATLAS_URL_PUBLICA: AUD_ATLAS, VISANT_ATLAS_CLIENT_SECRET: SEGREDO_CLIENTE });
  S2 = await subirServidor({ ...env, NUVEM_DIR: dir2, ATLAS_URL_PUBLICA: "https://atlas.exemplo.test", VISANT_ATLAS_CLIENT_SECRET: "" });
});
after(async () => { await S?.parar(); await S2?.parar(); await new Promise((ok) => API.close(ok)); rmSync(dir, { recursive: true, force: true }); rmSync(dir2, { recursive: true, force: true }); });

const pede = async (p, token, o = {}, base = S.base) => {
  const r = await fetch(base + p, { ...o, headers: { ...(token && { authorization: `Bearer ${token}` }), ...o.headers } });
  const corpo = await r.text(); respostas.push(JSON.stringify([...r.headers]) + corpo);
  return { status: r.status, json: async () => JSON.parse(corpo), text: async () => corpo };
};

test("an MCP token with the Atlas audience reaches the account's workspace and writes without Origin", async () => {
  const tk = jwt("conta-a");
  const eu = await (await pede("/api/eu", tk)).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.cargo, "admin"); assert.equal(eu.convida, true);
  const r = await pede("/api/mapa/orla/decisao", tk, { method: "POST", body: JSON.stringify({ titulo: "via-bearer", oque: "x", via: "agente" }) });
  assert.equal(r.status, 200);
  const no = JSON.parse(readFileSync(join(dir, id("conta-a"), "dados", "orla.json"), "utf8")).nos.find((n) => n.titulo === "via-bearer");
  assert.equal(no.registradoPor, "agente");
});

test("the introspection is cached by hash: one call to Visant for many requests", async () => {
  const tk = jwt("conta-cache"), antes = visant.introspect;
  for (let i = 0; i < 4; i++) assert.equal((await pede("/api/indice", tk)).status, 200);
  assert.equal(visant.introspect - antes, 1);
});

test("a Labs-audience or Board-audience token is refused (401), and so is a forged or expired one", async () => {
  for (const tk of [jwt("conta-labs", { aud: AUD_LABS }), jwt("conta-board", { aud: AUD_BOARD, scope: "board" }), jwt("conta-a", { sig: "forjado" }), "nao-e-um-jwt-mas-tem-tamanho"]) {
    const r = await pede("/api/eu", tk); assert.equal(r.status, 401); assert.equal((await r.json()).codigo, "tokenInvalido");
  }
  const antes = visant.introspect;
  assert.equal((await pede("/api/eu", jwt("conta-a", { exp: Math.floor(Date.now() / 1000) - 10 }))).status, 401, "expired: refused without asking Visant");
  assert.equal(visant.introspect, antes);
  for (const c of ["conta-labs", "conta-board"]) assert.ok(!existsSync(join(dir, id(c))), "no workspace for a refused token");
});

test("an inactive token is 401 and the refusal is cached (no second introspection)", async () => {
  const tk = jwt("conta-inativa", { aud: AUD_LABS }), antes = visant.introspect;
  for (let i = 0; i < 3; i++) assert.equal((await pede("/api/eu", tk)).status, 401);
  assert.equal(visant.introspect - antes, 1);
});

test("with a bearer, cookies count for nothing (another account's session cookie is ignored)", async () => {
  const ck = createHash("sha256").update("sid-b").digest("base64url");
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify({ [ck]: { perfil: { sub: "conta-b" }, ate: Date.now() + 86400000 } }));
  const eu = await (await pede("/api/eu", jwt("conta-a"), { headers: { cookie: "atlas_visant=sid-b" } })).json();
  assert.equal(eu.workspace, id("conta-a"));
});

test("X-Atlas-Workspace: ignored without an accepted invite, honored with one (with the invite's role)", async () => {
  const tkC = jwt("conta-c"), cab = { "x-atlas-workspace": id("conta-a") };
  assert.equal((await (await pede("/api/eu", tkC, { headers: cab })).json()).workspace, id("conta-c"), "no invite: own workspace");
  const ac = join(dir, id("conta-a"), "dados", "_acessos.json"), a = JSON.parse(readFileSync(ac, "utf8"));
  a.pessoas.bia = { cargo: "freelancer" }; a.tokens = { bia: { hash: hashToken("t1"), criado: "2026-12-01" }, rui: { hash: hashToken("t2"), criado: "2026-12-01", sub: "conta-z" } };
  a.pessoas.rui = { cargo: "freelancer" }; writeFileSync(ac, JSON.stringify(a));
  assert.equal((await (await pede("/api/eu", tkC, { headers: cab })).json()).workspace, id("conta-c"), "invite not accepted by C");
  a.tokens.bia.sub = "conta-c"; writeFileSync(ac, JSON.stringify(a));
  const eu = await (await pede("/api/eu", tkC, { headers: cab })).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.pessoa, "bia"); assert.equal(eu.cargo, "freelancer"); assert.equal(eu.convida, false);
  const antes = readFileSync(join(dir, id("conta-a"), "dados", "orla.json"), "utf8");
  assert.equal((await pede("/api/mapa/orla/decisao", tkC, { method: "POST", headers: cab, body: JSON.stringify({ titulo: "x" }) })).status, 403, "freelancer cannot write");
  assert.equal((await pede("/api/workspace/importar", tkC, { method: "POST", headers: cab, body: "x" })).status, 403, "only the owner imports");
  assert.equal(readFileSync(join(dir, id("conta-a"), "dados", "orla.json"), "utf8"), antes);
  assert.equal((await (await pede("/api/eu", tkC, { headers: { "x-atlas-workspace": "../../etc" } })).json()).workspace, id("conta-c"));
});

test("bearer requests keep the per-account rate limit", async () => {
  const tk = jwt("conta-taxa"); let ultimo;
  for (let i = 0; i < 61; i++) ultimo = await pede("/api/icones", tk);
  assert.equal(ultimo.status, 429);
  assert.equal((await pede("/api/icones", jwt("conta-a"))).status, 200);
});

test("without VISANT_ATLAS_CLIENT_SECRET: bearer is 503 with a clear message, cookie sign-in keeps working", async () => {
  const antes = visant.introspect;
  const r = await pede("/api/eu", jwt("conta-a"), {}, S2.base);
  assert.equal(r.status, 503);
  const d = await r.json(); assert.equal(d.codigo, "bearerDesligado"); assert.match(d.erro, /VISANT_ATLAS_CLIENT_SECRET/);
  assert.equal(visant.introspect, antes, "nothing goes to Visant without the secret");
  const ck = createHash("sha256").update("sid-cookie").digest("base64url");
  writeFileSync(join(dir2, "_sessoes.json"), JSON.stringify({ [ck]: { perfil: { sub: "conta-cookie" }, ate: Date.now() + 86400000 } }));
  const eu = await pede("/api/eu", null, { headers: { cookie: "__Host-atlas_visant=sid-cookie" } }, S2.base);
  assert.equal(eu.status, 200); assert.equal((await eu.json()).workspace, id("conta-cookie"));
  assert.match(S2.log(), /sem VISANT_ATLAS_CLIENT_SECRET/, "one warning at boot");
  assert.equal(S2.log().match(/sem VISANT_ATLAS_CLIENT_SECRET/g).length, 1);
});

// ---------- MCP: login por dispositivo e conversa com a nuvem ----------
test("mcp:entrar device flow asks for the Atlas audience, shows only the link, stores tokens encrypted outside the repo", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "atlas-mcp-cfg-")), vistos = [];
  try {
    const s = criarSessaoMcp({ dir: pasta, api: apiUrl, esperar: async () => {} });
    visant.pendentes = 2;
    const r = await s.entrar({ para: `${S.base}/qualquer`, mostrar: (l) => vistos.push(l) });
    assert.deepEqual(vistos, [`${apiUrl}/oauth/device?code=ABCD-EFGH`]);
    assert.deepEqual(visant.device.at(-1), { client_id: "visant-atlas", scope: "identity generate", resource: AUD_ATLAS });
    assert.equal(lerJwt(r.at).aud, AUD_ATLAS, "the token has the Atlas audience");
    assert.equal(r.para, S.base); assert.equal(r.rt, "RT1");
    const cru = readFileSync(s.arquivo, "utf8");
    assert.ok(!cru.includes('"RT1"') && !cru.includes(r.at.split(".")[1]), "tokens are not in clear text"); // "RT1" entre aspas: 3 letras soltas aparecem por acaso no base64 cifrado
    assert.deepEqual(readdirSync(pasta).sort(), ["chave", "sessao-mcp"]);
    assert.ok(!s.arquivo.startsWith(RAIZ));
    assert.equal(await s.autorizacao(`${S.base}/api/eu`), `Bearer ${r.at}`);
    assert.equal(await s.autorizacao("https://outro-atlas.example/api/eu"), null, "the token only goes to the Atlas it was made for");
    assert.equal((await s.pedir(`${S.base}/api/eu`)).status, 200, "the cloud accepts it");
    writeFileSync(join(pasta, "chave"), "f".repeat(64)); assert.equal(s.ler(), null);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("the MCP talks to the cloud with the stored login and refreshes with resource=Atlas on 401 (refresh kept)", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "atlas-mcp-cfg-"));
  // sessão antiga: o access token é do Labs (antes da audiência), a nuvem recusa; o refresh com resource dá um do Atlas
  const s = criarSessaoMcp({ dir: pasta, api: apiUrl });
  visant.refresh["RT-VELHO"] = { sub: "conta-a", proximo: "RT-NOVO" };
  visant.pendentes = 0;
  await criarSessaoMcp({ dir: pasta, api: apiUrl, esperar: async () => {} }).entrar({ para: S.base, mostrar: () => {} });
  const { cofre } = await import("../scripts/entrar-visant.mjs");
  const cf = cofre(readFileSync(join(pasta, "chave"), "utf8").trim());
  writeFileSync(s.arquivo, cf.cifrar(JSON.stringify({ para: S.base, at: jwt("conta-a", { aud: AUD_LABS }), atAte: Date.now() + 3600000, rt: "RT-VELHO" })));
  const mcp = new Client({ name: "teste", version: "0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "scripts", "atlas-mcp.mjs")], env: { ...process.env, ATLAS_URL: S.base, ATLAS_MCP_DIR: pasta, VISANT_API: apiUrl } }));
  try {
    const r = await mcp.callTool({ name: "atlas_marcas", arguments: {} });
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(JSON.parse(r.content[0].text).some((m) => m.slug === "orla"));
    assert.equal(s.ler().rt, "RT-VELHO", "refresh with resource does not rotate: the same refresh token stays");
    assert.equal(lerJwt(s.ler().at).aud, AUD_ATLAS);
    const w = await mcp.callTool({ name: "atlas_registrar_decisao", arguments: { marca: "orla", titulo: "do-mcp-na-nuvem", oque: "y" } });
    assert.ok(!w.isError, w.content[0].text);
    assert.ok(readFileSync(join(dir, id("conta-a"), "dados", "orla.json"), "utf8").includes("do-mcp-na-nuvem"));
  } finally { await mcp.close(); rmSync(pasta, { recursive: true, force: true }); }
});

test("the MCP without a login gets a clear hint to run mcp:entrar", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "atlas-mcp-cfg-"));
  const mcp = new Client({ name: "teste", version: "0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "scripts", "atlas-mcp.mjs")], env: { ...process.env, ATLAS_URL: S.base, ATLAS_MCP_DIR: pasta, VISANT_API: apiUrl } }));
  try {
    const r = await mcp.callTool({ name: "atlas_marcas", arguments: {} });
    assert.ok(r.isError); assert.match(r.content[0].text, /mcp:entrar/);
  } finally { await mcp.close(); rmSync(pasta, { recursive: true, force: true }); }
});

// ---------- Atlas → Labs (IA) pelo Bearer: troca RFC 8693 ----------
test("an AI capture from the MCP exchanges the Atlas token and calls /api/ai/json with a Labs-audience token", async () => {
  const tk = jwt("conta-ia"), trocasAntes = visant.trocas.length, iaAntes = visant.ia.length;
  for (let i = 0; i < 2; i++) {
    const r = await pede("/api/mapa/orla/extrair", tk, { method: "POST", body: JSON.stringify({ texto: "a cor é verde" }) });
    assert.equal(r.status, 200, await r.text());
  }
  const trocas = visant.trocas.slice(trocasAntes);
  assert.equal(trocas.length, 1, "the exchanged token is reused (memory cache by subject hash)");
  assert.equal(trocas[0].subject_token, tk); assert.equal(trocas[0].scope, "generate"); assert.equal(trocas[0].resource, undefined, "no resource = Labs");
  const recebidos = visant.ia.slice(iaAntes);
  assert.equal(recebidos.length, 2);
  for (const pl of recebidos) { assert.equal(pl.aud, AUD_LABS, "the AI endpoint got the Labs audience"); assert.equal(pl.sub, "conta-ia"); assert.equal(pl.scope, "generate"); }
});

test("an exchange refused for the subject (revoked) is 401 semSessao, not a generic 502", async () => {
  const tk = jwt("conta-ia-revogada");
  assert.equal((await pede("/api/eu", tk)).status, 200);
  visant.revogados.add("conta-ia-revogada"); // ainda no cache de 10 s do Atlas, mas a troca recusa
  const r = await pede("/api/mapa/orla/extrair", tk, { method: "POST", body: JSON.stringify({ texto: "x" }) });
  assert.equal(r.status, 401); assert.equal((await r.json()).codigo, "semSessao");
});

test("a wrong client secret gives a clear Portuguese error (503 segredoAtlas), not a generic 502", async () => {
  const { criarEntrar } = await import("../scripts/entrar-visant.mjs");
  const e = criarEntrar({ arquivo: join(dir, "_x.json"), api: apiUrl, nuvem: true, urlPublica: S.base, segredo: SEGREDO, segredoCliente: "errado-errado" });
  const req = { headers: { authorization: `Bearer ${jwt("conta-a")}` }, socket: {} };
  await assert.rejects(e.contaBearer(req), (x) => x.status === 503 && x.codigo === "segredoAtlas" && /VISANT_ATLAS_CLIENT_SECRET/.test(x.message));
  await assert.rejects(e.tokenPara(req), (x) => x.status === 503 && x.codigo === "segredoAtlas");
});

test("tokenPara(recurso) for the Board does the exchange with resource and scope board", async () => {
  const { criarEntrar } = await import("../scripts/entrar-visant.mjs");
  const e = criarEntrar({ arquivo: join(dir, "_x.json"), api: apiUrl, nuvem: true, urlPublica: S.base, segredo: SEGREDO, segredoCliente: SEGREDO_CLIENTE });
  const req = { headers: { authorization: `Bearer ${jwt("conta-b", { scope: "identity generate board" })}` }, socket: {} };
  const at = await e.tokenPara(req, AUD_BOARD, "board");
  assert.equal(lerJwt(at).aud, AUD_BOARD); assert.equal(lerJwt(at).scope, "board");
});

test("a token revoked at Visant stops working within ~10 s (successes are cached briefly)", async () => {
  const tk = jwt("conta-revoga");
  assert.equal((await pede("/api/eu", tk)).status, 200);
  visant.revogados.add("conta-revoga");
  assert.equal((await pede("/api/eu", tk)).status, 200, "still inside the short cache");
  await new Promise((ok) => setTimeout(ok, 10500));
  assert.equal((await pede("/api/eu", tk)).status, 401);
});

test("an AI capture that finishes after an import gets 409 and does not overwrite the imported map", async () => {
  const tk = jwt("conta-geracao");
  assert.equal((await pede("/api/eu", tk)).status, 200); // semeia
  let soltar; visant.segura = new Promise((ok) => (soltar = ok));
  const captura = pede("/api/mapa/orla/extrair", tk, { method: "POST", body: JSON.stringify({ texto: "a cor é verde" }) });
  await new Promise((ok) => setTimeout(ok, 300)); // a captura já leu o mapa e espera a IA
  const { zipSync } = await import("fflate");
  const ex = (f) => readFileSync(join(RAIZ, "exemplo", "dados", f));
  const orla = JSON.parse(ex("orla.json")); orla.marca = "Orla importada";
  const imp = await pede("/api/workspace/importar", tk, { method: "POST", body: zipSync({ "atlas.config.json": readFileSync(join(RAIZ, "exemplo", "atlas.config.json")), "dados/orla.json": new TextEncoder().encode(JSON.stringify(orla)), "dados/_board.json": ex("_board.json"), "dados/_licoes.json": ex("_licoes.json") }) });
  assert.equal(imp.status, 200);
  soltar(); visant.segura = null;
  const r = await captura;
  assert.equal(r.status, 409); assert.equal((await r.json()).codigo, "workspaceTrocado");
  const disco = JSON.parse(readFileSync(join(dir, id("conta-geracao"), "dados", "orla.json"), "utf8"));
  assert.equal(disco.marca, "Orla importada"); assert.ok(!(disco.pendentes || []).length, "the capture wrote nothing");
});

test("the client secret only goes to /oauth/introspect and /oauth/token, and never shows up in a response or a log", () => {
  assert.ok(visant.comSegredo.size > 0);
  for (const u of visant.comSegredo) assert.ok(u === "/oauth/introspect" || u === "/oauth/token", u);
  const b64 = Buffer.from(SEGREDO_CLIENTE).toString("base64"), basic = BASIC_CERTO.slice(6);
  for (const txt of [...respostas, S.log(), S2.log()]) for (const x of [SEGREDO_CLIENTE, b64, basic]) assert.ok(!txt.includes(x), "secret leaked");
});

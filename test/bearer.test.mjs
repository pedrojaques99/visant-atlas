// node:test: agente falando com o Atlas na nuvem. A Visant é falsa (servidor local): /oauth/userinfo, /oauth/token e
// /oauth/device/code. O Bearer chega no workspace certo (com convite só se aceito), token ruim é 401, o login do MCP
// (device flow) guarda os tokens cifrados fora do repo e renova sozinho num 401.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { hashToken } from "../scripts/acessos.mjs";
import { criarSessaoMcp } from "../scripts/mcp-sessao.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const ORIGEM = "https://atlas.exemplo.test";
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** JWT de mentira no formato do da Visant. A Visant falsa só aceita assinatura "assinado". */
const jwt = (sub, { cliente = "visant-atlas", sig = "assinado", exp = Math.floor(Date.now() / 1000) + 3600 } = {}) => [b64({ alg: "HS256" }), b64({ sub, client_id: cliente, scope: "identity generate", exp }), sig].join(".");

// ---------- Visant falsa ----------
const visant = { userinfo: 0, device: [], refresh: {}, pendentes: 1, revogados: new Set(), segura: null };
let API, apiUrl;
function falsa(req, res) {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const ok = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url === "/oauth/userinfo") {
      visant.userinfo++;
      const tk = String(req.headers.authorization || "").replace(/^Bearer /, ""), [, p, sig] = tk.split(".");
      if (sig !== "assinado" || visant.revogados.has(tk)) return ok(401, { error: "invalid_token" });
      const pl = JSON.parse(Buffer.from(p, "base64url")); return ok(200, { sub: pl.sub, name: `Nome ${pl.sub}` });
    }
    if (req.url === "/api/ai/json") { // a IA demora: o teste solta quando quiser
      const solta = () => ok(200, { json: { decisoes: [{ titulo: "da-ia", oque: "x", porque: "", quem: "", classe: "gosto", forca: "preferencia", status: "vigente", alcance: "marca", alvos: [], trecho: "", resolve: "" }] } });
      return visant.segura ? visant.segura.then(solta) : solta();
    }
    if (req.url === "/oauth/device/code") { const j = JSON.parse(b); visant.device.push(j); return ok(200, { device_code: "DC1", user_code: "ABCD-EFGH", verification_uri: `${apiUrl}/oauth/device`, verification_uri_complete: `${apiUrl}/oauth/device?code=ABCD-EFGH`, expires_in: 600, interval: 5 }); }
    if (req.url === "/oauth/token") {
      const f = Object.fromEntries(new URLSearchParams(b));
      if (f.client_id !== "visant-atlas") return ok(400, { error: "invalid_client" });
      if (f.grant_type === "urn:ietf:params:oauth:grant-type:device_code") {
        if (visant.pendentes-- > 0) return ok(400, { error: "authorization_pending" });
        return ok(200, { access_token: jwt("conta-a"), refresh_token: "RT1", expires_in: 3600, token_type: "Bearer" });
      }
      if (f.grant_type === "refresh_token") {
        const n = visant.refresh[f.refresh_token]; if (!n) return ok(400, { error: "invalid_grant" });
        delete visant.refresh[f.refresh_token]; // gira
        return ok(200, { access_token: jwt(n.sub), refresh_token: n.proximo, expires_in: 3600 });
      }
    }
    ok(404, {});
  });
}

let S, dir;
before(async () => {
  API = createServer(falsa).listen(0); await new Promise((ok) => API.once("listening", ok));
  apiUrl = `http://127.0.0.1:${API.address().port}`;
  dir = mkdtempSync(join(tmpdir(), "atlas-bearer-"));
  S = await subirServidor({ ATLAS_MODO: "nuvem", NUVEM_DIR: dir, ATLAS_URL_PUBLICA: ORIGEM, ATLAS_SEGREDO: SEGREDO, VISANT_API: apiUrl, ATLAS_TAXA_MIN: "60" });
});
after(async () => { await S?.parar(); await new Promise((ok) => API.close(ok)); rmSync(dir, { recursive: true, force: true }); });

const pede = (p, token, o = {}) => fetch(S.base + p, { ...o, headers: { ...(token && { authorization: `Bearer ${token}` }), ...o.headers } });

test("a bearer token reaches the account's workspace and writes without Origin (no cookie, no CSRF)", async () => {
  const tk = jwt("conta-a");
  const eu = await (await pede("/api/eu", tk)).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.cargo, "admin"); assert.equal(eu.convida, true);
  const r = await pede("/api/mapa/orla/decisao", tk, { method: "POST", body: JSON.stringify({ titulo: "via-bearer", oque: "x", via: "agente" }) });
  assert.equal(r.status, 200);
  const no = JSON.parse(readFileSync(join(dir, id("conta-a"), "dados", "orla.json"), "utf8")).nos.find((n) => n.titulo === "via-bearer");
  assert.equal(no.registradoPor, "agente");
});

test("the token check is cached by hash: one call to Visant for many requests", async () => {
  const tk = jwt("conta-cache"), antes = visant.userinfo;
  for (let i = 0; i < 4; i++) assert.equal((await pede("/api/indice", tk)).status, 200);
  assert.equal(visant.userinfo - antes, 1);
});

test("bad token: 401, and a token issued to another app never reaches Visant", async () => {
  for (const tk of [jwt("conta-a", { sig: "forjado" }), "nao-e-um-jwt-mas-tem-tamanho"]) {
    const r = await pede("/api/eu", tk); assert.equal(r.status, 401); assert.equal((await r.json()).codigo, "tokenInvalido");
  }
  const antes = visant.userinfo;
  assert.equal((await pede("/api/eu", jwt("conta-a", { cliente: "outro-app" }))).status, 401);
  assert.equal((await pede("/api/eu", jwt("conta-a", { exp: Math.floor(Date.now() / 1000) - 10 }))).status, 401, "expired");
  assert.equal(visant.userinfo, antes);
  assert.ok(!existsSync(join(dir, id("outro"))));
});

test("with a bearer, cookies count for nothing (another account's session cookie is ignored)", async () => {
  // sessão de B gravada; o pedido leva o cookie de B e o token de A: vale A
  const ck = createHash("sha256").update("sid-b").digest("base64url");
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify({ [ck]: { perfil: { sub: "conta-b" }, ate: Date.now() + 86400000 } }));
  const eu = await (await pede("/api/eu", jwt("conta-a"), { headers: { cookie: "__Host-atlas_visant=sid-b" } })).json();
  assert.equal(eu.workspace, id("conta-a"));
});

test("X-Atlas-Workspace: ignored without an accepted invite, honored with one (with the invite's role)", async () => {
  const tkC = jwt("conta-c"), cab = { "x-atlas-workspace": id("conta-a") };
  assert.equal((await (await pede("/api/eu", tkC, { headers: cab })).json()).workspace, id("conta-c"), "no invite: own workspace");
  // convite criado mas não aceito (sem sub) e convite aceito por outra conta: continua ignorado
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

// ---------- MCP: login por dispositivo e conversa com a nuvem ----------
test("mcp:entrar device flow: shows only the link, polls, stores tokens encrypted outside the repo", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "atlas-mcp-cfg-")), vistos = [];
  try {
    const s = criarSessaoMcp({ dir: pasta, api: apiUrl, esperar: async () => {} });
    visant.pendentes = 2;
    const r = await s.entrar({ para: `${S.base}/qualquer`, mostrar: (l) => vistos.push(l) });
    assert.deepEqual(vistos, [`${apiUrl}/oauth/device?code=ABCD-EFGH`]);
    assert.deepEqual(visant.device.at(-1), { client_id: "visant-atlas", scope: "identity generate" });
    assert.equal(r.para, S.base); assert.equal(r.rt, "RT1");
    const cru = readFileSync(s.arquivo, "utf8");
    assert.ok(!cru.includes("RT1") && !cru.includes(r.at.split(".")[1]), "tokens are not in clear text");
    assert.deepEqual(readdirSync(pasta).sort(), ["chave", "sessao-mcp"]);
    assert.ok(!s.arquivo.startsWith(RAIZ));
    assert.equal(await s.autorizacao(`${S.base}/api/eu`), `Bearer ${r.at}`);
    assert.equal(await s.autorizacao("https://outro-atlas.example/api/eu"), null, "the token only goes to the Atlas it was made for");
    // a chave errada não abre
    writeFileSync(join(pasta, "chave"), "f".repeat(64)); assert.equal(s.ler(), null);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("the MCP talks to the cloud with the stored login and refreshes on 401", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "atlas-mcp-cfg-"));
  // sessão guardada com um access token que a Visant já não aceita; o refresh RT-VELHO vale e gira pra RT-NOVO
  const s = criarSessaoMcp({ dir: pasta, api: apiUrl });
  const vencido = jwt("conta-a", { sig: "revogado" });
  visant.refresh["RT-VELHO"] = { sub: "conta-a", proximo: "RT-NOVO" };
  visant.pendentes = 0;
  // grava pela própria API do módulo: entra (device) e troca os tokens pelos de teste
  await criarSessaoMcp({ dir: pasta, api: apiUrl, esperar: async () => {} }).entrar({ para: S.base, mostrar: () => {} });
  const { cofre } = await import("../scripts/entrar-visant.mjs");
  const cf = cofre(readFileSync(join(pasta, "chave"), "utf8").trim());
  writeFileSync(s.arquivo, cf.cifrar(JSON.stringify({ para: S.base, at: vencido, atAte: Date.now() + 3600000, rt: "RT-VELHO" })));
  const mcp = new Client({ name: "teste", version: "0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "scripts", "atlas-mcp.mjs")], env: { ...process.env, ATLAS_URL: S.base, ATLAS_MCP_DIR: pasta, VISANT_API: apiUrl } }));
  try {
    const r = await mcp.callTool({ name: "atlas_marcas", arguments: {} });
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(JSON.parse(r.content[0].text).some((m) => m.slug === "orla"));
    assert.equal(s.ler().rt, "RT-NOVO", "the rotated refresh token is saved");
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

test("a token revoked at Visant stops working within ~10 s (successes are cached briefly)", async () => {
  const tk = jwt("conta-revoga");
  assert.equal((await pede("/api/eu", tk)).status, 200);
  visant.revogados.add(tk);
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

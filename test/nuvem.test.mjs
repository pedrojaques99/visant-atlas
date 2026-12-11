// node:test: modo nuvem (ATLAS_MODO=nuvem). Duas contas com sessões falsas (gravadas direto no arquivo de sessões):
// A nunca lê o que é de B (mapa, mídia, cache, zip), sem sessão é 401, a primeira entrada cria o workspace do exemplo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { hashToken } from "../scripts/acessos.mjs";

const RAIZ = join(import.meta.dirname, "..");
const SEGREDO = "segredo-de-teste";
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const chaveSessao = (sid) => createHash("sha256").update(sid).digest("base64url");
const servidores = [];

async function subir(env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-nuvem-")), porta = 5400 + Math.floor(Math.random() * 400);
  const longe = Date.now() + 86400000;
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify({
    [chaveSessao("sid-a")]: { perfil: { sub: "conta-a", nome: "A" }, ate: longe },
    [chaveSessao("sid-b")]: { perfil: { sub: "conta-b", nome: "B" }, ate: longe },
    [chaveSessao("sid-c")]: { perfil: { sub: "conta-c", nome: "C" }, ate: longe },
  }));
  const srv = spawn(process.execPath, [join(RAIZ, "server.mjs")], { stdio: "pipe", env: { ...process.env, ATLAS_MODO: "nuvem", NUVEM_DIR: dir, PORT: String(porta),
    ATLAS_URL_PUBLICA: "https://atlas.exemplo.test", ATLAS_SEGREDO: SEGREDO, ATLAS_MAX_UPLOAD_MB: "0.05", ATLAS_TAXA_MIN: "60", ...env } });
  const s = { dir, srv, base: `http://127.0.0.1:${porta}` };
  servidores.push(s);
  for (let i = 0; i < 150; i++) { try { await fetch(`${s.base}/api/saude`); return s; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("server did not start");
}
after(() => { for (const s of servidores) { s.srv.kill(); rmSync(s.dir, { recursive: true, force: true }); } });

let S;
before(async () => { S = await subir(); });
const pede = (p, sid, o = {}) => fetch(S.base + p, { redirect: "manual", ...o, headers: { ...(sid && { cookie: `atlas_visant=${sid}` }), ...o.headers } });

test("health answers without a session", async () => {
  assert.deepEqual(await (await pede("/api/saude")).json(), { ok: true, modo: "nuvem" });
});

test("no session: 401 on data, media and zip, even from loopback; the page shows the sign-in screen", async () => {
  for (const p of ["/api/mapa/agencia", "/api/indice", "/api/eu", "/midia/_logos/orla.svg", "/api/workspace/zip"]) assert.equal((await pede(p)).status, 401, p);
  const r = await pede("/");
  assert.equal(r.status, 200); assert.match(await r.text(), /<html lang="pt-BR" data-fora>/);
  assert.equal((await pede("/ui/i18n/en.json")).status, 200);
  assert.deepEqual(await (await pede("/api/auth/visant/eu")).json(), { disponivel: true, conta: null });
  assert.equal((await pede("/api/mapa/agencia", "sid-inventado")).status, 401);
});

test("first sign-in seeds the account workspace from the example", async () => {
  assert.ok(!existsSync(join(S.dir, id("conta-a"))));
  const ind = await (await pede("/api/indice", "sid-a")).json();
  assert.deepEqual(ind.map((i) => i.slug).sort(), ["agencia", "atelier-lumen", "orla"]);
  assert.ok(existsSync(join(S.dir, id("conta-a"), "dados", "orla.json")));
  const eu = await (await pede("/api/eu", "sid-a")).json();
  assert.equal(eu.cargo, "admin"); assert.equal(eu.local, false); assert.equal(eu.nuvem, true); assert.equal(eu.workspace, id("conta-a"));
});

test("A's maps, cached answers, media and zip never reach B", async () => {
  await pede("/api/mapa/orla", "sid-b"); // B aquece o cache do orla dele antes de A escrever
  const w = await pede("/api/mapa/orla/decisao", "sid-a", { method: "POST", body: JSON.stringify({ titulo: "segredo-da-conta-a", oque: "x" }) });
  assert.equal(w.status, 200);
  assert.ok((await (await pede("/api/mapa/orla", "sid-a")).text()).includes("segredo-da-conta-a"));
  assert.ok(!(await (await pede("/api/mapa/orla", "sid-b")).text()).includes("segredo-da-conta-a"));
  assert.ok(!(await (await pede("/api/mapa/agencia", "sid-b")).text()).includes("segredo-da-conta-a"));

  mkdirSync(join(S.dir, id("conta-a"), "midia", "orla"), { recursive: true });
  writeFileSync(join(S.dir, id("conta-a"), "midia", "orla", "so-de-a.svg"), "<svg/>");
  assert.equal((await pede("/midia/orla/so-de-a.svg", "sid-a")).status, 200);
  assert.equal((await pede("/midia/orla/so-de-a.svg", "sid-b")).status, 404);
  const fuga = `${id("conta-a")}%2fmidia%2forla%2fso-de-a.svg`;
  for (const p of [`/midia/_logos/%2e%2e%2f%2e%2e%2f%2e%2e%2f${fuga}`, `/midia/..%2f..%2f${fuga}`, `/midia/_logos/..%5c..%5c..%5c${fuga.replaceAll("%2f", "%5c")}`, `/midia/orla%2f..%2f..%2f..%2f${fuga}`, `/midia/%2e%2e/%2e%2e/_sessoes.json`, `/ui/..%2f..%2fpackage.json`])
    assert.ok([403, 404].includes((await pede(p, "sid-b")).status), p);

  const zipA = unzipSync(new Uint8Array(await (await pede("/api/workspace/zip", "sid-a")).arrayBuffer()));
  assert.ok(new TextDecoder().decode(zipA["dados/orla.json"]).includes("segredo-da-conta-a"));
  assert.ok(zipA["midia/orla/so-de-a.svg"] && zipA["atlas.config.json"]);
  const rB = await pede("/api/workspace/zip", "sid-b");
  assert.equal(rB.headers.get("content-type"), "application/zip");
  const zipB = unzipSync(new Uint8Array(await rB.arrayBuffer()));
  assert.ok(!new TextDecoder().decode(zipB["dados/orla.json"]).includes("segredo-da-conta-a") && !zipB["midia/orla/so-de-a.svg"]);
});

test("invite link works inside the inviter's workspace, with the invite's role", async () => {
  await pede("/api/indice", "sid-a");
  const arq = join(S.dir, id("conta-a"), "dados", "_acessos.json"), a = JSON.parse(readFileSync(arq, "utf8"));
  a.tokens = { bia: { hash: hashToken("tok-bia") } }; writeFileSync(arq, JSON.stringify(a));
  const r = await pede(`/?w=${id("conta-a")}&t=tok-bia`);
  assert.equal(r.status, 302); assert.equal(r.headers.get("location"), "/");
  const cookies = r.headers.getSetCookie().map((c) => c.split(";")[0]);
  assert.deepEqual(cookies.sort(), [`atlas_t=tok-bia`, `atlas_w=${id("conta-a")}`]);
  const eu = await (await pede("/api/eu", null, { headers: { cookie: `atlas_visant=sid-b; ${cookies.join("; ")}` } })).json();
  assert.equal(eu.cargo, "freelancer"); assert.equal(eu.workspace, id("conta-a"));
  assert.equal((await pede("/api/workspace/zip", null, { headers: { cookie: `atlas_visant=sid-b; ${cookies.join("; ")}` } })).status, 403, "invitee does not download the owner's workspace");
  // sem o token certo, o cookie do workspace não abre nada: B volta pro dele
  const outro = await (await pede("/api/eu", null, { headers: { cookie: `atlas_visant=sid-b; atlas_w=${id("conta-a")}; atlas_t=errado` } })).json();
  assert.equal(outro.workspace, id("conta-b")); assert.equal(outro.cargo, "admin");
});

test("cloud invites: the owner creates a link, the invitee uses it, the owner revokes it; nobody else manages invites", async () => {
  const post = (sid, body, o = {}) => pede("/api/convites", sid, { method: "POST", body: JSON.stringify(body), ...o });
  assert.equal((await post(null, { pessoa: "rui", cargo: "freelancer" })).status, 401);
  assert.equal((await post("sid-a", { pessoa: "rui" })).status, 400, "a new person needs a role");
  assert.equal((await post("sid-a", { pessoa: "rui", cargo: "rei" })).status, 400);
  const r = await (await post("sid-a", { pessoa: "rui", cargo: "freelancer" })).json();
  const link = new URL(r.link);
  assert.equal(link.origin, "https://atlas.exemplo.test"); assert.equal(link.searchParams.get("w"), id("conta-a"));
  const lista = await (await pede("/api/convites", "sid-a")).json();
  assert.ok(lista.pessoas.some((x) => x.id === "rui" && x.cargo === "freelancer" && x.convite));
  assert.ok(lista.cargos.some((c) => c.id === "freelancer"));
  const entra = await pede(link.pathname + link.search);
  const ck = `atlas_visant=sid-b; ${entra.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ")}`;
  const eu = await (await pede("/api/eu", null, { headers: { cookie: ck } })).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.pessoa, "rui"); assert.equal(eu.convida, false);
  assert.equal((await post(null, { pessoa: "intruso", cargo: "admin" }, { headers: { cookie: ck } })).status, 403, "the invitee cannot invite");
  assert.equal((await pede("/api/convites", null, { headers: { cookie: ck } })).status, 403);
  assert.equal((await pede("/api/convites/rui", "sid-a", { method: "DELETE" })).status, 200);
  const depois = await (await pede("/api/eu", null, { headers: { cookie: ck } })).json();
  assert.equal(depois.workspace, id("conta-b"), "revoked: back to their own workspace");
});

test("limits: request body size and per-account rate", async () => {
  const grande = await pede("/api/mapa/orla/decisao", "sid-a", { method: "POST", body: JSON.stringify({ titulo: "x", oque: "y".repeat(60000) }) });
  assert.equal(grande.status, 413);
  let ultimo;
  for (let i = 0; i < 61; i++) ultimo = await pede("/api/icones", "sid-c");
  assert.equal(ultimo.status, 429);
  assert.equal((await pede("/api/icones", "sid-a")).status, 200, "one account's limit does not block another");
});

test("workspace quota blocks writes once the workspace is over the limit", async () => {
  const s = await subir({ ATLAS_COTA_MB: "0.001" });
  const r = await fetch(`${s.base}/api/mapa/orla/decisao`, { method: "POST", headers: { cookie: "atlas_visant=sid-a" }, body: JSON.stringify({ titulo: "x", oque: "y" }) });
  assert.equal(r.status, 507);
  assert.equal((await fetch(`${s.base}/api/mapa/orla`, { headers: { cookie: "atlas_visant=sid-a" } })).status, 200, "reading still works");
});

test("cloud AI goes through the Visant provider; no credits is a clear 402 with the plans link", async () => {
  const { cofre } = await import("../scripts/entrar-visant.mjs");
  const { createServer } = await import("node:http");
  let pedido;
  const api = createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      pedido = { url: req.url, auth: req.headers.authorization, corpo: JSON.parse(b) };
      res.writeHead(402, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "insufficient_credits", required: 1, available: 0, plansUrl: "https://planos.exemplo.test" }));
    });
  }).listen(0);
  try {
    const s = await subir({ VISANT_API: `http://127.0.0.1:${api.address().port}` });
    const arq = join(s.dir, "_sessoes.json"), ss = JSON.parse(readFileSync(arq, "utf8")), c = cofre(SEGREDO);
    Object.assign(ss[chaveSessao("sid-a")], { at: c.cifrar("AT-A"), atAte: Date.now() + 3600000, rt: c.cifrar("RT-A") });
    writeFileSync(arq, JSON.stringify(ss));
    const r = await fetch(`${s.base}/api/mapa/orla/extrair`, { method: "POST", headers: { cookie: "atlas_visant=sid-a" }, body: JSON.stringify({ texto: "a cor é verde" }) });
    assert.equal(r.status, 402);
    const j = await r.json();
    assert.equal(j.codigo, "semCreditos"); assert.equal(j.planos, "https://planos.exemplo.test"); assert.match(j.erro, /sua conta da Visant/);
    assert.equal(pedido.url, "/api/ai/json"); assert.equal(pedido.auth, "Bearer AT-A"); assert.equal(pedido.corpo.temperature, 0.2);
    assert.ok(pedido.corpo.prompt.includes("a cor é verde") && pedido.corpo.schema.properties.decisoes);
  } finally { api.close(); }
});

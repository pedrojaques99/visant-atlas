// node:test: the server enforces access. Starts Atlas on the example workspace (a temp copy) and asks as the
// local owner, as a remote person with a personal link, and as a stranger. "Remote" = request with X-Forwarded-For.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashToken } from "../scripts/acessos.mjs";

const RAIZ = join(import.meta.dirname, "..");
const PORTA = 5290 + Math.floor(Math.random() * 50);
const BASE = `http://127.0.0.1:${PORTA}`;
const REMOTO = { "x-forwarded-for": "203.0.113.7" };
let dir, srv;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-"));
  cpSync(join(RAIZ, "exemplo"), dir, { recursive: true });
  const arq = join(dir, "dados", "_acessos.json"), a = JSON.parse(readFileSync(arq, "utf8"));
  a.pessoas.caio = { cargo: "freelancer" }; // sem tarefa nenhuma
  a.tokens = { bia: { hash: hashToken("tok-bia") }, caio: { hash: hashToken("tok-caio") } };
  writeFileSync(arq, JSON.stringify(a));
  srv = spawn(process.execPath, [join(RAIZ, "server.mjs")], { env: { ...process.env, ATLAS_DIR: dir, PORT: String(PORTA) }, stdio: "pipe" });
  for (let i = 0; i < 150; i++) { try { await fetch(`${BASE}/ui/index.html`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("server did not start");
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

const pede = (p, { token, ...o } = {}) => fetch(BASE + p, { redirect: "manual", ...o, headers: { ...REMOTO, ...(token && { cookie: `atlas_t=${token}` }), ...o.headers } });

test("local owner sees the whole studio map", async () => {
  const r = await fetch(`${BASE}/api/mapa/agencia`); assert.equal(r.status, 200);
  const m = await r.json(); assert.ok(m.nos.some((n) => n.id === "T-1") && m.nos.some((n) => n.id === "T-3"));
});
test("stranger gets 401 on data, media and the page", async () => {
  for (const p of ["/api/mapa/agencia", "/api/indice", "/midia/_logos/orla.svg"]) assert.equal((await pede(p)).status, 401, p);
  const r = await pede("/"); assert.equal(r.status, 401); assert.match(await r.text(), /personal link/);
});
test("personal link becomes an HttpOnly cookie and leaves the URL", async () => {
  const r = await pede("/?mapa=orla&t=tok-bia");
  assert.equal(r.status, 302);
  assert.match(r.headers.get("set-cookie"), /^atlas_t=tok-bia; HttpOnly; SameSite=Lax/);
  assert.equal(r.headers.get("location"), "/?mapa=orla");
});
test("freelancer sees only their own tasks", async () => {
  const m = await (await pede("/api/mapa/agencia", { token: "tok-bia" })).json();
  const tarefas = m.nos.filter((n) => n.tipo === "tarefa").map((n) => n.id).sort();
  assert.deepEqual(tarefas, ["T-2", "T-3"]);
  assert.equal(m.acesso.cargo, "freelancer");
});
test("freelancer cannot write decisions", async () => {
  const r = await pede("/api/mapa/orla/decisao", { token: "tok-bia", method: "POST", body: JSON.stringify({ titulo: "x" }) });
  assert.equal(r.status, 403);
});
test("freelancer without tasks sees no brand at all", async () => {
  assert.deepEqual((await (await pede("/api/indice", { token: "tok-caio" })).json()).map((i) => i.slug), ["agencia"]);
  assert.equal((await pede("/api/mapa/orla", { token: "tok-caio" })).status, 403);
  assert.equal((await pede("/api/mapas", { token: "tok-caio" }).then((r) => r.json())).length, 1);
});
test("a wrong token is a stranger", async () => {
  assert.equal((await pede("/api/mapa/agencia", { token: "nope" })).status, 401);
});

test("/api/eu tells the UI who you are and what you can do", async () => {
  const dono = await (await fetch(`${BASE}/api/eu`)).json();
  assert.equal(dono.cargo, "admin"); assert.equal(dono.local, true); assert.ok(dono.permite.includes("previa"));
  assert.deepEqual(dono.opcoesPrevia.map((o) => o.valor).sort(), ["bia", "caio", "comercial", "producao"]);
  const bia = await (await pede("/api/eu", { token: "tok-bia" })).json();
  assert.equal(bia.cargo, "freelancer"); assert.equal(bia.local, false); assert.deepEqual(bia.opcoesPrevia, []);
});
test("admin preview: ?como= sets a cookie and every answer is pruned for that role", async () => {
  const r = await fetch(`${BASE}/?mapa=agencia&como=bia`, { redirect: "manual" });
  assert.equal(r.headers.get("location"), "/?mapa=agencia");
  const cookie = r.headers.get("set-cookie").split(";")[0];
  assert.equal(cookie, "atlas_como=bia");
  const eu = await (await fetch(`${BASE}/api/eu`, { headers: { cookie } })).json();
  assert.equal(eu.cargo, "freelancer"); assert.equal(eu.previa.como, "bia"); assert.equal(eu.previa.de.cargo, "admin");
  assert.ok(eu.opcoesPrevia.length, "the admin can still switch previews");
  const m = await (await fetch(`${BASE}/api/mapa/agencia`, { headers: { cookie } })).json();
  assert.deepEqual(m.nos.filter((n) => n.tipo === "tarefa").map((n) => n.id).sort(), ["T-2", "T-3"]);
  const w = await fetch(`${BASE}/api/mapa/orla/decisao`, { method: "POST", headers: { cookie }, body: "{}" });
  assert.equal(w.status, 403, "a preview writes with the previewed role");
  const sai = await fetch(`${BASE}/?como=`, { redirect: "manual" });
  assert.match(sai.headers.get("set-cookie"), /^atlas_como=; .*Max-Age=0/);
});
test("a freelancer cannot use the preview cookie to see more", async () => {
  const eu = await (await pede("/api/eu", { token: "tok-bia", headers: { cookie: "atlas_t=tok-bia; atlas_como=comercial" } })).json();
  assert.equal(eu.cargo, "freelancer"); assert.equal(eu.previa, null);
});
test("category icons: only roles with editarIcones change them, and only to real icons", async () => {
  const put = (body, o = {}) => fetch(`${BASE}/api/icones`, { method: "PUT", body: JSON.stringify(body), ...o });
  assert.equal((await put({ tipo: "gosto", icone: "not-an-icon" })).status, 400);
  assert.deepEqual(await (await put({ tipo: "gosto", icone: "heart" })).json(), { gosto: "heart" });
  assert.deepEqual(await (await fetch(`${BASE}/api/icones`)).json(), { gosto: "heart" });
  assert.equal((await pede("/api/icones", { token: "tok-bia", method: "PUT", body: JSON.stringify({ tipo: "gosto", icone: "star" }) })).status, 403);
  assert.deepEqual(await (await put({ tipo: "gosto", icone: "" })).json(), {});
});
test("Quadro: moving a task needs moverTarefa and a valid board status", async () => {
  const bia = await pede("/api/board/tarefa/T-1/estado", { token: "tok-bia", method: "POST", body: JSON.stringify({ para: "review" }) });
  assert.equal(bia.status, 403); // freelancer não mexe no board
  const ruim = await fetch(`${BASE}/api/board/tarefa/T-1/estado`, { method: "POST", body: JSON.stringify({ para: "stand-by" }) });
  assert.equal(ruim.status, 400); // o board só aceita scheduled, doing, review, done
  const some = await fetch(`${BASE}/api/board/tarefa/NAO-EXISTE/estado`, { method: "POST", body: JSON.stringify({ para: "review" }) });
  assert.equal(some.status, 404);
});
test("invites: the local owner creates and revokes links; a remote admin cannot", async () => {
  const r = await (await fetch(`${BASE}/api/convites`, { method: "POST", body: JSON.stringify({ pessoa: "bia" }) })).json();
  const t = new URL(r.link).searchParams.get("t");
  assert.ok(t && !new URL(r.link).searchParams.has("w"));
  assert.equal((await pede("/api/eu", { token: t }).then((x) => x.json())).pessoa, "bia");
  assert.equal((await pede("/api/eu", { token: "tok-bia" })).status, 401, "a new link replaces the old one");
  assert.equal((await pede("/api/convites", { token: t })).status, 403);
  assert.equal((await fetch(`${BASE}/api/convites/bia`, { method: "DELETE" })).status, 200);
  assert.equal((await pede("/api/eu", { token: t })).status, 401);
});

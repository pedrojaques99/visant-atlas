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
  for (let i = 0; i < 50; i++) { try { await fetch(`${BASE}/ui/index.html`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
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

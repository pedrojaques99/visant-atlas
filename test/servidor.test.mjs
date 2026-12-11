// node:test: the server enforces access. Starts Atlas on the example workspace (a temp copy) and asks as the
// local owner, as a remote person with a personal link, and as a stranger. "Remote" = request with X-Forwarded-For.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashToken } from "../scripts/acessos.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const REMOTO = { "x-forwarded-for": "203.0.113.7" };
let dir, S, BASE;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-"));
  cpSync(join(RAIZ, "exemplo"), dir, { recursive: true });
  const arq = join(dir, "dados", "_acessos.json"), a = JSON.parse(readFileSync(arq, "utf8"));
  a.pessoas.caio = { cargo: "freelancer" }; // sem tarefa nenhuma
  a.tokens = { bia: { hash: hashToken("tok-bia") }, caio: { hash: hashToken("tok-caio") } };
  writeFileSync(arq, JSON.stringify(a));
  S = await subirServidor({ ATLAS_DIR: dir }); BASE = S.base;
});
after(async () => { await S?.parar(); rmSync(dir, { recursive: true, force: true }); });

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
const orla = () => readFileSync(join(dir, "dados", "orla.json"), "utf8");
test("freelancer cannot write: decisions, icons, pending items and replacements stay as they were on disk", async () => {
  const m = JSON.parse(orla()); m.pendentes = [{ pid: "pX1", titulo: "pendente", origem: "sugestão" }]; writeFileSync(join(dir, "dados", "orla.json"), JSON.stringify(m, null, 2));
  const antes = orla(), icones = join(dir, "dados", "_icones.json"), iconesAntes = existsSync(icones) && readFileSync(icones, "utf8");
  assert.equal((await pede("/api/mapa/orla/decisao", { token: "tok-bia", method: "POST", body: JSON.stringify({ titulo: "x" }) })).status, 403);
  assert.equal((await pede("/api/icones", { token: "tok-bia", method: "PUT", body: JSON.stringify({ tipo: "marca", icone: "acorn" }) })).status, 403);
  assert.equal((await pede("/api/mapa/orla/pendente/pX1", { token: "tok-bia" })).status, 404, "GET never mutates");
  assert.equal((await pede("/api/mapa/orla/pendente/pX1", { token: "tok-bia", method: "DELETE" })).status, 403);
  assert.equal((await pede("/api/mapa/orla/substituir/d-areia", { token: "tok-bia", method: "POST", body: "{}" })).status, 403);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(orla(), antes, "orla.json unchanged");
  assert.equal(existsSync(icones) && readFileSync(icones, "utf8"), iconesAntes, "_icones.json unchanged");
});
const cru = (path, headers = {}, method = "GET") => new Promise((ok, erro) => request({ host: "127.0.0.1", port: S.porta, path, method, headers }, (r) => { r.resume(); ok(r); }).on("error", erro).end());
test("no open redirect: ?como= and ?t= on a path like /.//evil stay on this site", async () => {
  for (const p of ["/.//evil.example/?como=", "//evil.example/?como=", "/\\evil.example/?t=x"]) {
    const r = await cru(p);
    assert.equal(r.statusCode, 302, p); assert.match(r.headers.location, /^\/(?![/\\])/, p);
  }
});
test("local owner needs a local Host (DNS rebinding) and, to write, a local Origin (cross-site POST)", async () => {
  assert.equal((await cru("/api/eu", { host: "evil.example" })).statusCode, 401);
  assert.equal((await cru("/api/eu", { host: `localhost:${S.porta}` })).statusCode, 200);
  assert.equal((await cru("/api/eu", { host: `localhost:${S.porta + 1}` })).statusCode, 401);
  const antes = orla();
  const r = await fetch(`${BASE}/api/mapa/orla/decisao`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ titulo: "cross-site", oque: "x" }) });
  assert.equal(r.status, 403); assert.equal(orla(), antes);
  // Origin sem porta é a porta 80: não é o Atlas desta porta
  const semPorta = await fetch(`${BASE}/api/mapa/orla/decisao`, { method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify({ titulo: "sem-porta", oque: "x" }) });
  assert.equal(semPorta.status, 403); assert.equal(orla(), antes);
  const ok = await fetch(`${BASE}/api/icones`, { method: "PUT", headers: { origin: `http://localhost:${S.porta}` }, body: JSON.stringify({ tipo: "gosto", icone: "" }) });
  assert.equal(ok.status, 200);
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

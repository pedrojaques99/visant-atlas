// node:test: modo nuvem (ATLAS_MODO=nuvem). Duas contas com sessões falsas (gravadas direto no arquivo de sessões):
// A nunca lê o que é de B (mapa, mídia, cache, zip), sem sessão é 401, a primeira entrada cria o workspace do exemplo.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { hashToken } from "../scripts/acessos.mjs";
import { subirServidor } from "./_servidor.mjs";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const ORIGEM = "https://atlas.exemplo.test";
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const chaveSessao = (sid) => createHash("sha256").update(sid).digest("base64url");
const servidores = [];

async function subir(env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-nuvem-")), longe = Date.now() + 86400000;
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify({
    [chaveSessao("sid-a")]: { perfil: { sub: "conta-a", nome: "A" }, ate: longe },
    [chaveSessao("sid-b")]: { perfil: { sub: "conta-b", nome: "B" }, ate: longe },
    [chaveSessao("sid-c")]: { perfil: { sub: "conta-c", nome: "C" }, ate: longe },
    [chaveSessao("sid-d")]: { perfil: { sub: "conta-d", nome: "D" }, ate: longe },
  }));
  servidores.push({ dir });
  const s = await subirServidor({ ATLAS_MODO: "nuvem", NUVEM_DIR: dir, ATLAS_URL_PUBLICA: ORIGEM, ATLAS_SEGREDO: SEGREDO, ATLAS_MAX_UPLOAD_MB: "0.05", ATLAS_TAXA_MIN: "60", ...env });
  Object.assign(servidores.at(-1), s);
  return { ...s, dir };
}
after(async () => { for (const s of servidores) { await s.parar?.(); rmSync(s.dir, { recursive: true, force: true }); } });

let S;
before(async () => { S = await subir(); });
// escrita leva o Origin da própria página, como o navegador manda
const escreve = (o) => o.method && o.method !== "GET" && o.method !== "HEAD";
const pede = (p, sid, o = {}) => fetch(S.base + p, { redirect: "manual", ...o, headers: { ...(escreve(o) && { origin: ORIGEM }), ...(sid && { cookie: `__Host-atlas_visant=${sid}` }), ...o.headers } });
const disco = (...p) => readFileSync(join(S.dir, ...p), "utf8");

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

/** Aceita um convite como `sid`: abre o link, aceita na tela. Devolve o cookie de quem aceitou. */
async function aceitar(link, sid) {
  const u = new URL(link), r = await pede(u.pathname + u.search, sid);
  assert.equal(r.status, 302); assert.equal(r.headers.get("location"), "/");
  const pendente = r.headers.getSetCookie().map((c) => c.split(";")[0]);
  assert.equal(pendente.length, 1); assert.match(pendente[0], /^atlas_convite=/); // nada abre antes do aceite
  const ck = `__Host-atlas_visant=${sid}; ${pendente[0]}`;
  assert.match(await (await pede("/", null, { headers: { cookie: ck } })).text(), /data-convite/);
  const ac = await pede("/api/convite/aceitar", null, { method: "POST", headers: { cookie: ck } });
  return { status: ac.status, ck: `__Host-atlas_visant=${sid}; ${ac.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !/=$/.test(c)).join("; ")}` };
}

test("cloud invites: owner creates, the invite is bound to the first account that accepts it, revoke closes it", async () => {
  const post = (sid, body, o = {}) => pede("/api/convites", sid, { method: "POST", body: JSON.stringify(body), ...o });
  assert.equal((await post(null, { pessoa: "rui", cargo: "freelancer" })).status, 401);
  assert.equal((await post("sid-a", { pessoa: "rui" })).status, 400, "a new person needs a role");
  const r = await (await post("sid-a", { pessoa: "rui", cargo: "freelancer" })).json();
  const link = new URL(r.link);
  assert.equal(link.origin, ORIGEM); assert.equal(link.searchParams.get("w"), id("conta-a"));
  const conviteAntes = JSON.parse(disco(id("conta-a"), "dados", "_acessos.json")).tokens.rui;
  assert.ok(conviteAntes.hash && !conviteAntes.sub);

  // só abrir o link (GET) não vale como aceite
  const so = await pede(link.pathname + link.search, "sid-b"), ckSo = `__Host-atlas_visant=sid-b; ${so.headers.getSetCookie()[0].split(";")[0]}`;
  assert.deepEqual(await (await pede("/api/convite", null, { headers: { cookie: ckSo } })).json(), { org: "Nimbus Studio", cargo: "Freelancer" });
  assert.equal((await (await pede("/api/eu", "sid-b")).json()).workspace, id("conta-b"));

  const b = await aceitar(r.link, "sid-b");
  assert.equal(b.status, 200);
  assert.equal(JSON.parse(disco(id("conta-a"), "dados", "_acessos.json")).tokens.rui.sub, "conta-b", "bound on disk to B's account");
  const eu = await (await pede("/api/eu", null, { headers: { cookie: b.ck } })).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.pessoa, "rui"); assert.equal(eu.convida, false); assert.equal(eu.meu, id("conta-b"));

  // C pega o mesmo link (vazou): não aceita, e nem os cookies de B servem pra C
  const c = await aceitar(r.link, "sid-c");
  assert.equal(c.status, 409);
  assert.equal(JSON.parse(disco(id("conta-a"), "dados", "_acessos.json")).tokens.rui.sub, "conta-b");
  const roubado = b.ck.replace("sid-b", "sid-c");
  assert.equal((await (await pede("/api/eu", null, { headers: { cookie: roubado } })).json()).workspace, id("conta-c"));

  const acessosAntes = disco(id("conta-a"), "dados", "_acessos.json");
  assert.equal((await post(null, { pessoa: "intruso", cargo: "admin" }, { headers: { cookie: b.ck } })).status, 403, "the invitee cannot invite");
  assert.equal(disco(id("conta-a"), "dados", "_acessos.json"), acessosAntes);
  assert.equal((await pede("/api/convites", null, { headers: { cookie: b.ck } })).status, 403);

  // voltar pro meu workspace apaga os cookies do convite
  const volta = await pede("/api/workspace/meu", null, { method: "POST", headers: { cookie: b.ck } });
  assert.deepEqual(volta.headers.getSetCookie().map((x) => x.split(";")[0]).sort(), ["atlas_como=", "atlas_t=", "atlas_w="]);
  assert.equal((await pede("/api/convites/rui", "sid-a", { method: "DELETE" })).status, 200);
  assert.ok(!JSON.parse(disco(id("conta-a"), "dados", "_acessos.json")).tokens.rui);
  assert.equal((await (await pede("/api/eu", null, { headers: { cookie: b.ck } })).json()).workspace, id("conta-b"), "revoked: back to their own workspace");
  // sair apaga a sessão e todos os cookies do Atlas (o sid-b morre aqui: fica por último)
  const sai = await pede("/api/auth/visant/sair", null, { method: "POST", headers: { cookie: b.ck } });
  assert.deepEqual(sai.headers.getSetCookie().map((x) => x.split(";")[0]).sort(), ["__Host-atlas_visant=", "atlas_como=", "atlas_convite=", "atlas_t=", "atlas_w="]);
});

test("workspace switcher: an account lists its own + accepted invites, switches without the invite link, revoke closes it", async () => {
  const r = await (await pede("/api/convites", "sid-a", { method: "POST", body: JSON.stringify({ pessoa: "lia", cargo: "freelancer" }) })).json();
  const b = await aceitar(r.link, "sid-d"); assert.equal(b.status, 200);
  const lista = await (await pede("/api/workspaces", "sid-d")).json();
  assert.deepEqual(lista.workspaces.map((x) => x.id).sort(), [id("conta-a"), id("conta-d")].sort());
  assert.equal(lista.workspaces.find((x) => x.id === id("conta-a")).cargo, "Freelancer");
  // voltou pro dele (cookies do convite apagados) e volta pra agência só pelo menu, sem o link
  await pede("/api/workspace/meu", "sid-d", { method: "POST" });
  const abre = await pede("/api/workspace/abrir", "sid-d", { method: "POST", body: JSON.stringify({ w: id("conta-a") }) });
  assert.equal(abre.status, 204);
  const ck = `__Host-atlas_visant=sid-d; ${abre.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !/=$/.test(c)).join("; ")}`;
  assert.doesNotMatch(ck, /atlas_t=/, "no invite link in the cookie");
  const eu = await (await pede("/api/eu", null, { headers: { cookie: ck } })).json();
  assert.equal(eu.workspace, id("conta-a")); assert.equal(eu.pessoa, "lia"); assert.equal(eu.convida, false);
  // C forja o atlas_w de A: abre o dele; e não consegue trocar pra A
  assert.equal((await (await pede("/api/eu", null, { headers: { cookie: ck.replace("sid-d", "sid-c") } })).json()).workspace, id("conta-c"));
  assert.equal((await pede("/api/workspace/abrir", "sid-c", { method: "POST", body: JSON.stringify({ w: id("conta-a") }) })).status, 404);
  assert.equal((await pede("/api/workspace/abrir", "sid-d", { method: "POST", body: JSON.stringify({ w: "../../x" }) })).status, 404);
  // revogado: o cookie não abre mais a agência
  assert.equal((await pede("/api/convites/lia", "sid-a", { method: "DELETE" })).status, 200);
  assert.equal((await (await pede("/api/eu", null, { headers: { cookie: ck } })).json()).workspace, id("conta-d"));
});

test("an invited freelancer cannot write: decisions, icons and pending items stay as they were on disk", async () => {
  const r = await (await pede("/api/convites", "sid-a", { method: "POST", body: JSON.stringify({ pessoa: "bia", cargo: "freelancer" }) })).json();
  const { ck } = await aceitar(r.link, "sid-c");
  const arq = join(S.dir, id("conta-a"), "dados", "orla.json"), m = JSON.parse(readFileSync(arq, "utf8"));
  m.pendentes = [{ pid: "pX1", titulo: "pendente", origem: "sugestão" }]; writeFileSync(arq, JSON.stringify(m));
  const antes = readFileSync(arq, "utf8"), icones = join(S.dir, id("conta-a"), "dados", "_icones.json"), iconesAntes = existsSync(icones) && readFileSync(icones, "utf8");
  const como = (p, o = {}) => pede(p, null, { ...o, headers: { cookie: ck } });
  assert.equal((await (await como("/api/eu")).json()).cargo, "freelancer");
  assert.equal((await como("/api/mapa/orla/decisao", { method: "POST", body: JSON.stringify({ titulo: "injetada" }) })).status, 403);
  assert.equal((await como("/api/icones", { method: "PUT", body: JSON.stringify({ tipo: "marca", icone: "acorn" }) })).status, 403);
  assert.equal((await como("/api/mapa/orla/pendente/pX1")).status, 404, "GET never mutates");
  assert.equal((await como("/api/mapa/orla/pendente/pX1", { method: "DELETE" })).status, 403);
  assert.equal((await como("/api/mapa/orla/substituir/d-areia", { method: "POST", body: "{}" })).status, 403);
  await new Promise((x) => setTimeout(x, 200));
  assert.equal(readFileSync(arq, "utf8"), antes, "orla.json unchanged");
  assert.equal(existsSync(icones) && readFileSync(icones, "utf8"), iconesAntes, "_icones.json unchanged");
});

test("CSRF: a write without the public Origin is refused and nothing changes on disk", async () => {
  const arq = join(S.dir, id("conta-a"), "dados", "orla.json"), antes = readFileSync(arq, "utf8");
  for (const origin of [undefined, "https://evil.example"]) {
    const r = await fetch(`${S.base}/api/mapa/orla/decisao`, { method: "POST", headers: { cookie: "__Host-atlas_visant=sid-a", ...(origin && { origin }) }, body: JSON.stringify({ titulo: "csrf", oque: "x" }) });
    assert.equal(r.status, 403);
  }
  assert.equal(readFileSync(arq, "utf8"), antes);
});

test("per-workspace responses are private and vary by cookie; UI code is not", async () => {
  for (const p of ["/midia/_logos/orla.svg", "/api/mapa/orla", "/api/indice"]) {
    const r = await pede(p, "sid-a");
    assert.match(r.headers.get("cache-control"), /private/, p); assert.match(r.headers.get("vary"), /cookie/i, p);
  }
  assert.doesNotMatch((await pede("/ui/i18n/en.json")).headers.get("cache-control"), /private/);
});

test("the cloud server refuses a short secret", async () => {
  await assert.rejects(subir({ ATLAS_SEGREDO: "curto" }), /32/);
});

test("limits: request body size and per-account rate", async () => {
  const arq = join(S.dir, id("conta-a"), "dados", "orla.json"), antes = readFileSync(arq, "utf8");
  // 30 mil "ç" = 60 mil bytes: o limite conta bytes, não caracteres
  const grande = await pede("/api/mapa/orla/decisao", "sid-a", { method: "POST", body: JSON.stringify({ titulo: "x", oque: "ç".repeat(30000) }) }).catch((e) => ({ status: e.cause?.code || "reset" }));
  assert.ok([413, "ECONNRESET", "UND_ERR_SOCKET", "reset"].includes(grande.status), String(grande.status));
  assert.equal(readFileSync(arq, "utf8"), antes);
  let ultimo;
  for (let i = 0; i < 61; i++) ultimo = await pede("/api/icones", "sid-c");
  assert.equal(ultimo.status, 429);
  assert.equal((await pede("/api/icones", "sid-a")).status, 200, "one account's limit does not block another");
});

test("workspace quota blocks writes once the workspace is over the limit", async () => {
  const s = await subir({ ATLAS_COTA_MB: "0.001" });
  const r = await fetch(`${s.base}/api/mapa/orla/decisao`, { method: "POST", headers: { cookie: "__Host-atlas_visant=sid-a", origin: ORIGEM }, body: JSON.stringify({ titulo: "x", oque: "y" }) });
  assert.equal(r.status, 507);
  assert.equal((await fetch(`${s.base}/api/mapa/orla`, { headers: { cookie: "__Host-atlas_visant=sid-a" } })).status, 200, "reading still works");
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
    const r = await fetch(`${s.base}/api/mapa/orla/extrair`, { method: "POST", headers: { cookie: "__Host-atlas_visant=sid-a", origin: ORIGEM }, body: JSON.stringify({ texto: "a cor é verde" }) });
    assert.equal(r.status, 402);
    const j = await r.json();
    assert.equal(j.codigo, "semCreditos"); assert.equal(j.planos, "https://planos.exemplo.test"); assert.match(j.erro, /sua conta da Visant/);
    assert.equal(pedido.url, "/api/ai/json"); assert.equal(pedido.auth, "Bearer AT-A"); assert.equal(pedido.corpo.temperature, 0.2);
    assert.ok(pedido.corpo.prompt.includes("a cor é verde") && pedido.corpo.schema.properties.decisoes);
  } finally { await new Promise((ok) => api.close(ok)); }
});

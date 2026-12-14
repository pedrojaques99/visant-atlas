// node:test: o Atlas local avisa das atualizações da nuvem (PLAN-nuvem, "nuvem → local"). O servidor real sobe em modo
// local contra uma nuvem falsa (servidor http com o contrato de /api/workspace/versao e /zip). Cobre: sem base nada conta,
// atualização, edição local, conflito, o clique (backup, base nova, conflito intocado), zip malicioso, redirecionamento
// que não leva o token, nuvem configurada pra outra origem, e a nuvem real (modo nuvem) devolvendo 404 em /api/nuvem/*.
// Só fixtures: nenhum dado de cliente.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, cpSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { zipSync } from "fflate";
import { cofre } from "../scripts/entrar-visant.mjs";
import { arquivosDoWorkspace, sha256 } from "../scripts/pacote-workspace.mjs";
import { criarNuvemLocal } from "../scripts/nuvem-local.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";
import { zipCru } from "./_zip.mjs";

const TOKEN = "tok-nuvem-de-teste";
const A = "dados/atelier-lumen.json", B = "dados/orla.json", C = "dados/_licoes.json", D = "dados/_board.json";
let nuvem, nuvemUrl, espiao, espiaoPedidos = [], L, tmp, ws, mcp;
const cloud = { arq: {}, modo: "normal", pedidos: [], n304: 0 };
const muda = (txt, marca) => JSON.stringify({ ...JSON.parse(txt), nota: marca });
const lerWs = (rel) => readFileSync(join(ws, rel), "utf8");
const gravaWs = (rel, txt) => { mkdirSync(dirname(join(ws, rel)), { recursive: true }); writeFileSync(join(ws, rel), txt); };
const estado = async () => (await fetch(`${L.base}/api/nuvem/estado`)).json();
const post = (p, corpo = {}) => fetch(`${L.base}${p}`, { method: "POST", headers: { origin: L.base }, body: JSON.stringify(corpo) });

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), "atlas-nuvem-avisa-"));
  ws = join(tmp, "workspace"); mcp = join(tmp, "mcp");
  cpSync(join(RAIZ, "exemplo"), ws, { recursive: true });
  for (const [k, b] of Object.entries(arquivosDoWorkspace(ws))) cloud.arq[k] = b.toString("utf8");
  // a nuvem de hoje já difere do local em D (antes de vincular)
  cloud.arq[D] = muda(cloud.arq[D], "nuvem-antes-do-vinculo");
  espiao = createServer((req, res) => { espiaoPedidos.push(req.headers); res.end("x"); });
  await new Promise((ok) => espiao.listen(0, "127.0.0.1", ok));
  nuvem = createServer((req, res) => {
    cloud.pedidos.push({ url: req.url, auth: req.headers.authorization });
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); return res.end("{}"); }
    if (req.url === "/api/workspace/versao") {
      const corpo = JSON.stringify({ arquivos: Object.fromEntries(Object.entries(cloud.arq).map(([k, v]) => [k, sha256(Buffer.from(v))])) }), etag = `"${sha256(corpo).slice(0, 32)}"`;
      if (req.headers["if-none-match"] === etag) { cloud.n304++; res.writeHead(304, { etag }); return res.end(); }
      res.writeHead(200, { "content-type": "application/json", etag }); return res.end(corpo);
    }
    if (req.url === "/api/workspace/zip") {
      if (cloud.modo === "redireciona") { res.writeHead(302, { location: `http://127.0.0.1:${espiao.address().port}/zip` }); return res.end(); }
      if (cloud.modo === "malicioso") { res.writeHead(200, { "content-type": "application/zip" }); return res.end(zipCru([{ nome: "atlas.config.json", dados: Buffer.from("{}"), metodo: 8 }, { nome: "../evil.json", dados: Buffer.from("{}"), metodo: 8 }])); }
      res.writeHead(200, { "content-type": "application/zip" });
      return res.end(Buffer.from(zipSync(Object.fromEntries(Object.entries(cloud.arq).map(([k, v]) => [k, Buffer.from(v)])))));
    }
    res.writeHead(404); res.end("{}");
  });
  await new Promise((ok) => nuvem.listen(0, "127.0.0.1", ok));
  nuvemUrl = `http://127.0.0.1:${nuvem.address().port}`;
  // o login do MCP guardado como o mcp-sessao guarda (cifrado, chave à parte), pra esta origem
  mkdirSync(mcp, { recursive: true });
  const chave = randomBytes(32).toString("hex");
  writeFileSync(join(mcp, "chave"), chave);
  writeFileSync(join(mcp, "sessao-mcp"), cofre(chave).cifrar(JSON.stringify({ para: nuvemUrl, at: TOKEN, atAte: Date.now() + 36e5, rt: "rt-falso" })));
  L = await subirServidor({ ATLAS_DIR: ws, ATLAS_URL: nuvemUrl, ATLAS_MCP_DIR: mcp, ATLAS_NUVEM_INTERVALO_MS: "1" });
});
after(async () => {
  await L?.parar(); nuvem?.close(); espiao?.close();
  rmSync(tmp, { recursive: true, force: true }); rmSync(`${ws}.nuvem-anterior`, { recursive: true, force: true });
});

test("without a base nothing counts as an update; it only offers to link, and the pull refuses", async () => {
  const e = await estado();
  assert.equal(e.configurada, true); assert.equal(e.vinculada, false);
  assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [0, 0, 0]);
  assert.ok(e.ultimaChecagem);
  const r = await post("/api/nuvem/atualizar"); assert.equal(r.status, 409); assert.equal((await r.json()).codigo, "semBase");
  assert.ok(!existsSync(join(ws, ".nuvem-base.json")), "no base file yet");
});

test("linking takes the cloud as the starting point; today's difference is a local one, not an update", async () => {
  const r = await post("/api/nuvem/vincular"); assert.equal(r.status, 200);
  assert.ok(existsSync(join(ws, ".nuvem-base.json")));
  let e = await estado(); assert.equal(e.vinculada, true); assert.equal(e.atualizacoes, 0); assert.equal(e.locais, 1);
  gravaWs(D, cloud.arq[D]); // aceita o da nuvem aqui: de volta a zero
  e = await estado(); assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [0, 0, 0]);
});

test("one file changed in the cloud counts 1; a local-only edit is not an update; both sides is a conflict", async () => {
  cloud.arq[A] = muda(cloud.arq[A], "nuvem-a");
  let e = await estado(); assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [1, 0, 0]); assert.deepEqual(e.lista.atualizacoes, [A]);
  gravaWs(B, muda(lerWs(B), "local-b"));
  e = await estado(); assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [1, 0, 1]); assert.deepEqual(e.lista.locais, [B]);
  cloud.arq[C] = muda(cloud.arq[C], "nuvem-c"); gravaWs(C, muda(lerWs(C), "local-c"));
  e = await estado(); assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [1, 1, 1]); assert.deepEqual(e.lista.conflitos, [C]);
  assert.ok(cloud.n304 > 0, "unchanged cloud answers 304 to If-None-Match");
});

test("the click applies only the cloud-only change, backs up what it replaces, leaves conflicts alone, resets the count", async () => {
  const antesA = lerWs(A), antesB = lerWs(B), antesC = lerWs(C), geracao = (await estado()).geracao;
  const r = await post("/api/nuvem/atualizar"); assert.equal(r.status, 200);
  const j = await r.json(); assert.equal(j.atualizadas, 1); assert.equal(j.conflitos, 1); assert.equal(j.locais, 1);
  assert.equal(lerWs(A), cloud.arq[A], "updated from the cloud");
  assert.equal(lerWs(B), antesB, "local-only edit untouched"); assert.equal(lerWs(C), antesC, "conflict untouched");
  const bak = join(ws + ".nuvem-anterior"), pastas = readdirSync(bak); assert.equal(pastas.length, 1);
  assert.equal(readFileSync(join(bak, pastas[0], A), "utf8"), antesA, "previous version kept");
  const e = await estado(); assert.deepEqual([e.atualizacoes, e.conflitos, e.locais], [0, 1, 1]);
  assert.ok(e.geracao > geracao, "generation bumped so open screens reload");
  assert.equal((await fetch(`${L.base}/api/mapa/orla`)).status, 200, "the map still serves");
  const base = JSON.parse(readFileSync(join(ws, ".nuvem-base.json"), "utf8")); assert.equal(base.arquivos[A], sha256(Buffer.from(cloud.arq[A])));
});

test("a malicious zip from the cloud is refused and nothing is written", async () => {
  cloud.arq[A] = muda(cloud.arq[A], "nuvem-a2"); cloud.modo = "malicioso";
  const antes = lerWs(A);
  const r = await post("/api/nuvem/atualizar"); assert.equal(r.status, 400); assert.equal((await r.json()).codigo, "zipInvalido");
  assert.equal(lerWs(A), antes); assert.ok(!existsSync(join(tmp, "evil.json")) && !existsSync(join(ws, "..", "evil.json")));
  cloud.modo = "normal";
});

test("a redirect from the cloud is refused: no request leaves for another origin, and the token goes only to the configured one", async () => {
  cloud.modo = "redireciona";
  const r = await post("/api/nuvem/atualizar"); assert.equal(r.status, 502); assert.equal((await r.json()).codigo, "redirecionou");
  assert.equal(espiaoPedidos.length, 0, "the other origin got nothing, least of all the Bearer");
  assert.ok(cloud.pedidos.every((p) => p.auth === `Bearer ${TOKEN}`));
  cloud.modo = "normal";
  const r2 = await post("/api/nuvem/atualizar"); assert.equal(r2.status, 200, "back to normal it updates (the pending A change)");
});

test("a login stored for another origin is never used: the cloud is reported as not configured", async () => {
  const chamadas = [];
  const n = criarNuvemLocal({ url: nuvemUrl, raiz: () => ws, cota: 1e6, fetch: async (u) => { chamadas.push(u); return new Response("{}"); },
    sessao: { ler: () => ({ para: "https://outra-origem.example", at: "x" }), pedir: async (u) => { chamadas.push(u); return new Response("{}"); } } });
  assert.equal((await n.estado()).configurada, false); assert.deepEqual(chamadas, []);
  const sem = criarNuvemLocal({ url: "http://atlas.exemplo.test", raiz: () => ws, cota: 1e6, sessao: { ler: () => ({ para: "http://atlas.exemplo.test" }), pedir: async () => { throw new Error("nunca"); } } });
  assert.equal(sem.configurada(), false, "http outside localhost is never used");
});

test("in cloud mode /api/nuvem/* does not exist (404) and /api/workspace/versao is owner-only with an ETag", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-nuvem-modo-")), ORIGEM = "https://atlas.exemplo.test";
  const sid = "sid-versao", chave = createHash("sha256").update(sid).digest("base64url");
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify({ [chave]: { perfil: { sub: "conta-v", nome: "v" }, ate: Date.now() + 864e5 } }));
  const S = await subirServidor({ ATLAS_MODO: "nuvem", NUVEM_DIR: dir, ATLAS_URL_PUBLICA: ORIGEM, ATLAS_SEGREDO: "segredo-de-teste-com-mais-de-32-caracteres" });
  try {
    const pede = (p, o = {}, com = true) => fetch(S.base + p, { ...o, headers: { ...(o.method && { origin: ORIGEM }), ...(com && { cookie: `__Host-atlas_visant=${sid}` }), ...o.headers } });
    await pede("/api/eu"); // semeia
    for (const [p, m] of [["/api/nuvem/estado", "GET"], ["/api/nuvem/atualizar", "POST"], ["/api/nuvem/vincular", "POST"]]) assert.equal((await pede(p, { method: m })).status, 404, p);
    assert.equal((await pede("/api/workspace/versao", {}, false)).status, 401);
    const r = await pede("/api/workspace/versao"); assert.equal(r.status, 200); assert.match(r.headers.get("cache-control"), /no-store/);
    const j = await r.json(), etag = r.headers.get("etag");
    assert.equal(j.arquivos["atlas.config.json"], sha256(readFileSync(join(RAIZ, "exemplo", "atlas.config.json"))));
    assert.ok(Object.keys(j.arquivos).every((k) => !k.startsWith("dados/_acessos") && !/sessoes/.test(k)), "the same set as the zip: no invites, no sessions");
    assert.equal((await pede("/api/workspace/versao", { headers: { "if-none-match": etag } })).status, 304);
  } finally { await S.parar(); rmSync(dir, { recursive: true, force: true }); }
});

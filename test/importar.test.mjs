// node:test: ida e volta do workspace (PLAN-nuvem, fase 5). Exporta de uma conta, importa em outra e confere no disco;
// zip-slip, formato fora da lista e zip bomb são recusados sem escrever nada; quem não é dono leva 403.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, cpSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { zipSync, unzipSync } from "fflate";
import { hashToken } from "../scripts/acessos.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const ORIGEM = "https://atlas.exemplo.test";
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const chaveSessao = (sid) => createHash("sha256").update(sid).digest("base64url");
let S, dir;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-importar-"));
  const longe = Date.now() + 86400000;
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify(Object.fromEntries(["a", "b", "c"].map((x) => [chaveSessao(`sid-${x}`), { perfil: { sub: `conta-${x}`, nome: x }, ate: longe }]))));
  S = await subirServidor({ ATLAS_MODO: "nuvem", NUVEM_DIR: dir, ATLAS_URL_PUBLICA: ORIGEM, ATLAS_SEGREDO: SEGREDO, ATLAS_COTA_MB: "1" });
});
after(async () => { await S?.parar(); rmSync(dir, { recursive: true, force: true }); });

const pede = (p, sid, o = {}) => fetch(S.base + p, { ...o, headers: { ...(o.method && o.method !== "GET" && { origin: ORIGEM }), ...(sid && { cookie: `__Host-atlas_visant=${sid}` }), ...o.headers } });
const importa = (zip, sid, headers = {}) => pede("/api/workspace/importar", sid, { method: "POST", body: zip, headers: { "content-type": "application/zip", ...headers } });
/** Todos os arquivos de uma pasta: { rel: conteúdo }. */
function arvore(raiz) {
  const out = {};
  const anda = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) anda(f); else out[relative(raiz, f).split(sep).join("/")] = readFileSync(f).toString("base64"); } };
  if (existsSync(raiz)) anda(raiz); return out;
}
const pastasDe = () => readdirSync(dir).sort();

test("round trip: what A exports, B imports identically; B keeps its own invites and gets one backup", async () => {
  await pede("/api/eu", "sid-a"); await pede("/api/eu", "sid-b"); // semeia os dois
  assert.equal((await pede("/api/mapa/orla/decisao", "sid-a", { method: "POST", body: JSON.stringify({ titulo: "só-de-a", oque: "x" }) })).status, 200);
  mkdirSync(join(dir, id("conta-a"), "midia", "orla"), { recursive: true });
  writeFileSync(join(dir, id("conta-a"), "midia", "orla", "capa.png"), Buffer.from([137, 80, 78, 71, 1, 2, 3]));
  mkdirSync(join(dir, id("conta-a"), "docs"), { recursive: true });
  writeFileSync(join(dir, id("conta-a"), "docs", "notas.md"), "# notas\n");
  // o de B tem convite próprio: tem que sobreviver à importação
  const acB = join(dir, id("conta-b"), "dados", "_acessos.json"), a = JSON.parse(readFileSync(acB, "utf8"));
  a.tokens = { rui: { hash: hashToken("tok-de-b"), criado: "2026-12-01", sub: "conta-x" } }; a.pessoas.rui = { cargo: "freelancer" };
  writeFileSync(acB, JSON.stringify(a)); const acessosB = readFileSync(acB, "utf8");
  const antesB = arvore(join(dir, id("conta-b")));

  const zip = Buffer.from(await (await pede("/api/workspace/zip", "sid-a")).arrayBuffer());
  const noZip = unzipSync(new Uint8Array(zip));
  assert.ok(!noZip["dados/_acessos.json"] && !Object.keys(noZip).some((k) => /sessoes/.test(k)), "no invites or sessions in the zip");
  const r = await importa(zip, "sid-b");
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await r.json()).marcas, 2);

  const depoisB = arvore(join(dir, id("conta-b")));
  const esperado = { ...Object.fromEntries(Object.entries(noZip).map(([k, v]) => [k, Buffer.from(v).toString("base64")])), "dados/_acessos.json": Buffer.from(acessosB).toString("base64") };
  assert.deepEqual(depoisB, esperado, "B's workspace on disk = the zip + B's own _acessos.json");
  const deA = arvore(join(dir, id("conta-a")));
  for (const [k, v] of Object.entries(noZip)) assert.equal(deA[k], Buffer.from(v).toString("base64"), k);
  assert.deepEqual(arvore(join(dir, `${id("conta-b")}.anterior`)), antesB, "the previous workspace is the backup");
  assert.ok(!pastasDe().some((p) => p.includes(".importando-")), "no temp dir left");
  assert.ok((await (await pede("/api/mapa/orla", "sid-b")).text()).includes("só-de-a"), "B now serves the imported map (cache dropped)");

  // de volta: o zip de B traz os mesmos arquivos, byte a byte
  const zipB = unzipSync(new Uint8Array(await (await pede("/api/workspace/zip", "sid-b")).arrayBuffer()));
  assert.deepEqual(Object.keys(zipB).sort(), Object.keys(noZip).sort());
  for (const k of Object.keys(noZip)) assert.deepEqual(Buffer.from(zipB[k]), Buffer.from(noZip[k]), k);

  // segunda importação: continua um backup só
  assert.equal((await importa(zip, "sid-b")).status, 200);
  assert.equal(pastasDe().filter((p) => p.startsWith(id("conta-b"))).length, 2);
});

const config = readFileSync(join(RAIZ, "exemplo", "atlas.config.json"));
test("zip-slip and off-format entries are refused and nothing is written", async () => {
  await pede("/api/eu", "sid-c");
  const raizC = join(dir, id("conta-c")), antes = arvore(raizC), pastas = pastasDe();
  const ruins = ["../escapou.json", "dados/../../escapou.json", "/abs.json", "C:/escapou.json", "dados\\..\\..\\escapou.json", "dados/a\0.json", "midia/./x.png", "dados/sub/x.json", "midia/pagina.html", "segredo.txt"];
  for (const nome of ruins) {
    const r = await importa(zipSync({ "atlas.config.json": config, [nome]: new TextEncoder().encode("{}") }), "sid-c");
    assert.equal(r.status, 400, nome);
    assert.equal((await r.json()).codigo, "zipInvalido", nome);
  }
  for (const corpo of [new TextEncoder().encode("isto não é zip"), zipSync({ "dados/x.json": new TextEncoder().encode("{}") }), zipSync({ "atlas.config.json": config, "dados/x.json": new TextEncoder().encode("{quebrado") })])
    assert.equal((await importa(corpo, "sid-c")).status, 400);
  assert.deepEqual(arvore(raizC), antes, "C's workspace unchanged");
  assert.deepEqual(pastasDe(), pastas, "no backup, no temp dir");
  assert.ok(!existsSync(join(dir, "escapou.json")) && !existsSync(join(dir, "..", "escapou.json")));
  // segredo, convite e sessão no zip: pulados, ficam os do destino
  const acC = readFileSync(join(raizC, "dados", "_acessos.json"), "utf8"), txt = (o) => new TextEncoder().encode(JSON.stringify(o));
  const r = await importa(zipSync({ "atlas.config.json": config, ".env": txt("X=1"), "dados/_acessos.json": txt({ intruso: true }), "sessoes-visant.json": txt({}), "dados/x.json.tmp": txt({}) }), "sid-c");
  assert.equal(r.status, 200);
  assert.deepEqual(readdirSync(raizC).sort(), ["atlas.config.json", "dados"]);
  assert.deepEqual(readdirSync(join(raizC, "dados")), ["_acessos.json"]);
  assert.equal(readFileSync(join(raizC, "dados", "_acessos.json"), "utf8"), acC);
});

test("zip bomb: the declared uncompressed size over the quota is refused before inflating", async () => {
  const raizC = join(dir, id("conta-c")), antes = arvore(raizC), pastas = pastasDe();
  const bomba = zipSync({ "atlas.config.json": config, "dados/x.json": new Uint8Array(3e6).fill(32) }, { level: 9 }); // 3 MB → ~3 KB
  assert.ok(bomba.length < 10000);
  const r = await importa(bomba, "sid-c");
  assert.equal(r.status, 413); assert.match((await r.json()).erro, /limite/);
  assert.deepEqual(arvore(raizC), antes); assert.deepEqual(pastasDe(), pastas);
});

test("only the owner imports: an invited admin gets 403 and the workspace stays", async () => {
  const raizA = join(dir, id("conta-a")), ac = join(raizA, "dados", "_acessos.json"), a = JSON.parse(readFileSync(ac, "utf8"));
  a.pessoas.ze = { cargo: "admin" }; a.tokens = { ...a.tokens, ze: { hash: hashToken("tok-ze"), criado: "2026-12-01", sub: "conta-c" } };
  writeFileSync(ac, JSON.stringify(a));
  const antes = arvore(raizA), ck = { cookie: `__Host-atlas_visant=sid-c; atlas_w=${id("conta-a")}; atlas_t=tok-ze` };
  assert.equal((await (await pede("/api/eu", null, { headers: ck })).json()).workspace, id("conta-a"), "the invite opens A's workspace");
  const zip = zipSync({ "atlas.config.json": config });
  assert.equal((await importa(zip, null, ck)).status, 403);
  assert.equal((await importa(zip, null)).status, 401, "no session");
  assert.equal((await fetch(`${S.base}/api/workspace/importar`, { method: "POST", body: zip, headers: { cookie: "__Host-atlas_visant=sid-a" } })).status, 403, "no Origin: CSRF");
  assert.deepEqual(arvore(raizA), antes);
});

test("local mode: the owner imports from the machine; sessions stay; backup sits next to the workspace", async () => {
  const pai = mkdtempSync(join(tmpdir(), "atlas-importar-local-")), ws = join(pai, "workspace");
  cpSync(join(RAIZ, "exemplo"), ws, { recursive: true });
  writeFileSync(join(ws, "sessoes-visant.json"), "{}");
  const L = await subirServidor({ ATLAS_DIR: ws });
  try {
    const zip = zipSync({ "atlas.config.json": config, "dados/so.json": new TextEncoder().encode(JSON.stringify({ marca: "Só", nos: [{ id: "raiz", tipo: "marca", raiz: true, titulo: "Só" }], arestas: [] })), "dados/_board.json": readFileSync(join(RAIZ, "exemplo", "dados", "_board.json")), "dados/_licoes.json": readFileSync(join(RAIZ, "exemplo", "dados", "_licoes.json")) });
    const r = await fetch(`${L.base}/api/workspace/importar`, { method: "POST", body: zip });
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(existsSync(join(ws, "dados", "so.json")) && !existsSync(join(ws, "dados", "orla.json")));
    assert.ok(existsSync(join(ws, "sessoes-visant.json")) && existsSync(join(ws, "dados", "_acessos.json")), "sessions and invites stay");
    assert.ok(existsSync(join(pai, "workspace.anterior", "dados", "orla.json")));
    assert.deepEqual((await (await fetch(`${L.base}/api/mapas`)).json()).sort(), ["agencia", "so"]);
  } finally { await L.parar(); rmSync(pai, { recursive: true, force: true }); }
});

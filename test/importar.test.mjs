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
import { zipCru } from "./_zip.mjs";
import { request } from "node:http";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const ORIGEM = "https://atlas.exemplo.test";
const id = (sub) => createHash("sha256").update(sub).digest("hex").slice(0, 32);
const chaveSessao = (sid) => createHash("sha256").update(sid).digest("base64url");
let S, dir;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-importar-"));
  const longe = Date.now() + 86400000;
  writeFileSync(join(dir, "_sessoes.json"), JSON.stringify(Object.fromEntries(["a", "b", "c"].map((x) => [chaveSessao(`sid-${x}`), { perfil: { sub: `conta-${x}`, nome: x }, ate: longe }]))));
  S = await subirServidor({ ATLAS_MODO: "nuvem", NUVEM_DIR: dir, ATLAS_URL_PUBLICA: ORIGEM, ATLAS_SEGREDO: SEGREDO, ATLAS_COTA_MB: "1", ATLAS_PRAZO_UPLOAD_MS: "2000" });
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

// ---------- revisão: XSS por campo importado, zip que mente, nomes do Windows, cota com o backup, uma importação por vez ----------
const ex = (f) => readFileSync(join(RAIZ, "exemplo", "dados", f));
const base = () => ({ "atlas.config.json": config, "dados/_board.json": ex("_board.json"), "dados/_licoes.json": ex("_licoes.json") });
const comNo = (campos) => { const o = JSON.parse(ex("orla.json")); o.nos.push({ id: "d-x", tipo: "decisao", titulo: "x", ...campos }); return new TextEncoder().encode(JSON.stringify(o)); };

test("fields that become src/href/style are checked on import: the whole zip is refused, naming file and field", async () => {
  const raizC = join(dir, id("conta-c")), antes = arvore(raizC);
  const casos = [
    [{ "dados/orla.json": comNo({ img: 'x" onerror="alert(1)' }) }, /dados\/orla\.json: nos\[\d+\]\.img/],
    [{ "dados/orla.json": comNo({ url: "javascript:alert(1)" }) }, /nos\[\d+\]\.url/],
    [{ "dados/orla.json": comNo({ logo: "http://inseguro.example/x.png" }) }, /\.logo/],
    [{ "dados/orla.json": comNo({ cores: ["#fff", "red;background:url(https://x)"] }) }, /cores\[1\]/],
    [{ "dados/_board.json": new TextEncoder().encode(JSON.stringify({ clientes: [{ id: "c", nome: "C", logo: "data:text/html,<script>" }], pessoas: [], tarefas: [], jobs: [] })) }, /_board\.json: clientes\[0\]\.logo/],
    [{ "atlas.config.json": new TextEncoder().encode(JSON.stringify({ org: { nome: "x" }, mapaInicial: "orla&no=d-x" })) }, /mapaInicial/],
    [{ "dados/_board.json": new TextEncoder().encode(JSON.stringify({ clientes: [{ id: "c", nome: "C", ficha: { deals: [{ nome: "d", valor: "<img src=x onerror=alert(1)>" }] } }], pessoas: [], tarefas: [], jobs: [] })) }, /clientes\[0\]\.ficha\.deals\[0\]\.valor tem que ser um número/],
    [{ "dados/_board.json": new TextEncoder().encode(JSON.stringify({ clientes: [{ id: "c", nome: "C", ficha: { propostas: [{ valor: 10, aberturas: "1<b>" }], jobs: [{ horas: "8" }] } }], pessoas: [], tarefas: [], jobs: [] })) }, /propostas\[0\]\.aberturas/],
  ];
  for (const [troca, re] of casos) {
    const r = await importa(zipSync({ ...base(), ...troca }), "sid-c");
    assert.equal(r.status, 400); assert.match((await r.json()).erro, re);
  }
  assert.ok((await importa(zipSync({ ...base(), "dados/orla.json": comNo({ img: "/midia/orla/a.png", url: "https://linear.app/x", cores: ["#0c0c0c", "oklch(70% 0.1 200)"] }) }), "sid-c")).ok, "valid values pass");
  assert.notDeepEqual(arvore(raizC), antes);
});

test("the page ships no inline script and a CSP without unsafe-inline; a bad mapaInicial on disk never reaches the redirect", async () => {
  for (const p of ["/ui/index.html", "/"]) {
    const r = await pede(p, p === "/" ? null : "sid-a"), html = await r.text(), csp = r.headers.get("content-security-policy") || "";
    const script = csp.split(";").find((d) => d.trim().startsWith("script-src"));
    assert.ok(script && !/unsafe-inline|unsafe-eval/.test(script), `${p}: ${csp}`);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${p} has an inline script`);
    assert.ok(!/\son[a-z]+=/i.test(html), `${p} has an inline handler`);
    assert.ok(!/https?:/.test(script), `${p}: script-src only from the Atlas itself (no CDN): ${script}`);
    for (const d of ["frame-src 'none'", "object-src 'none'", "base-uri 'none'"]) assert.ok(csp.includes(d), `${p}: ${d}`);
    for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) assert.ok(m[1].startsWith("/ui/"), m[1]);
  }
  for (const f of ["force-graph.min.js", "d3-force.min.js", "sortable.esm.js"]) assert.equal((await pede(`/ui/vendor/${f}`)).status, 200, f);
  for (const f of ["app.mjs", "boot.js"]) assert.equal((await pede(`/ui/${f}`)).status, 200, f);
  const cfg = join(dir, id("conta-a"), "atlas.config.json"), c = JSON.parse(readFileSync(cfg, "utf8"));
  writeFileSync(cfg, JSON.stringify({ ...c, mapaInicial: 'orla"><script>' }));
  const r = await pede("/", "sid-a", { redirect: "manual" });
  assert.equal(r.headers.get("location"), "/?mapa=agencia");
  writeFileSync(cfg, JSON.stringify(c));
});

test("a zip that lies: small declared sizes, 60 MB real against a 1 MB quota, is cut at the declared size; shared or stored-mismatch entries are refused", async () => {
  const raizC = join(dir, id("conta-c")), antes = arvore(raizC), pastas = pastasDe();
  const zeros = Buffer.alloc(60e6);
  const mentira = zipCru([{ nome: "atlas.config.json", dados: config }, { nome: "dados/x.json", metodo: 8, comprimido: (await import("node:zlib")).deflateRawSync(zeros, { level: 9 }), declarado: 1000, crc: 0 }]);
  assert.ok(mentira.length < 200000);
  let r = await importa(mentira, "sid-c");
  assert.equal(r.status, 413); assert.match((await r.json()).erro, /maior do que o zip declara/);
  r = await importa(zipCru([{ nome: "atlas.config.json", dados: config }, { nome: "dados/a.json", dados: Buffer.from("{}") }, { nome: "dados/b.json", offsetDe: 1 }]), "sid-c");
  assert.equal(r.status, 400, "two entries over the same data");
  r = await importa(zipCru([{ nome: "atlas.config.json", dados: config }, { nome: "dados/a.json", dados: Buffer.from("{}"), declarado: 9000 }]), "sid-c");
  assert.equal(r.status, 400, "stored entry with size != compressed size");
  assert.deepEqual(arvore(raizC), antes); assert.deepEqual(pastasDe(), pastas);
});

test("Windows names: case variants of _acessos.json are skipped, unknown _ files, reserved names, trailing dot/space and dir/file clashes are refused", async () => {
  const raizC = join(dir, id("conta-c")), ac = readFileSync(join(raizC, "dados", "_acessos.json"), "utf8");
  const planta = Buffer.from(JSON.stringify({ cargos: { admin: { nome: "Admin", permite: [] } }, pessoas: { intruso: { cargo: "admin" } }, tokens: {} }));
  assert.ok((await importa(zipCru([{ nome: "atlas.config.json", dados: config }, { nome: "dados/_ACESSOS.json", dados: planta }, { nome: "dados/_Acessos.json", dados: planta }]), "sid-c")).ok);
  assert.deepEqual(readdirSync(join(raizC, "dados")), ["_acessos.json"]);
  assert.equal(readFileSync(join(raizC, "dados", "_acessos.json"), "utf8"), ac, "the destination's invites, not the planted ones");
  const antes = arvore(raizC);
  for (const nome of ["dados/_outro.json", "dados/_Board.json", "dados/Orla.json", "midia/CON.png", "midia/aux/x.png", "midia/lpt1.txt.png", "midia/x. /a.png", "midia/x /a.png", "midia/a.png."]) {
    const r = await importa(zipCru([{ nome: "atlas.config.json", dados: config }, { nome, dados: Buffer.from("{}") }]), "sid-c");
    assert.equal(r.status, 400, nome);
  }
  for (const par of [["midia/a.png", "midia/a.png/b.png"], ["midia/A.png", "midia/a.png"]]) {
    const r = await importa(zipCru([{ nome: "atlas.config.json", dados: config }, ...par.map((nome) => ({ nome, dados: Buffer.from("x") }))]), "sid-c");
    assert.equal(r.status, 400, par.join(" + "));
  }
  assert.deepEqual(arvore(raizC), antes);
});

test("the backup of the last import counts in the quota", async () => {
  const bak = join(dir, `${id("conta-b")}.anterior`);
  assert.ok(existsSync(bak));
  writeFileSync(join(bak, "peso.bin"), Buffer.alloc(1.1e6));
  try {
    const r = await pede("/api/mapa/orla/decisao", "sid-b", { method: "POST", body: JSON.stringify({ titulo: "x", oque: "y" }) });
    assert.equal(r.status, 507); assert.match((await r.json()).erro, /backup/);
  } finally { rmSync(join(bak, "peso.bin")); }
});

test("a stalled upload holds nothing: other imports go through, and the stalled one is cut at the deadline", async () => {
  const zip = Buffer.from(zipSync(base()));
  const u = new URL(S.base), t0 = Date.now();
  let derrubado;
  const parado = new Promise((ok) => {
    const req = request({ host: u.hostname, port: u.port, path: "/api/workspace/importar", method: "POST", headers: { origin: ORIGEM, cookie: "__Host-atlas_visant=sid-c", "content-type": "application/zip", "content-length": zip.length } }, (res) => { res.resume(); res.on("end", () => ok(res.statusCode)); });
    req.on("error", () => { derrubado = Date.now() - t0; ok("derrubado"); });
    req.write(zip.subarray(0, 10)); // começa e nunca termina
  });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await importa(zip, "sid-b")).status, 200, "another account imports while C's upload is stalled");
  assert.equal((await importa(zip, "sid-c")).status, 200, "C itself can import again: the stalled body holds no lock");
  const fim = await parado;
  assert.ok(fim === "derrubado" || fim === 408, String(fim));
  assert.ok(Date.now() - t0 < 10_000, "cut at the deadline (2 s in this test), not left hanging");
});

// node:test: the Atlas MCP (scripts/atlas-mcp.mjs) talks to a real Atlas on the example workspace (a temp copy),
// over stdio, the way Claude Code or another agent would. Reads summarize the brand; writes land on disk marked "agente".
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { subirServidor, RAIZ } from "./_servidor.mjs";
let dir, S, mcp;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-mcp-"));
  cpSync(join(RAIZ, "exemplo"), dir, { recursive: true });
  S = await subirServidor({ ATLAS_DIR: dir, ATLAS_LINK_LOCAL: "1" }); // o teste do atlas_trazer lê um site falso em 127.0.0.1
  mcp = new Client({ name: "teste", version: "0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "scripts", "atlas-mcp.mjs")], env: { ...process.env, ATLAS_URL: S.base } }));
});
after(async () => { await mcp?.close(); await S?.parar(); rmSync(dir, { recursive: true, force: true }); });

const chama = async (name, args = {}) => { const r = await mcp.callTool({ name, arguments: args }); return { erro: !!r.isError, txt: r.content[0].text }; };

test("lists the eleven tools", async () => {
  const nomes = (await mcp.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(nomes, ["atlas_buscar", "atlas_direcao", "atlas_em_aberto", "atlas_marca", "atlas_marcas", "atlas_mover_tarefa", "atlas_referencias_brief", "atlas_registrar_decisao", "atlas_responder", "atlas_sugerir", "atlas_trazer"]);
});
test("atlas_marca summarizes vetoes, taste and open questions", async () => {
  const r = JSON.parse((await chama("atlas_marca", { marca: "orla" })).txt);
  for (const k of ["vetos", "gosto", "fontesDaVerdade", "emAberto", "referencias", "tarefas"]) assert.ok(Array.isArray(r[k]), k);
  assert.ok(r.marca);
});
test("unknown brand is an error, not a crash", async () => {
  const r = await chama("atlas_marca", { marca: "nao-existe" }); assert.ok(r.erro); assert.match(r.txt, /não existe/);
});
test("register an open question, answer it, and it lands on disk marked agente", async () => {
  const reg = JSON.parse((await chama("atlas_registrar_decisao", { marca: "orla", titulo: "MCP: serifa?", oque: "Serifa ou grotesca?", status: "aberta" })).txt).registrada;
  const resp = await chama("atlas_responder", { marca: "orla", id: reg.id, resposta: "Grotesca" }); assert.ok(!resp.erro, resp.txt);
  const n = JSON.parse(readFileSync(join(dir, "dados", "orla.json"), "utf8")).nos.find((x) => x.id === reg.id);
  assert.equal(n.status, "vigente"); assert.equal(n.resposta, "Grotesca"); assert.equal(n.registradoPor, "agente");
});
test("the references brief only reads", async () => {
  const antes = readFileSync(join(dir, "dados", "orla.json"), "utf8");
  const b = JSON.parse((await chama("atlas_referencias_brief", { marca: "orla", foco: "tipografia" })).txt);
  assert.equal(b.buscar[0], "tipografia"); assert.ok(Array.isArray(b.evitar));
  assert.equal(readFileSync(join(dir, "dados", "orla.json"), "utf8"), antes);
});

const disco = () => JSON.parse(readFileSync(join(dir, "dados", "orla.json"), "utf8"));
test("atlas_direcao: the art-direction tree by axis, with gaps", async () => {
  const r = JSON.parse((await chama("atlas_direcao", { marca: "orla" })).txt);
  assert.ok(r.eixos.cor.proibido.some((x) => x.startsWith("d-areia")), "sand rule sits on color");
  assert.ok(r.eixos.grafismo.referencias.some((x) => x.startsWith("ref-cartas")), "the chart reference follows the decision it inspires");
  assert.ok(r.semDirecao.includes("materia"));
});
test("atlas_sugerir: a suggestion without a real base is refused", async () => {
  const r = await chama("atlas_sugerir", { marca: "orla", sugestoes: [{ titulo: "Solto", oque: "x", porque: "x", eixo: "cor", base: ["nao-existe"] }] });
  assert.ok(r.erro); assert.match(r.txt, /base/);
});
test("suggest, accept (becomes a decision tied to its base), discard (remembered)", async () => {
  const sug = [
    { titulo: "Route line", oque: "A thin dashed route line across the bag.", porque: "Charts plus origin map.", eixo: "grafismo", base: ["d-mapa", "ref-cartas"] },
    { titulo: "Teal accent", oque: "Teal for small details.", porque: "x", eixo: "cor", base: ["d-areia"] },
  ];
  const r = await chama("atlas_sugerir", { marca: "orla", sugestoes: sug }); assert.ok(!r.erro, r.txt);
  const pend = disco().pendentes.filter((p) => p.origem === "sugestão"); assert.equal(pend.length, 2);
  assert.equal(pend[0].via, "agente");
  const ok = await fetch(`${S.base}/api/mapa/orla/pendente/${pend[0].pid}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((x) => x.json());
  assert.equal(ok.no.eixo, "grafismo");
  const d = disco();
  assert.deepEqual(d.arestas.filter((a) => a.de === ok.no.id && a.tipo === "vem de").map((a) => a.para).sort(), ["d-mapa", "ref-cartas"]);
  await fetch(`${S.base}/api/mapa/orla/pendente/${pend[1].pid}`, { method: "DELETE" });
  const depois = disco();
  assert.equal(depois.pendentes.filter((p) => p.origem === "sugestão").length, 0);
  assert.equal(depois.recusadas.at(-1).titulo, "Teal accent");
  const arv = JSON.parse((await chama("atlas_direcao", { marca: "orla" })).txt);
  assert.ok(arv.eixos.grafismo.vale.some((x) => x.includes("Route line")));
});
test("in-app suggest without AI configured says so instead of failing", async () => {
  const r = await fetch(`${S.base}/api/mapa/orla/sugerir`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (r.status === 400) assert.equal((await r.json()).codigo, "semIA");
});

test("atlas_trazer: brings a page as a reference, returns relations, links only what it is told", async () => {
  const { createServer } = await import("node:http");
  const site = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end('<meta property="og:title" content="Praia de pedra clara"><meta property="og:description" content="Areia, pedra e mar">'); });
  await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
  try {
    const url = `http://127.0.0.1:${site.address().port}/p`;
    const a = JSON.parse((await chama("atlas_trazer", { marca: "orla", url })).txt);
    assert.equal(a.no.titulo, "Praia de pedra clara"); assert.deepEqual(a.ligadas, []); assert.ok(Array.isArray(a.relacoes));
    const alvo = a.relacoes[0]?.id || JSON.parse(readFileSync(join(dir, "dados", "orla.json"), "utf8")).nos.find((n) => n.tipo === "projeto" || n.tipo === "elemento")?.id;
    const b = JSON.parse((await chama("atlas_trazer", { marca: "orla", url, ligar: [alvo] })).txt);
    assert.equal(b.jaEstava, true, "a segunda chamada não duplica"); assert.deepEqual(b.ligadas, [alvo]);
    assert.ok((await chama("atlas_trazer", { marca: "orla", url: "file:///etc/passwd" })).erro);
  } finally { await new Promise((ok) => site.close(ok)); }
});

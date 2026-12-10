// node:test: the Atlas MCP (scripts/atlas-mcp.mjs) talks to a real Atlas on the example workspace (a temp copy),
// over stdio, the way Claude Code or another agent would. Reads summarize the brand; writes land on disk marked "agente".
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const RAIZ = join(import.meta.dirname, "..");
const PORTA = 5350 + Math.floor(Math.random() * 50);
let dir, srv, mcp;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "atlas-mcp-"));
  cpSync(join(RAIZ, "exemplo"), dir, { recursive: true });
  srv = spawn(process.execPath, [join(RAIZ, "server.mjs")], { env: { ...process.env, ATLAS_DIR: dir, PORT: String(PORTA) }, stdio: "pipe" });
  for (let i = 0; i < 150; i++) { try { await fetch(`http://127.0.0.1:${PORTA}/ui/index.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  mcp = new Client({ name: "teste", version: "0" });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [join(RAIZ, "scripts", "atlas-mcp.mjs")], env: { ...process.env, ATLAS_URL: `http://127.0.0.1:${PORTA}` } }));
});
after(async () => { await mcp?.close(); srv?.kill(); rmSync(dir, { recursive: true, force: true }); });

const chama = async (name, args = {}) => { const r = await mcp.callTool({ name, arguments: args }); return { erro: !!r.isError, txt: r.content[0].text }; };

test("lists the eight tools", async () => {
  const nomes = (await mcp.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(nomes, ["atlas_buscar", "atlas_em_aberto", "atlas_marca", "atlas_marcas", "atlas_mover_tarefa", "atlas_referencias_brief", "atlas_registrar_decisao", "atlas_responder"]);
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

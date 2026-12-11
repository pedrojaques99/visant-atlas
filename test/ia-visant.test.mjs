// node:test: provedor "visant" da IA (modo nuvem), com fetch falso. Contrato: POST /api/ai/json { prompt, schema, temperature }.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ATLAS_MODO = "nuvem";
process.env.VISANT_API = "https://api.exemplo.test";
const { noWorkspace } = await import("../scripts/lugar.mjs");
const { gerarJson, iaPronta } = await import("../scripts/ia.mjs");

const dir = mkdtempSync(join(tmpdir(), "atlas-ia-"));
// o config da conta pede outro provedor com uma chave do servidor: na nuvem isso é ignorado
writeFileSync(join(dir, "atlas.config.json"), JSON.stringify({ ia: { provedor: "openai", tokenEnv: "PATH", baseUrl: "https://outro.exemplo.test" } }));
const rodar = (fn, tokenVisant = async () => "AT-CONTA") => noWorkspace(dir, fn, { tokenVisant });
let chamadas = [];
const responder = (status, corpo) => (globalThis.fetch = async (u, o) => (chamadas.push({ u: String(u), o }), { ok: status < 300, status, json: async () => corpo }));
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("na nuvem a IA é sempre a da Visant, com o token da conta", async () => {
  chamadas = []; responder(200, { json: { decisoes: [{ titulo: "verde" }] }, usage: { inputTokens: 10, outputTokens: 5, credits: 1, model: "x" } });
  const schema = { type: "object", properties: { decisoes: { type: "array" } } };
  const r = await rodar(() => (assert.equal(iaPronta(), true), gerarJson("leia isto", schema)));
  assert.deepEqual(r, { decisoes: [{ titulo: "verde" }] });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].u, "https://api.exemplo.test/api/ai/json");
  assert.equal(chamadas[0].o.headers.authorization, "Bearer AT-CONTA");
  assert.deepEqual(JSON.parse(chamadas[0].o.body), { prompt: "leia isto", schema, temperature: 0.2 });
});

test("402 vira erro semCreditos com o link de planos", async () => {
  responder(402, { error: "insufficient_credits", required: 3, available: 0, plansUrl: "https://planos.exemplo.test" });
  await assert.rejects(rodar(() => gerarJson("x", {})), (e) => e.status === 402 && e.codigo === "semCreditos" && e.planos === "https://planos.exemplo.test");
});

test("token recusado vira semSessao; fora de uma conta não há IA", async () => {
  responder(401, {});
  await assert.rejects(rodar(() => gerarJson("x", {})), (e) => e.codigo === "semSessao");
  await assert.rejects(noWorkspace(dir, () => gerarJson("x", {})), (e) => e.codigo === "semSessao");
  assert.equal(noWorkspace(dir, () => iaPronta()), false);
});

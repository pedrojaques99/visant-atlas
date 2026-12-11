// node:test: the art-direction tree is pure, so it is tested on the example brands directly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { arvore, eixoDoTexto } from "../ui/direcao.mjs";

const ler = (s) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "exemplo", "dados", `${s}.json`), "utf8"));
const ramo = (a, id) => a.ramos.find((r) => r.id === id);

test("axis by text: title wins, accents ignored, whole words only", () => {
  assert.equal(eixoDoTexto("Paleta sem néon"), "cor");
  assert.equal(eixoDoTexto("Wordmark only"), "logo");
  assert.equal(eixoDoTexto("No stock photos"), "imagem");
  assert.equal(eixoDoTexto("Tomorrow"), null);
});
test("orla: every taste decision lands on one axis, sources of truth stay out", () => {
  const a = arvore(ler("orla"));
  assert.ok(ramo(a, "cor").regras.some((n) => n.id === "d-areia"));
  assert.equal(ramo(a, "cor").trocadas[0].virou.id, "d-areia", "the replaced blue points to sand");
  assert.ok(ramo(a, "logo").vigentes.some((n) => n.id === "d-wordmark"), "a Logo element wins over 'grotesk' in its text");
  assert.ok(ramo(a, "conceito").regras.some((n) => n.id === "d-sem-clichê"));
  assert.ok(ramo(a, "grafismo").referencias.some((n) => n.id === "ref-cartas"));
  assert.ok(ramo(a, "grafismo").pecas.some((n) => n.id === "p-saco"), "pieces shaped by the axis");
  const todas = a.ramos.flatMap((r) => [...r.vigentes, ...r.regras, ...r.abertas]).map((n) => n.id);
  assert.ok(!todas.includes("d-ficha"));
  assert.ok(a.lacunas.includes("tipografia"));
});
test("suggestions are grouped by their axis", () => {
  const m = ler("orla"); m.pendentes = [{ pid: "s1", origem: "sugestão", eixo: "tipografia", titulo: "x", base: ["d-mapa"] }, { pid: "p1", titulo: "captured" }];
  const a = arvore(m);
  assert.equal(ramo(a, "tipografia").sugestoes.length, 1);
  assert.ok(!a.lacunas.includes("tipografia"));
  assert.equal(a.ramos.flatMap((r) => r.sugestoes).length, 1, "a captured pending decision is not a suggestion");
});

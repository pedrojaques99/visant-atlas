// node:test: a parte de dados do modo Design (ui/design.mjs): paleta agregada, famílias de cor, conceitos e filtros.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { paletaAgregada, conceitosDe, passa, agrupar, familia, vizinhos, distancia } = await import("../ui/design.mjs");

const A = { id: "a", imgCores: ["#fc643d", "#f6eace"], imgTags: { estilo: ["minimalista", "editorial"], clima: ["quente"] } };
const B = { id: "b", imgCores: ["#fd663f", "#542b28"], imgTags: { estilo: ["minimalista"], clima: ["sóbrio"] } };
const C = { id: "c", imgCores: ["#1a4fd6"], imgTags: { estilo: ["brutalista"] } };

test("aggregated palette merges near colors and weights the dominant ones", () => {
  const p = paletaAgregada([A, B, C]);
  assert.ok(Math.abs(p.reduce((s, g) => s + g.peso, 0) - 1) < 1e-9);
  const laranja = p.filter((g) => distancia(g.cor, "#fc643d") < 60);
  assert.equal(laranja.length, 1, "the two oranges become one");
  assert.ok(laranja[0].peso === Math.max(...p.map((g) => g.peso)), "the color that leads two images weighs most");
  assert.deepEqual(paletaAgregada([{ imgCores: ["nope", "#zzz"] }]), []);
});

test("color families", () => {
  assert.equal(familia("#fc643d"), "laranja");
  assert.equal(familia("#542b28"), "terra");
  assert.equal(familia("#1a4fd6"), "azul");
  assert.equal(familia("#f6f6f6"), "claro");
  assert.equal(familia("#111111"), "escuro");
  assert.ok(distancia("#000000", "#000000") === 0 && distancia("#000", "x") === Infinity);
});

test("concepts are counted per axis, most frequent first", () => {
  const c = conceitosDe([A, B, C]);
  assert.deepEqual(c.estilo[0], ["minimalista", 2]);
  assert.equal(c.material, undefined, "empty axis is left out");
});

test("filters: every tag must match, color matches any near swatch, concept limits to members", () => {
  assert.ok(passa(A, { tags: new Set(["estilo:minimalista", "clima:quente"]) }));
  assert.ok(!passa(B, { tags: new Set(["estilo:minimalista", "clima:quente"]) }));
  assert.ok(passa(B, { cor: "#ff6038" }) && !passa(C, { cor: "#ff6038" }));
  assert.ok(!passa(A, { membros: new Set(["b"]) }));
});

test("grouping puts the empty key last and can follow a fixed order", () => {
  const g = agrupar([A, B, C, { id: "d" }], (n) => n.imgTags?.estilo?.[0] || "");
  assert.deepEqual(g.map((x) => x.chave), ["minimalista", "brutalista", ""]);
  const o = agrupar([C, A], (n) => familia(n.imgCores[0]), { ordem: ["laranja", "azul"] });
  assert.deepEqual(o.map((x) => x.chave), ["laranja", "azul"]);
  assert.deepEqual([...vizinhos([{ de: "x", para: "a" }, { de: "b", para: "x" }], "x")].sort(), ["a", "b"]);
});

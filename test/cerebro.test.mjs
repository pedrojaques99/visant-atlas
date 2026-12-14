import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { separar, juntar, ligacoesDe, lerCerebro, aplicarCerebro, gravarNota, apagarNota, nomeArquivo, idNota } from "../scripts/cerebro.mjs";

const pasta = () => mkdtempSync(join(tmpdir(), "cerebro-"));

test("cabeçalho YAML: lê, e cabeçalho quebrado vira corpo em vez de derrubar a nota", () => {
  assert.deepEqual(separar("---\ntags: [a, b]\n---\noi").cab, { tags: ["a", "b"] });
  assert.equal(separar("---\ntags: [a\n---\noi").corpo, "---\ntags: [a\n---\noi");
  assert.equal(juntar({}, "só corpo"), "só corpo");
});

test("[[ligações]] do Obsidian: alvo, apelido e seção", () => {
  assert.deepEqual(ligacoesDe("ver [[Livro A]], [[Livro B|o B]] e [[Livro A#cap 2]]"), ["Livro A", "Livro B"]);
});

test("um arquivo do Obsidian sem nada do Atlas entra no mapa, com tipo deduzido e ligações entre notas", () => {
  const d = pasta();
  writeFileSync(join(d, "O Design do Dia a Dia.md"), "---\nautor: Don Norman\nano: 1988\ntags: [ux]\n---\nClássico.");
  writeFileSync(join(d, "Affordance.md"), "> A forma sugere o uso.\n\nDe [[O Design do Dia a Dia]], p. 12");
  writeFileSync(join(d, "2026-12-14.md"), "- [x] ler cap 1\n- [ ] fichar\n");
  writeFileSync(join(d, ".oculto.md"), "não entra");
  writeFileSync(join(d, "imagem.png"), "x");
  const notas = lerCerebro(d);
  assert.deepEqual(notas.map((n) => [n.titulo, n.sub]), [["2026-12-14", "diario"], ["Affordance", "citacao"], ["O Design do Dia a Dia", "fonte"]]);
  const m = aplicarCerebro({ nos: [{ id: "raiz", tipo: "marca", raiz: true }], arestas: [] }, notas);
  const livro = m.nos.find((n) => n.id === "nota:O Design do Dia a Dia");
  assert.equal(livro.autor, "Don Norman"); assert.deepEqual(livro.tags, ["ux"]);
  assert.deepEqual(m.arestas, [{ de: "nota:Affordance", para: "nota:O Design do Dia a Dia", tipo: "cita" }, { de: "nota:2026-12-14", para: "raiz", tipo: "anota" }], "a solta se prende à raiz");
  assert.equal(m.nos.find((n) => n.id === "nota:2026-12-14").feitas, 1);
});

test("atlas_liga liga a nota a uma decisão do mapa; id que não existe é ignorado", () => {
  const d = pasta();
  writeFileSync(join(d, "Por que verde.md"), "---\natlas_liga: [d1, sumiu]\n---\nideia");
  const m = aplicarCerebro({ nos: [{ id: "d1", tipo: "decisao" }], arestas: [] }, lerCerebro(d));
  assert.deepEqual(m.arestas, [{ de: "nota:Por que verde", para: "d1", tipo: "anota" }]);
});

test("gravar não é intrusivo: preserva o cabeçalho de fora e só mexe nas chaves do Atlas", () => {
  const d = pasta();
  writeFileSync(join(d, "Nota.md"), "---\ncssclasses: [larga]\ndataview: x\n---\ncorpo meu");
  gravarNota(d, { arquivo: "Nota.md", sub: "ideia", liga: ["d1"], tags: ["#cor"] });
  const t = readFileSync(join(d, "Nota.md"), "utf8"), { cab, corpo } = separar(t);
  assert.deepEqual(cab, { cssclasses: ["larga"], dataview: "x", atlas_tipo: "ideia", atlas_liga: ["d1"], tags: ["cor"] });
  assert.equal(corpo, "corpo meu", "corpo intocado quando não veio corpo");
});

test("criar: nome do arquivo vem do título, sem barra nem caractere que o Windows recusa; não sobrescreve", () => {
  const d = pasta();
  assert.equal(nomeArquivo('a/b: "c"?'), "a b c");
  const a = gravarNota(d, { titulo: "Ideia", corpo: "1" }), b = gravarNota(d, { titulo: "Ideia", corpo: "2" });
  assert.equal(a.arquivo, "Ideia.md"); assert.equal(b.arquivo, "Ideia 2.md");
  assert.match(separar(readFileSync(join(d, "Ideia.md"), "utf8")).cab.data, /^\d{4}-\d{2}-\d{2}$/);
});

test("renomear e apagar mandam o arquivo pra .lixeira, nunca apagam de vez; caminho de fora é recusado", () => {
  const d = pasta();
  gravarNota(d, { titulo: "Velho", corpo: "x" });
  const r = gravarNota(d, { arquivo: "Velho.md", titulo: "Novo" });
  assert.equal(r.arquivo, "Novo.md"); assert.ok(!existsSync(join(d, "Velho.md")));
  apagarNota(d, "Novo.md");
  assert.equal(readdirSync(join(d, ".lixeira")).length, 2);
  assert.throws(() => gravarNota(d, { arquivo: "../fora.md", corpo: "x" }), /não existe/);
  assert.throws(() => apagarNota(d, "..\\x.md"), /não existe/);
  assert.equal(idNota("A.md"), "nota:A");
});

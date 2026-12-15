import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarHistorico } from "../ui/historico.mjs";
import { apagarNota, restaurarNota } from "../scripts/cerebro.mjs";

test("desfaz e refaz na ordem; mexer de novo apaga o refazer", async () => {
  const h = criarHistorico(), v = [];
  const ent = (x) => ({ rotulo: x, desfazer: () => v.push(`-${x}`), refazer: () => v.push(`+${x}`) });
  h.registrar(ent("a")); h.registrar(ent("b"));
  assert.equal((await h.desfazer()).rotulo, "b");
  assert.equal((await h.refazer()).rotulo, "b");
  await h.desfazer(); await h.desfazer();
  assert.equal(await h.desfazer(), null);
  assert.deepEqual(v, ["-b", "+b", "-b", "-a"]);
  h.registrar(ent("c"));
  assert.equal(await h.refazer(), null); // a nova ação apagou o que dava pra refazer
});

test("sem refazer não volta pra frente; botão do toast desfaz uma entrada do meio", async () => {
  const h = criarHistorico(), v = [];
  const a = h.registrar({ rotulo: "a", desfazer: () => v.push("a") });
  h.registrar({ rotulo: "b", desfazer: () => v.push("b") });
  await h.desfazerEste(a);
  assert.deepEqual(v, ["a"]);
  assert.deepEqual(h.tamanho(), { atras: 1, frente: 0 });
  assert.equal(h.registrar({ rotulo: "x" }), null); // sem desfazer não entra
});

test("limite: o mais velho cai", () => {
  const h = criarHistorico({ limite: 2 });
  for (const x of "abc") h.registrar({ rotulo: x, desfazer() {} });
  assert.equal(h.tamanho().atras, 2);
});

test("apagar nota devolve o nome na lixeira e restaurar traz de volta (sem sobrescrever)", () => {
  const p = mkdtempSync(join(tmpdir(), "hist-"));
  writeFileSync(join(p, "Ideia.md"), "oi");
  const lixo = apagarNota(p, "Ideia.md");
  assert.ok(!existsSync(join(p, "Ideia.md")));
  writeFileSync(join(p, "Ideia.md"), "outra"); // alguém criou outra com o mesmo nome no meio tempo
  assert.equal(restaurarNota(p, lixo).arquivo, "Ideia 2.md");
  assert.throws(() => restaurarNota(p, lixo), /restaurar/);
  assert.throws(() => restaurarNota(p, "1-../x.md"), /restaurar/);
  assert.deepEqual(readdirSync(p).filter((a) => a.endsWith(".md")).sort(), ["Ideia 2.md", "Ideia.md"]);
});

import { membrosComPessoa } from "../scripts/board-mcp.mjs";
test("membro do board ↔ pessoa do Atlas: nome igual ou apelido único; dois Pedros não casam pelo apelido", () => {
  const ms = [{ id: "a", name: "Pedro Jaques" }, { id: "b", name: "Pedro Xavier" }, { id: "c", name: "Flávia Cruz" }, { id: "d", name: "Samuell Vilar" }];
  const ps = [{ id: "pedro", nome: "Pedro Jaques", casa: ["Pedro Jaques", "Pedro"] }, { id: "flavia", nome: "Flávia", casa: ["Flávia", "Flavia"] }];
  assert.deepEqual(membrosComPessoa(ms, ps).map((m) => m.pessoa), ["pedro", null, "flavia", null]);
});

import { itensDaPaleta } from "../ui/acoes.mjs";
import { agrupar } from "../ui/ranque.mjs";
test("paleta acha pelo conceito: tag da imagem e voz da marca (que leva à marca), nome primeiro", () => {
  const nos = [
    { id: "comunicart:raiz", titulo: "Comunicart", raizMarca: true, marca: "comunicart" },
    { id: "m-voz", titulo: "Voz", tipo: "elemento", marca: "comunicart", texto: "Próxima e acolhedora, sem perder a seriedade." },
    { id: "ref1", titulo: "Sala de espera", tipo: "referencia", imgTags: { clima: ["acolhedor", "quente"] } },
    { id: "x", titulo: "Acolhedor demais", tipo: "nota" },
    { id: "y", titulo: "Outra", tipo: "nota" },
  ];
  const c = { nos, t: (k) => k, rotuloTipo: (n) => n.tipo || "", app: {}, permite: [], marcas: [], eu: {} };
  const linhas = agrupar(itensDaPaleta(c), "acolhedor").find((g) => g.grupo === "nos").linhas.map((l) => l.item.no.id);
  assert.equal(linhas[0], "x"); // casa pelo nome: primeiro
  for (const id of ["comunicart:raiz", "m-voz", "ref1"]) assert.ok(linhas.includes(id), id);
  assert.ok(!linhas.includes("y"));
});

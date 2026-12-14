import { test } from "node:test";
import assert from "node:assert/strict";
import { chaveDo, marcaDaChave, mudar, mencoes, comentar, descomentar, aplicarNotas, mencoesDe, chaveValida } from "../scripts/notas.mjs";

test("chave: a mesma na agência e no mapa da marca", () => {
  assert.equal(chaveDo({ id: "d1" }, "roane"), "roane:d1");
  assert.equal(chaveDo({ id: "roane:d1", origem: { slug: "roane", id: "d1" } }, "agencia"), "roane:d1");
  assert.equal(chaveDo({ id: "VSN-1", board: true }, "roane"), "VSN-1");
  assert.equal(chaveDo({ id: "p:ana" }, "roane"), "p:ana");
  assert.ok(chaveValida("roane:raiz") && !chaveValida("../x") && !chaveValida("a b"));
});
test("marca da chave: prefixo, ou o cliente da tarefa no board", () => {
  const board = { clientes: [{ id: "roane", mapa: "roane" }], tarefas: [{ id: "VSN-1", cliente: "roane" }] };
  assert.equal(marcaDaChave("roane:d1", board), "roane");
  assert.equal(marcaDaChave("VSN-1", board), "roane");
  assert.equal(marcaDaChave("p:ana", board), null);
});
test("mudar: nome, marcado, grifo, oculto e célula da ficha vão e voltam; nota vazia some", () => {
  let n = mudar({}, { nome: "  Novo  ", marcado: true, grifo: "verde", ocultarFicha: "deal:1" });
  assert.deepEqual(n, { nome: "Novo", marcado: true, grifo: "verde", fichaOculta: ["deal:1"] });
  assert.equal(mudar(n, { grifo: "roxo" }).grifo, undefined, "cor fora da lista não entra");
  assert.equal(mudar(n, { ocultarFicha: "<script>" }).fichaOculta.length, 1, "célula fora do formato não entra");
  assert.equal(mudar(n, { nome: "", marcado: false, grifo: null, mostrarFicha: "deal:1" }), null);
});
test("menção: @nome sem acento e apelido; e-mail não conta", () => {
  const ps = [{ id: "flavia", nome: "Flávia" }, { id: "pedro", nome: "Pedro Jaques", casa: ["Pedro"] }];
  assert.deepEqual(mencoes("oi @flavia, vê com @Pedro", ps).sort(), ["flavia", "pedro"]);
  assert.deepEqual(mencoes("mande pra x@flavia.com", ps), []);
});
test("comentar e apagar: só o autor (ou admin) apaga", () => {
  const { nota, comentario } = comentar({}, { texto: "  @Flávia olha  ", autor: { pessoa: "pedro", nome: "Pedro" }, pessoas: [{ id: "flavia", nome: "Flávia" }], id: "c1", agora: new Date("2026-12-14T10:00:00Z") });
  assert.equal(comentario.texto, "@Flávia olha"); assert.deepEqual(comentario.mencoes, ["flavia"]);
  assert.throws(() => comentar({}, { texto: "   ", autor: {} }), /vazio/);
  assert.throws(() => descomentar(nota, "c1", { pessoa: "flavia" }), /Só quem escreveu/);
  assert.equal(descomentar(nota, "c1", { pessoa: "pedro" }), null);
  assert.equal(descomentar(nota, "c1", { admin: true }), null);
  assert.deepEqual(mencoesDe({ "roane:raiz": nota }, "flavia").map((m) => m.chave), ["roane:raiz"]);
});
test("aplicar: renomeia com o original guardado, oculto sai (com as arestas) e vai pra lista de volta; raiz nunca some", () => {
  const mapa = { nos: [{ id: "raiz", raiz: true, titulo: "R" }, { id: "d1", titulo: "A" }, { id: "d2", titulo: "B" }], arestas: [{ de: "d1", para: "raiz" }, { de: "d2", para: "raiz" }] };
  const out = aplicarNotas(mapa, { "m:d1": { nome: "A2" }, "m:d2": { oculto: true }, "m:raiz": { oculto: true } }, "m");
  assert.deepEqual(out.nos.map((n) => n.titulo), ["R", "A2"]);
  assert.equal(out.nos[1].tituloOriginal, "A");
  assert.deepEqual(out.arestas, [{ de: "d1", para: "raiz" }]);
  assert.deepEqual(out.ocultos.map((o) => o.chave), ["m:d2"]);
  assert.equal(mapa.nos[1].titulo, "A", "não muta a entrada");
});

test("arquivar a marca na agência leva junto o que é dela", async () => {
  const { aplicarNotas } = await import("../scripts/notas.mjs");
  const mapa = { nos: [{ id: "agencia", raiz: true }, { id: "orla:raiz", raizMarca: true, marca: "orla", origem: { slug: "orla", id: "raiz" } },
    { id: "VSN-1", tipo: "tarefa", marca: "orla" }, { id: "VSN-2", tipo: "tarefa", marca: "roane" }],
    arestas: [{ de: "agencia", para: "orla:raiz" }, { de: "orla:raiz", para: "VSN-1" }, { de: "agencia", para: "VSN-2" }] };
  const r = aplicarNotas(mapa, { "orla:raiz": { oculto: true } }, "agencia");
  assert.deepEqual(r.nos.map((n) => n.id), ["agencia", "VSN-2"]);
  assert.deepEqual(r.ocultos.map((o) => o.id), ["orla:raiz"]);
  assert.equal(r.arestas.length, 1);
});

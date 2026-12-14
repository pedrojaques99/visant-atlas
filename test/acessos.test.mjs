import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quem, pode, podarMapa, pessoaDoToken, hashToken } from "../scripts/acessos.mjs";

const acessos = JSON.parse(readFileSync(new URL("./fixtures/acessos.json", import.meta.url), "utf8"));
const ficha = { nome: "X", deals: [{ valor: 14890 }], propostas: [{ valor: 9000 }], contratos: [{ titulo: "Job", pgto: "Pendente", status: "Iniciar" }] };
const mapa = { nos: [
  { id: "agencia", tipo: "marca" },
  { id: "a:raiz", tipo: "marca", marca: "a", raizMarca: true, ficha },
  { id: "b:raiz", tipo: "marca", marca: "b", raizMarca: true, ficha },
  { id: "a:d1", tipo: "decisao", marca: "a" },
  { id: "b:d1", tipo: "decisao", marca: "b" },
  { id: "T-1", tipo: "tarefa", marca: "a", resp: "bia" },
  { id: "T-2", tipo: "tarefa", marca: "b", resp: "caio" },
  { id: "l:1", tipo: "licao", status: "aprovada" }, { id: "l:2", tipo: "licao", status: "proposta" },
  { id: "p:bia", tipo: "pessoa" }, { id: "p:caio", tipo: "pessoa" },
], arestas: [{ de: "T-2", para: "b:raiz" }, { de: "T-1", para: "a:raiz" }] };

const json = (m) => JSON.stringify(m);

test("admin vê tudo, inclusive comercial", () => {
  const m = podarMapa(mapa, quem(acessos, { pessoa: "ana" }));
  assert.equal(m.nos.length, mapa.nos.length);
  assert.match(json(m), /14890/); assert.match(json(m), /Pendente/);
});
test("comercial vê deals e pagamento", () => {
  const m = podarMapa(mapa, quem(acessos, { cargo: "comercial" }));
  assert.match(json(m), /14890/); assert.match(json(m), /Pendente/);
});
test("produção vê contratos mas nenhum dado comercial vaza", () => {
  const s = json(podarMapa(mapa, quem(acessos, { pessoa: "estudio" })));
  assert.doesNotMatch(s, /14890|9000|Pendente|"deals"|"propostas"|"pgto"/);
  assert.match(s, /Iniciar/);
});
test("freelancer: só a marca onde tem tarefa, só a tarefa dele, só lição aprovada, nada comercial", () => {
  const m = podarMapa(mapa, quem(acessos, { pessoa: "bia" }));
  const ids = m.nos.map((n) => n.id).sort();
  assert.deepEqual(ids, ["a:d1", "a:raiz", "agencia", "l:1", "p:bia", "T-1"].sort());
  assert.doesNotMatch(json(m), /14890|Pendente|"contratos"/);
  assert.ok(m.arestas.every((a) => ids.includes(a.de) && ids.includes(a.para)));
});
test("exceção por pessoa sobrepõe o cargo", () => {
  const a2 = structuredClone(acessos); a2.pessoas.caio.permite = ["comercial"]; a2.pessoas.ana.nega = ["sincronizar"];
  assert.ok(pode(quem(a2, { pessoa: "caio" }), "comercial"));
  assert.ok(!pode(quem(a2, { pessoa: "ana" }), "sincronizar"));
});
test("só admin aprova lição, sincroniza e faz prévia; admin e produção trocam ícone", () => {
  const p = (c, x) => pode(quem(acessos, { cargo: c }), x);
  for (const x of ["aprovarLicao", "sincronizar", "previa"]) assert.deepEqual(["admin", "comercial", "producao", "freelancer"].filter((c) => p(c, x)), ["admin"]);
  assert.deepEqual(["admin", "comercial", "producao", "freelancer"].filter((c) => p(c, "editarIcones")), ["admin", "producao"]);
});
test("token: arquivo guarda só o hash e acha a pessoa", () => {
  const a2 = structuredClone(acessos); a2.tokens = { bia: { hash: hashToken("segredo") } };
  assert.equal(pessoaDoToken(a2, "segredo"), "bia");
  assert.equal(pessoaDoToken(a2, "outro"), null);
  assert.doesNotMatch(JSON.stringify(a2), /segredo/);
});
test("sem identidade não vê nada", () => {
  const m = podarMapa(mapa, null); assert.equal(m.nos.length, 0);
});

test("integrante do projeto vê a marca mesmo sem tarefa nela", () => {
  const m2 = { ...mapa, nos: mapa.nos.map((n) => (n.id === "b:raiz" ? { ...n, equipe: ["bia"] } : n)) };
  const ids = podarMapa(m2, quem(acessos, { pessoa: "bia" })).nos.map((n) => n.id);
  assert.ok(ids.includes("b:raiz") && ids.includes("b:d1"), "a marca da equipe entra");
  assert.ok(!ids.includes("T-2"), "a tarefa de outra pessoa continua fora");
});

test("equipe vem dos integrantes do board; sem o campo, fica a que havia", async () => {
  const { equipeDoBoard } = await import("../scripts/sync-board.mjs");
  const id = (n) => ({ "Pedro Jaques": "pedro", "Flávia": "flavia" })[n] || null;
  assert.deepEqual(equipeDoBoard([{ nome: "Pedro Jaques" }, { nome: "Flávia" }, "Pedro Jaques"], id, ["ayss"]), ["pedro", "flavia"]);
  assert.deepEqual(equipeDoBoard(undefined, id, ["ayss"]), ["ayss"], "board antigo, sem membros: não apaga");
  assert.deepEqual(equipeDoBoard([], id, ["ayss"]), [], "[] = projeto sem responsável: esvazia");
  const vistos = []; const porEmail = (nome, email) => (vistos.push([nome, email]), email === "f@x.co" ? "flavia" : null);
  assert.deepEqual(equipeDoBoard([{ nome: "Outro Nome", email: "f@x.co" }], porEmail, []), ["flavia"], "casa pelo e-mail, mesmo com nome diferente");
  assert.deepEqual(equipeDoBoard([], id, ["ayss"]), [], "board diz que não há ninguém: esvazia");
});

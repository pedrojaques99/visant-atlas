// node --test: o sync do board mantém configuração à mão e resolve cliente por título.
import { test } from "node:test";
import assert from "node:assert/strict";
import { montar } from "../scripts/sync-board.mjs";

const atual = {
  clientes: [{ id: "lumen", nome: "Atelier Lumen", busca: ["Lumen"] }, { id: "nimbus", nome: "Nimbus", busca: ["Nimbus", "Bravo Sports"] }, { id: "orla", nome: "Orla®", busca: ["Orla"] }],
  pessoas: [{ id: "ana", nome: "Ana Souza", casa: ["Ana"] }, { id: "caio", nome: "caio", casa: ["caio"] }],
  jobs: [], tarefas: [{ id: "T-887", liga: "lumen:proj-naming" }],
};
const T = (identifier, title, assignee, state = "Em progresso", dueDate = "2026-12-01") => ({ id: "uid-" + identifier, identifier, title, assignee, state, dueDate, url: "u" });
const r = montar(atual, {
  porCliente: { lumen: [T("T-887", "Branding Lumen", "caio@example.com")], nimbus: [T("T-856", "IDV Nimbus", "Bia")], orla: [] },
  agenda: { atrasadas: [T("T-887", "Branding Lumen", "caio@example.com"), T("T-860", "Bravo Sports, vídeo de Natal", "Ana Souza"), T("T-789", "3h social", "Ana Souza"), T("T-1", "Velha", "Ana Souza", "Done")] },
  jobs: [{ id: "abcdef1234", job: "Orla — briefing do site", cliente_nome: null, status: "Iniciar", data_job: "2026-11-19" }, { id: "x", job: "Feira", cliente_nome: "Casa Norte", status: "Iniciar" }],
});
const por = Object.fromEntries(r.tarefas.map((t) => [t.id, t]));

test("liga feita à mão sobrevive ao sync", () => assert.equal(por["T-887"].liga, "lumen:proj-naming"));
test("tarefa com cliente não é rebaixada pela agenda", () => assert.equal(por["T-887"].cliente, "lumen"));
test("agenda acha cliente pelo título", () => assert.equal(por["T-860"].cliente, "nimbus"));
test("sem cliente vira interno", () => assert.equal(por["T-789"].cliente, null));
test("tarefa fechada sai", () => assert.equal(por["T-1"], undefined));
test("pessoa casa por e-mail e nome novo vira freelancer", () => { assert.equal(por["T-887"].resp, "caio"); assert.equal(por["T-856"].resp, "bia"); assert.ok(r.pessoas.find((p) => p.id === "bia")); });
test("job sem cliente casa pelo título; cliente desconhecido fica fora", () => assert.deepEqual(r.jobs.map((j) => j.cliente), ["orla"]));
test("guarda o uid pra comentar na issue", () => assert.equal(por["T-856"].uid, "uid-T-856"));

// ficha do cliente: casa deal, job e proposta por id do board, nome ou apelido
import { ficha } from "../scripts/sync-board.mjs";
const fi = ficha({ id: "nimbus", nome: "Nimbus / Bravo Sports", busca: ["Nimbus"] }, {
  ctx: { cliente: { id: "c1", nome_cliente: "Siva", status: "Cliente", area: "Msc" }, aliases: ["Bravo Sports"], linear_projects: [{ project_id: "nimbus-direct", project_name: "Nimbus Direct®" }], arquivos: [], pecas_entregues: [] },
  deals: [{ id: "d1", name: "Siva - videos", category: "Vídeo", stage: { name: "Negociação", type: "active" }, description: "Contato: Raj\nE-mail: x@y" }, { id: "d2", name: "Outro cliente", client: null, stage: {} }, { id: "d3", name: "Qualquer", client: { id: "c1" }, stage: { type: "won" } }],
  jobs: [{ id: "j1", job: "Bravo Sports, vídeo de Natal", tipo: "Mat. Gráfico", status: "Doing", figma_file: "https://figma.com/f" }, { id: "j2", job: "Feira", cliente_nome: "Casa Norte" }],
  propostas: [{ slug: "p", versao: 2, deal_id: "d1", crm: { link: "https://example.com/p/x", opened_count: 3 } }],
});
test("ficha casa deal pelo nome do board, pelo client.id e ignora os outros", () => assert.deepEqual(fi.deals.map((d) => d.id).sort(), ["d1", "d3"]));
test("ficha casa job pelo apelido e junta as categorias", () => { assert.deepEqual(fi.contratos.map((j) => j.id), ["j1"]); assert.deepEqual(fi.categorias.sort(), ["Mat. Gráfico", "Vídeo"]); });
test("ficha tira só o nome do contato (sem e-mail)", () => assert.equal(fi.deals.find((d) => d.id === "d1").contato, "Raj"));
test("ficha junta links sem repetir: board, linear, figma do job, proposta", () => assert.deepEqual(fi.links.map((l) => l.tipo), ["board", "linear", "figma", "proposta"]));

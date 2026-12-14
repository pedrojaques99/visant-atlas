// node:test: o modelo de filtro da tela (ui/filtros.mjs, puro) e o estado único (ui/filtros-ui.mjs, sem DOM).
// Só dados de fixture: nada de cliente real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "./_servidor.mjs";
import { vazio, normalizar, mesclar, alternar, passa, aplicar, contagens, quantos, serializar, ler, dobra, casaTexto, faixasDe, agrupar, ordenar, VISTA_PADRAO } from "../ui/filtros.mjs";
import { criarFiltros } from "../ui/filtros-ui.mjs";

const HOJE = "2026-12-14"; // segunda
const tarefa = (id, marca, estado, resp, prazo, extra = {}) => ({ id, tipo: "tarefa", titulo: `Tarefa ${id}`, marca, estado, resp, respNome: resp, prazo, atrasada: !!prazo && prazo < HOJE, ...extra });
const NOS = [
  { id: "agencia", tipo: "marca", raiz: true, titulo: "Agência" },
  { id: "a:raiz", tipo: "marca", raizMarca: true, marca: "a", titulo: "Alfa" },
  { id: "b:raiz", tipo: "marca", raizMarca: true, marca: "b", titulo: "Beta" },
  tarefa("T1", "a", "Em aprovação", "ana", "2026-12-10"), // atrasada
  tarefa("T2", "a", "Em progresso", "bia", "2026-12-14"), // hoje
  tarefa("T3", "b", "Em progresso", "ana", "2026-12-18"), // semana
  tarefa("T4", "b", "Stand-by", "bia", null), // sem prazo
  tarefa("T5", "b", "Em aprovação", "ana", "2027-02-01", { titulo: "Revisão de logotipo — Aprovação final" }),
  { id: "d1", tipo: "decisao", marca: "a", titulo: "Usar serifa" },
];
const CTX = { hoje: HOJE, esqueleto: (n) => !!(n.raiz || n.raizMarca), isento: (n, d) => d !== "marca" && d !== "tipo" && (n.raiz || n.raizMarca) };
const ids = (l) => l.map((n) => n.id);
const F = (p) => normalizar(p);

test("OR dentro da dimensão, E entre dimensões", () => {
  assert.deepEqual(ids(aplicar(NOS, F({ estado: ["Em aprovação"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T1", "T5"]);
  assert.deepEqual(ids(aplicar(NOS, F({ estado: ["Em aprovação", "Stand-by"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T1", "T4", "T5"]);
  assert.deepEqual(ids(aplicar(NOS, F({ estado: ["Em aprovação", "Stand-by"], resp: ["ana"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T1", "T5"]);
  assert.deepEqual(ids(aplicar(NOS, F({ marca: ["b"], estado: ["Em progresso"], resp: ["ana"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T3"]);
  assert.deepEqual(ids(aplicar(NOS, F({ marca: ["a", "b"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T1", "T2", "T3", "T4", "T5"]);
  assert.equal(aplicar(NOS, vazio(), CTX).length, NOS.length);
});

test("prazo: atrasadas, hoje, esta semana, sem prazo", () => {
  const faixa = (p) => ids(aplicar(NOS, F({ prazo: [p] }), CTX).filter((n) => n.tipo === "tarefa"));
  assert.deepEqual(faixa("atrasadas"), ["T1"]);
  assert.deepEqual(faixa("hoje"), ["T2"]);
  assert.deepEqual(faixa("semana"), ["T2", "T3"]); // hoje também é desta semana
  assert.deepEqual(faixa("sem"), ["T4"]);
  assert.deepEqual(faixasDe({ tipo: "decisao" }, HOJE), []);
  assert.deepEqual(ids(aplicar(NOS, F({ prazo: ["atrasadas", "sem"] }), CTX).filter((n) => n.tipo === "tarefa")), ["T1", "T4"]);
});

test("contagem facetada: cada opção conta com as OUTRAS dimensões, e opção sem resultado mostra 0", () => {
  const f = F({ marca: ["b"], estado: ["Em aprovação"] });
  const c = contagens(NOS, f, CTX), de = (dim, v) => c[dim].find((x) => x.valor === v)?.n;
  // marca ignora a própria seleção: com estado=Em aprovação, a=1 (T1), b=1 (T5)
  assert.equal(de("marca", "a"), 1); assert.equal(de("marca", "b"), 1);
  // estado ignora o próprio e respeita marca=b: Em progresso=1 (T3), Stand-by=1 (T4), Em aprovação=1 (T5)
  assert.equal(de("estado", "Em progresso"), 1); assert.equal(de("estado", "Stand-by"), 1); assert.equal(de("estado", "Em aprovação"), 1);
  // resp com marca=b + Em aprovação: só T5 (ana); bia existe mas dá 0 (aparece, com 0)
  assert.equal(de("resp", "ana"), 1); assert.equal(de("resp", "bia"), 0);
  // uma opção que sobra nunca promete mais do que entrega: escolher a opção dá exatamente esse número de tarefas
  for (const { valor, n } of c.resp) assert.equal(aplicar(NOS, mesclar(f, { resp: [valor] }), CTX).filter((x) => x.tipo === "tarefa").length, n);
  for (const { valor, n } of c.prazo) assert.equal(quantos(NOS.filter((x) => x.tipo === "tarefa"), mesclar(f, { prazo: [valor] }), CTX), n);
  // valor escolhido que não tem nó segue na lista, com 0
  const z = contagens(NOS, F({ resp: ["fantasma"] }), CTX).resp.find((x) => x.valor === "fantasma");
  assert.deepEqual(z, { valor: "fantasma", n: 0 });
});

test("tipo vazio vale o padrão do mapa; roots isentos não somem", () => {
  const ctx = { ...CTX, tipoPadrao: new Set(["marca", "tarefa"]), tipoDe: (n) => [n.tipo], isento: (n, d) => CTX.isento(n, d) || (d === "tipo" && !!n.raiz) };
  assert.deepEqual(ids(aplicar(NOS, vazio(), ctx)), ids(NOS.filter((n) => n.tipo !== "decisao")));
  assert.deepEqual(ids(aplicar(NOS, F({ tipo: ["decisao"] }), ctx)), ["agencia", "d1"]);
  const c = contagens(NOS, vazio(), ctx).tipo; // a contagem de tipo ignora o padrão: ligar "decisao" daria 1
  assert.equal(c.find((x) => x.valor === "decisao").n, 1);
});

test("texto livre: sem acento, sem caixa, todas as palavras", () => {
  assert.equal(dobra("Aprovação Ñandú"), "aprovacao nandu");
  assert.deepEqual(ids(aplicar(NOS, F({ q: "aprovacao" }), CTX)), ["T5"]);
  assert.deepEqual(ids(aplicar(NOS, F({ q: "REVISÃO final" }), CTX)), ["T5"]);
  assert.deepEqual(ids(aplicar(NOS, F({ q: "revisao zzz" }), CTX)), []);
  assert.ok(casaTexto({ titulo: "Água" }, "agua"));
  assert.deepEqual(ids(aplicar(NOS, F({ q: "alfa" }), { ...CTX, semQ: true })), ids(NOS)); // no grafo o texto só destaca
});

test("serializar e ler: ida e volta, só o que foge do padrão vai pra URL", () => {
  const f = F({ marca: ["a", "b"], estado: ["Em aprovação", "selo:aberta"], tipo: ["tarefa"], resp: ["ana"], prazo: ["atrasadas", "hoje"], q: "revisão final" });
  const u = serializar(f, { agrupar: "resp", ordenar: "titulo" });
  assert.equal(serializar(vazio(), VISTA_PADRAO).toString(), "");
  const uni = { marca: ["a", "b"], estado: ["Em aprovação", "selo:aberta"], tipo: ["tarefa"], resp: ["ana"] };
  const volta = ler(u.toString(), uni);
  assert.deepEqual(volta.filtros, f);
  assert.deepEqual(volta.vista, { agrupar: "resp", ordenar: "titulo" });
  // vírgula e til dentro de um valor não quebram a lista
  const estranho = F({ marca: ["a,b", "c~d", "e"] });
  assert.deepEqual(ler(serializar(estranho).toString(), { marca: ["a,b", "c~d", "e"] }).filtros.marca, ["a,b", "c~d", "e"]);
  // preserva o que não é nosso na URL (mapa, no=…) e troca o que é
  const base = new URLSearchParams("mapa=agencia&no=X&marca=velho");
  serializar(F({ marca: ["a"] }), VISTA_PADRAO, base);
  assert.equal(base.get("no"), "X"); assert.equal(base.get("marca"), "a"); assert.equal(base.get("mapa"), "agencia");
});

test("a URL é hostil: valor desconhecido cai, nada vira opção nova", () => {
  const uni = { marca: ["a", "b"], estado: ["Em aprovação"], tipo: ["tarefa"], resp: ["ana"] };
  const hostil = new URLSearchParams();
  hostil.set("marca", "a,<img src=x onerror=alert(1)>,javascript:alert(1),__proto__,constructor,../../etc");
  hostil.set("estado", "Em aprovação,\"><script>x</script>");
  hostil.set("tipo", "tarefa,TAREFA,%00");
  hostil.set("resp", "ana,ANA,p:ana");
  hostil.set("prazo", "hoje,ontem,atrasadas;drop");
  hostil.set("q", "x\u0000\u0007y" + "z".repeat(500));
  hostil.set("agrupar", "<b>"); hostil.set("ordenar", "constructor");
  const { filtros, vista } = ler(hostil, uni);
  assert.deepEqual(filtros.marca, ["a"]); assert.deepEqual(filtros.estado, ["Em aprovação"]); assert.deepEqual(filtros.tipo, ["tarefa"]);
  assert.deepEqual(filtros.resp, ["ana"]); assert.deepEqual(filtros.prazo, ["hoje"]);
  assert.ok(filtros.q.length <= 80 && !/[\u0000-\u001f]/.test(filtros.q));
  assert.deepEqual(vista, VISTA_PADRAO);
  // sem universo (mapa ainda não carregou) nada passa, menos o prazo (lista fixa)
  assert.deepEqual(ler("marca=a&estado=x&resp=ana&prazo=hoje", {}).filtros, { ...vazio(), prazo: ["hoje"] });
  // prototype pollution por chave
  assert.deepEqual(ler("__proto__=x&constructor=y", uni).filtros, vazio());
  assert.equal({}.x, undefined);
});

test("normalizar: só dimensões conhecidas, texto, sem repetição", () => {
  assert.deepEqual(normalizar({ marca: ["a", "a", 3, "", null], x: ["y"], q: "  oi   mundo " }), { ...vazio(), marca: ["a"], q: "oi mundo" });
  assert.deepEqual(alternar(F({ marca: ["a"] }), "marca", "b").marca, ["a", "b"]);
  assert.deepEqual(alternar(F({ marca: ["a", "b"] }), "marca", "a").marca, ["b"]);
});

test("agrupar e ordenar (Demandas)", () => {
  const T = NOS.filter((n) => n.tipo === "tarefa"), o = { hoje: HOJE, nomeMarca: (s) => ({ a: "Alfa", b: "Beta" })[s] || s, loc: "pt-BR" };
  assert.deepEqual(ids(ordenar(T, "prazo", o)), ["T1", "T2", "T3", "T5", "T4"]); // atrasada primeiro, depois por data, sem prazo por último
  assert.deepEqual(ids(ordenar(T, "titulo", o)), ["T1", "T2", "T3", "T4", "T5"].sort((x, y) => T.find((n) => n.id === x).titulo.localeCompare(T.find((n) => n.id === y).titulo, "pt-BR")));
  assert.deepEqual(ids(ordenar(T, "marca", o)).slice(0, 2), ["T1", "T2"]);
  assert.deepEqual(ids(ordenar(T, "estado", o)).slice(0, 2), ["T1", "T5"]); // Em aprovação vem antes
  const porMarca = agrupar(T, "marca", { ...o, ordenar: "prazo" });
  assert.deepEqual(porMarca.map((g) => [g.chave, g.nos.length]), [["a", 2], ["b", 3]]); // a vem primeiro: tem a atrasada
  assert.deepEqual(agrupar(T, "estado", o).map((g) => g.chave), ["Em aprovação", "Em progresso", "Stand-by"]);
  assert.deepEqual(agrupar(T, "prazo", o).map((g) => g.chave), ["atrasadas", "hoje", "semana", "depois", "sem"]);
  assert.deepEqual(agrupar(T, "resp", o).map((g) => g.chave).sort(), ["ana", "bia"]);
  assert.deepEqual(agrupar([...T, tarefa("T9", "a", "Agendado", null, "2026-12-30")], "resp", o).at(-1).chave, "_"); // sem responsável por último
  assert.equal(agrupar(T, "nenhum", o).length, 1);
  assert.equal(agrupar(T, "<x>", o).length, 2, "valor desconhecido cai no padrão (marca)");
  assert.equal(agrupar([], "marca", o).length, 0);
  assert.equal(T.length, 5, "não muta a entrada");
});

test("estado único: aplicar mescla, valor fora do universo cai, restaurar não dispara, contrato de aoMudar", () => {
  const chamadas = [];
  const uni = { marca: ["a", "b"], estado: ["Em aprovação"], tipo: ["tarefa", "marca"], resp: ["ana"] };
  const m = criarFiltros({ t: (k) => k, seletor() {}, iconesEm() {}, loc: "pt-BR", ctx: () => CTX, universo: () => uni, nos: () => NOS, dims: () => ["marca", "estado", "tipo", "resp", "prazo"], rotular: (d, v) => ({ rotulo: v }), contagem: () => ({ n: 0, total: 0 }), aoMudar: (mudou) => chamadas.push(mudou) });
  m.aplicar({ marca: ["a", "inventada", "<b>"], resp: ["ana"] });
  assert.deepEqual(m.estado().marca, ["a"]); assert.deepEqual(chamadas.at(-1).sort(), ["marca", "resp"]);
  m.aplicar({ marca: ["a"] }); assert.equal(chamadas.length, 1, "sem mudança real não dispara");
  m.alternar("marca", "b"); assert.deepEqual(m.f.marca, ["a", "b"]);
  m.alternar("marca", "a"); assert.deepEqual(m.f.marca, ["b"]);
  m.aplicar({ agrupar: "resp", ordenar: "<x>" }); assert.deepEqual(m.vista, { agrupar: "resp", ordenar: "prazo" });
  m.aplicar({ q: "  Aprovação " }); assert.equal(m.f.q, "Aprovação");
  const n = chamadas.length; m.restaurar("marca=a&estado=Em%20aprova%C3%A7%C3%A3o&agrupar=prazo&prazo=semana&marca2=x"); assert.equal(chamadas.length, n, "restaurar é silencioso");
  assert.deepEqual(m.estado(), { ...vazio(), marca: ["a"], estado: ["Em aprovação"], prazo: ["semana"], agrupar: "prazo", ordenar: "prazo" });
  const copia = m.estado(); copia.marca.push("x"); assert.deepEqual(m.f.marca, ["a"], "estado() devolve cópia");
  m.limpar(); assert.deepEqual(m.estado(), { ...vazio(), agrupar: "prazo", ordenar: "prazo" });
  assert.deepEqual(m.paraUrl(new URLSearchParams()).toString(), "agrupar=prazo");
});

test("a tela usa o modelo: nenhuma das variáveis antigas sobrou no app", () => {
  const app = readFileSync(join(RAIZ, "ui", "app.mjs"), "utf8");
  for (const velho of ["filtroEstado", "filtroMarca", "filtroDem", "tipoLigado", "pessoasMarca"]) assert.ok(!app.includes(velho), velho);
  assert.ok(!/\bbusca\s*=\s*e\.target/.test(app), "a busca escreve no modelo");
  assert.match(app, /window\.atlasFiltros = /);
});

test("i18n: toda chave filter.* e dem.group/sort existe nos dois idiomas, com plural", () => {
  const ler = (l) => JSON.parse(readFileSync(join(RAIZ, "ui", "i18n", `${l}.json`), "utf8"));
  const [pt, en] = [ler("pt-BR"), ler("en")];
  const chaves = (j) => Object.keys(j).filter((k) => /^(filter|dem\.(group|sort|no|later))/.test(k)).sort();
  assert.deepEqual(chaves(pt), chaves(en));
  for (const j of [pt, en]) for (const base of ["filter.types", "filter.count"]) assert.ok(`${base}_one` in j && `${base}_other` in j);
  for (const d of ["marca", "estado", "tipo", "resp", "prazo", "q"]) assert.ok(`filter.dim.${d}` in pt);
});

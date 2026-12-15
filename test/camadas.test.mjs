// node:test: a lógica pura da paleta, do menu de contexto e da ajuda do `?` (ui/ranque.mjs e ui/acoes.mjs). Dados só de exemplo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "./_servidor.mjs";
import { dobrar, buscar, faixas, agrupar, registrarRecente } from "../ui/ranque.mjs";
import { ACOES, VISOES, lerNoDaUrl, urlDoNo, linksDoNo, itensDaPaleta, acoesDoAlvo, listaAtalhos, atalhosParaLigar, teclasDe } from "../ui/acoes.mjs";
import { parseKeybinding, createKeybindingsHandler } from "../ui/vendor/tinykeys.mjs";

const json = (f) => JSON.parse(readFileSync(join(RAIZ, "ui", "i18n", f), "utf8"));
const EN = json("en.json"), PT = json("pt-BR.json");
const t = (k, v) => { let s = (v && typeof v.n === "number" && `${k}_${v.n === 1 ? "one" : "other"}` in PT ? PT[`${k}_${v.n === 1 ? "one" : "other"}`] : PT[k]) ?? k; return v ? s.replace(/\{(\w+)\}/g, (_, x) => v[x]) : s; };

const NOS = [
  { id: "T-1", tipo: "tarefa", titulo: "Rótulo da linha Verão", marca: "orla", marcaNome: "Orla", estado: "Em progresso", url: "https://linear.app/exemplo/issue/T-1" },
  { id: "T-2", tipo: "tarefa", titulo: "Revisar paleta de cores", marca: "orla", marcaNome: "Orla", estado: "Stand-by", url: "javascript:alert(1)" },
  { id: "orla:raiz", tipo: "marca", titulo: "Orla", marca: "orla", raizMarca: true, ficha: { links: [{ tipo: "board", url: "https://board.exemplo/admin/clients/1" }, { tipo: "drive", url: "https://drive.exemplo/x" }] } },
  { id: "d-1", tipo: "decisao", titulo: "Direção de arte: Constelação", marca: "orla", marcaNome: "Orla", status: "vigente" },
];
const MARCAS = [{ slug: "orla", titulo: "Orla", semMapa: false }, { slug: "mar", titulo: "Maré", semMapa: true }];
const app = new Proxy({}, { get: (_, k) => (k === "noNoMapa" ? () => true : k === "fixado" ? () => false : k === "temZip" ? () => true : () => {}) });
const ctx = (extra = {}) => ({ t, mac: false, permite: [], eu: { convida: false, previa: null, opcoesPrevia: [] }, agencia: true, slug: "agencia", visao: "constelacao", noGrafo: true, selecionado: null,
  filtroMarca: null, filtros: false, filtrosApi: null, origem: "https://atlas.exemplo/", nos: NOS, marcas: MARCAS, rotuloTipo: (n) => n.tipo, app, ...extra });

test("ranker: accents folded, terms in any order, one typo tolerated, nothing invented", () => {
  assert.equal(dobrar("Constelação ÇÃO"), "constelacao cao");
  const itens = NOS.map((n) => ({ chave: n.id, haystack: `${n.titulo} ${n.marcaNome || ""}`, n }));
  assert.deepEqual(buscar(itens, "constelacao").map((r) => r.item.chave), ["d-1"]);            // sem acento acha com acento
  assert.deepEqual(buscar(itens, "CONSTELAÇÃO").map((r) => r.item.chave), ["d-1"]);            // com acento e caixa alta também
  assert.ok(buscar(itens, "cores paleta").some((r) => r.item.chave === "T-2"));                // termos fora de ordem
  assert.ok(buscar(itens, "rotulo verao").some((r) => r.item.chave === "T-1"));
  assert.ok(buscar(itens, "paleat").some((r) => r.item.chave === "T-2"));                      // um erro de digitação
  assert.deepEqual(buscar(itens, "zzzzqq"), []);
  assert.equal(buscar(itens, "   ").length, itens.length);                                     // sem consulta, tudo na ordem dada
});

test("ranker: highlight ranges index the original (accented) text", () => {
  const txt = "Direção de arte: Constelação", f = faixas(txt, "constelacao");
  assert.ok(f.length);
  assert.equal(f.map(([a, b]) => txt.slice(a, b)).join(""), "Constelação");
  assert.deepEqual(faixas(txt, "xyzxyz"), []);
  assert.deepEqual(faixas(txt, ""), []);
});

test("recents: newest first, no repeats, capped", () => {
  assert.deepEqual(registrarRecente(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.equal(registrarRecente(Array.from({ length: 20 }, (_, i) => `k${i}`), "novo", 8).length, 8);
});

test("palette groups: recent items first when empty, best group first when searching", () => {
  const itens = itensDaPaleta(ctx());
  const vazio = agrupar(itens, "", ["no:T-1", "acao:ir:quadro", "no:nao-existe"]);
  assert.equal(vazio[0].grupo, "recentes");
  assert.deepEqual(vazio[0].linhas.map((l) => l.item.chave), ["no:T-1", "acao:ir:quadro"]); // some o que não existe mais, e nó só aparece se foi recente
  assert.ok(!vazio.slice(1).some((g) => g.linhas.some((l) => l.item.chave === "no:T-1")));  // não repete
  assert.ok(!vazio.some((g) => g.grupo === "nos") || vazio.find((g) => g.grupo === "nos") === undefined);
  const q = agrupar(itensDaPaleta(ctx({ visao: "quadro" })), "constelacao", []);
  assert.deepEqual(q.map((g) => g.grupo).sort(), ["ir", "nos"]);                              // a visão e o nó casam; o grupo do melhor resultado vem primeiro
  assert.ok(q.every((g) => g.linhas.every((l) => l.faixas.length)));                          // todas as linhas trazem o trecho a destacar
});

test("palette items come from the registry and respect who you are", () => {
  const ids = (c) => itensDaPaleta(c).map((i) => i.chave);
  const base = ids(ctx());
  for (const v of VISOES.filter((v) => v !== "constelacao")) assert.ok(base.includes(`acao:ir:${v}`), v);
  assert.ok(!base.includes("acao:ir:constelacao"), "a visão atual não é oferecida");
  assert.ok(base.includes("acao:tema.alternar") && base.includes("acao:idioma.alternar") && base.includes("acao:mostrar.tudo"));
  assert.ok(base.includes("acao:marca.filtrar:orla"));
  assert.ok(!base.some((k) => k.startsWith("acao:workspace") || k.startsWith("acao:previa")), "sem cargo e sem dono: nada de exportar nem de Ver como");
  const dono = ids(ctx({ eu: { convida: true, previa: null, opcoesPrevia: [{ valor: "p1", nome: "Ana", cargo: "Designer" }] }, permite: ["previa"] }));
  assert.ok(dono.includes("acao:workspace.exportar") && dono.includes("acao:workspace.importar") && dono.includes("acao:previa.ver:p1"));
  const semPermissao = ids(ctx({ eu: { convida: true, previa: null, opcoesPrevia: [{ valor: "p1", nome: "Ana", cargo: "Designer" }] }, permite: [] }));
  assert.ok(!semPermissao.includes("acao:previa.ver:p1"), "Ver como exige a permissão previa");
  const naPrevia = ids(ctx({ eu: { convida: true, previa: { como: "p1" }, opcoesPrevia: [] }, permite: [] }));
  assert.ok(!naPrevia.includes("acao:workspace.exportar") && naPrevia.includes("acao:previa.sair"), "dentro da prévia não exporta, e dá pra sair");
  const mapaDeMarca = ids(ctx({ agencia: false, slug: "orla" }));
  assert.ok(!mapaDeMarca.includes("acao:marca.filtrar:orla") && !mapaDeMarca.includes("acao:marca.abrirMapa:mar"), "marca sem mapa não abre; filtro é só da agência");
  assert.ok(ids(ctx({ agencia: false, slug: "x", marcas: [{ slug: "orla", titulo: "Orla" }] })).includes("acao:marca.abrirMapa:orla"));
  assert.ok(base.includes("no:T-1") && base.includes("no:orla:raiz"));
  // nó achado por título, marca, tipo ou id (o texto da busca é tudo isso junto)
  const t1 = itensDaPaleta(ctx()).find((i) => i.chave === "no:T-1");
  assert.ok(/Verão/.test(t1.haystack) && /Orla/.test(t1.haystack) && /T-1/.test(t1.haystack) && /tarefa/.test(t1.haystack));
});

test("context menu: only what makes sense for this target and this person", () => {
  const ids = (no, onde, extra) => acoesDoAlvo(ctx(extra), no, onde).map((a) => a.id);
  const tarefa = NOS[0];
  assert.deepEqual(ids(tarefa, "demandas"), ["no.abrir", "no.focar", "no.mapaMarca", "no.copiarLink", "no.linear", "no.compartilhar", "no.comentar", "no.filtrarMarca"]);
  assert.ok(ids(tarefa, "quadro", { filtros: true }).includes("no.filtrarEstado"), "estado só com o contrato de filtros presente");
  assert.ok(!ids(tarefa, "quadro").includes("no.filtrarEstado"));
  assert.ok(!ids(tarefa, "demandas", { noGrafo: false }).includes("no.focar"), "focar é do mapa");
  assert.ok(!ids(tarefa, "demandas", { agencia: false, slug: "orla" }).includes("no.filtrarMarca"), "filtro por marca é da agência");
  assert.ok(!ids(tarefa, "demandas", { filtroMarca: "orla" }).includes("no.filtrarMarca"));
  assert.ok(!ids(NOS[1], "demandas").some((i) => /linear|board|link/.test(i)), "javascript: nunca vira ação de abrir");
  assert.deepEqual(ids(NOS[2], "marca").filter((i) => /board|linear/.test(i)), ["no.board"]);
  assert.ok(ids(NOS[2], "marca").includes("no.mapaMarca") && ids(NOS[2], "marca", { slug: "orla" }).every((i) => i !== "no.mapaMarca"), "já no mapa dela, não oferece abrir o mapa");
  assert.ok(!ids({ id: "x", marca: "mar", tipo: "marca" }, "marca").includes("no.mapaMarca"), "marca sem mapa não abre mapa");
  assert.ok(!ids(tarefa, "demandas").includes("no.soltar") && !ids(tarefa, "grafo").includes("no.soltar"));
  const preso = { ...ctx(), app: new Proxy({}, { get: (_, k) => (k === "fixado" ? () => true : () => true) }) };
  assert.ok(acoesDoAlvo(preso, tarefa, "grafo").some((a) => a.id === "no.soltar") && !acoesDoAlvo(preso, tarefa, "quadro").some((a) => a.id === "no.soltar"));
  assert.deepEqual(ids({ id: "fora", titulo: "x" }, "marca", { app: new Proxy({}, { get: (_, k) => (k === "noNoMapa" ? () => false : () => false) }) }), [], "alvo fora do mapa não tem menu");
});

test("nothing in the registry changes the board (status, assignee) yet", () => {
  for (const a of ACOES) {
    if (a.nota) { assert.ok(/^(no|notas)\./.test(a.id), a.id); assert.doesNotMatch(String(a.executar), /tasks_|moverTarefa|\/api\/board/, a.id); continue; } // notas do Atlas: não tocam o board
    assert.ok(!a.escreve, a.id);
    assert.ok(!/status\.|estado\.(mudar|set)|resp|atribu|mover|moverTarefa|comentar/i.test(a.id), a.id);
    assert.ok(!/moverTarefa|capturar|comentarLinear/.test(a.permissao || ""), a.id);
  }
});

test("running an action calls the app, with the filter contract guarded", () => {
  const chamadas = [];
  const c = ctx({ filtros: true, filtrosApi: { aplicar: (f) => chamadas.push(["api", f]) }, app: new Proxy({}, { get: (_, k) => (k === "noNoMapa" ? () => true : k === "fixado" ? () => false : (...a) => chamadas.push([k, ...a])) }) });
  acoesDoAlvo(c, NOS[0], "demandas").find((a) => a.id === "no.filtrarMarca").executar();
  acoesDoAlvo(c, NOS[0], "demandas").find((a) => a.id === "no.filtrarEstado").executar();
  assert.deepEqual(chamadas, [["api", { marca: ["orla"] }], ["api", { estado: ["Em progresso"] }]]);
  const sem = [], c2 = ctx({ app: new Proxy({}, { get: (_, k) => (k === "noNoMapa" ? () => true : k === "fixado" ? () => false : (...a) => sem.push([k, ...a])) }) });
  acoesDoAlvo(c2, NOS[0], "demandas").find((a) => a.id === "no.filtrarMarca").executar(); // sem window.atlasFiltros: cai no setMarca do app
  acoesDoAlvo(c2, NOS[0], "demandas").find((a) => a.id === "no.copiarLink").executar();
  assert.deepEqual(sem, [["setMarca", "orla"], ["copiar", "https://atlas.exemplo/?mapa=agencia&no=T-1"]]);
});

test("no= in the URL: parse, round trip, and unknown ids", () => {
  assert.equal(lerNoDaUrl("?mapa=orla&no=T-1"), "T-1");
  assert.equal(lerNoDaUrl(new URLSearchParams("mapa=orla&no=orla%3Araiz")), "orla:raiz");
  assert.equal(lerNoDaUrl("?mapa=orla"), null);
  assert.equal(lerNoDaUrl("?no="), null);
  assert.equal(lerNoDaUrl("?no=" + "x".repeat(300)), null);
  assert.equal(lerNoDaUrl("?no=T-1", new Set(["T-2"])), null);
  assert.equal(lerNoDaUrl("?no=T-1", ["T-1"]), "T-1");
  for (const id of ["T-1", "orla:raiz", "p:ana", "a b&c=d", "é/ç?"]) assert.equal(lerNoDaUrl(new URL(urlDoNo("https://atlas.exemplo/", "orla", id)).search), id);
  assert.match(urlDoNo("https://atlas.exemplo/", "orla", "T-1"), /^https:\/\/atlas\.exemplo\/\?mapa=orla&no=T-1$/);
});

test("node links: only http(s), de-duplicated, task URL is Linear", () => {
  assert.deepEqual(linksDoNo(NOS[0]), [{ tipo: "linear", url: "https://linear.app/exemplo/issue/T-1" }]);
  assert.deepEqual(linksDoNo(NOS[1]), []);
  assert.deepEqual(linksDoNo(NOS[2]), [{ tipo: "board", url: "https://board.exemplo/admin/clients/1" }]);
  assert.deepEqual(linksDoNo({ tipo: "peca", url: "https://x.exemplo/a" }), [{ tipo: "link", url: "https://x.exemplo/a" }]);
  assert.deepEqual(linksDoNo(null), []);
});

test("help list is built from the registry and shows the existing shortcuts", () => {
  const lista = listaAtalhos(ctx()), por = Object.fromEntries(lista.map((a) => [a.id, a]));
  assert.deepEqual(por["paleta.abrir"].teclas, [["Ctrl", "K"], ["/"]]);
  assert.deepEqual(listaAtalhos(ctx({ mac: true })).find((a) => a.id === "paleta.abrir").teclas[0], ["⌘", "K"]);
  assert.deepEqual(por["ajuda.abrir"].teclas, [["?"]]);
  assert.deepEqual(por["mostrar.tudo"].teclas, [["0"]]);
  assert.deepEqual(por["foco.alternar"].teclas, [["F"]]);
  assert.deepEqual(por["tipos.alternar"].teclas, [["1…9"]]);
  assert.deepEqual(por["tipos.solo"].teclas, [["Shift", "1…9"]]);
  assert.deepEqual(por["fechar"].teclas, [["Esc"]]);
  assert.deepEqual(por["menu.abrir"].teclas, [["Shift", "F10"], ["ContextMenu"]]);
  assert.equal(por["ajuda.abrir"].rotulo, PT["acao.ajuda.abrir"]);
  assert.deepEqual(teclasDe("$mod+Shift+p"), ["Ctrl", "Shift", "P"]);
  // toda ação com tecla aparece na ajuda: nada de atalho que o registro conhece e a ajuda não
  for (const a of ACOES.filter((x) => x.atalhos?.length || x.mostrar)) assert.ok(por[a.id], a.id);
});

test("every bound shortcut parses and fires through tinykeys", () => {
  const ligar = atalhosParaLigar();
  assert.deepEqual(ligar.map(([s]) => s).sort(), ["$mod+k", "/", "[Shift]+?", "Shift+R", "[", "]", "$mod+z", "$mod+Shift+z", "$mod+y"].sort());
  const disparos = [], handler = createKeybindingsHandler(Object.fromEntries(ligar.map(([s, id]) => { parseKeybinding(s); return [s, () => disparos.push(id)]; })), { ignore: () => false });
  const tecla = (key, code, mods = []) => ({ key, code, getModifierState: (m) => mods.includes(m) });
  handler(tecla("k", "KeyK", [process.platform === "darwin" ? "Meta" : "Control"])); // $mod é Cmd no Mac e Ctrl no resto
   handler(tecla("/", "Slash")); handler(tecla("?", "Slash", ["Shift"])); handler(tecla("?", "Slash"));
  assert.deepEqual(disparos, ["paleta.abrir", "paleta.abrir", "ajuda.abrir", "ajuda.abrir"]); // ? vale com Shift e sem (layouts em que o ? não pede Shift)
  disparos.length = 0; handler(tecla("R", "KeyR", ["Shift"])); handler(tecla("]", "BracketRight")); handler(tecla("[", "BracketLeft"));
  assert.deepEqual(disparos, ["vista.reorganizar", "vista.espacar", "vista.juntar"]);
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  disparos.length = 0; handler(tecla("z", "KeyZ", [mod])); handler(tecla("Z", "KeyZ", [mod, "Shift"])); handler(tecla("y", "KeyY", [mod]));
  assert.deepEqual(disparos, ["historico.desfazer", "historico.refazer", "historico.refazer"]); // Ctrl+Shift+Z não cai no Ctrl+Z
});

test("native shortcuts listed in the help still exist in app.mjs (the help can't lie)", () => {
  const app = readFileSync(join(RAIZ, "ui", "app.mjs"), "utf8");
  const nativas = ACOES.filter((a) => a.nativo && a.ligadoEm);
  assert.ok(nativas.length >= 5);
  for (const a of nativas) assert.match(app, a.ligadoEm, `${a.id}: o tratador sumiu do app.mjs (ou mudou: atualize ligadoEm)`);
});

test("i18n: both languages have every key the registry and the layers use", () => {
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(PT).sort());
  for (const a of ACOES) if (!a.expandir) for (const J of [EN, PT]) assert.ok(`acao.${a.id}` in J, `acao.${a.id}`);
  for (const k of ["acao.ir", "acao.previa.ver", "acao.marca.filtrar", "acao.marca.abrirMapa", "paleta.contagem_one", "paleta.contagem_other"]) assert.ok(k in EN && k in PT, k);
  const fontes = ["paleta", "ajuda", "menu-contexto", "camadas"].map((f) => readFileSync(join(RAIZ, "ui", `${f}.mjs`), "utf8")).join("\n");
  for (const [, k] of fontes.matchAll(/\bt\("([a-z.]+)"/g)) assert.ok(k in PT || `${k}_other` in PT, k);
});

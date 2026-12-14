// O registro de ações: UMA definição por ação, três superfícies que a leem (paleta Ctrl/⌘+K, menu de contexto, ajuda do ?).
// Puro, sem DOM: tudo que toca a página entra por `ctx.app` (montado em ui/camadas.mjs), então roda no node:test.
//
// Ação = { id, grupo, alvos?, atalhos?, mostrar?, nativo?, ligadoEm?, permissao?, quando?, expandir?, paleta?, executar }
//   alvos      onde ela aparece: "global" (paleta; padrão) ou os lugares do menu: "grafo" | "demandas" | "marca" | "quadro"
//   atalhos    teclas no formato do tinykeys ("$mod+k", "[Shift]+?"): quem liga é ui/camadas.mjs, a partir daqui
//   mostrar    como a tecla aparece na ajuda quando difere do atalho (ex.: "1…9"); sem isto, deriva de `atalhos`
//   nativo     a tecla já tem tratador próprio (app.mjs ou o navegador); entra na ajuda mas não é ligada de novo.
//              `ligadoEm` (regex) diz onde achar o tratador no app.mjs: o teste confere que ele ainda existe (a ajuda não mente)
//   permissao  string de /api/eu `permite`; sem ela a ação não aparece
//   quando     (ctx, no, onde) => boolean: a ação só faz sentido assim
//   expandir   (ctx) => [{ arg, rotulo, sub? }]: uma ação, várias linhas na paleta (cada marca, cada "Ver como")
// Nada aqui muda o board (status, responsável): isso é de outra tarefa e não pode aparecer num menu sem cargo conferido.
// `nota: true` = mexe só na nota do item no Atlas (renomear, marcar, comentar…), via c.app.colab; nunca no board nem no Linear.
import { linkValido, slugValido } from "./seguro.mjs";

export const VISOES = ["constelacao", "camadas", "tempo", "direcao", "quadro", "demandas"];
const NO = ["grafo", "demandas", "marca", "quadro"]; // os quatro lugares do menu de contexto

/** `no=` da URL → id do nó, ou null. Com `ids` (Set ou lista), só vale se o nó existe neste mapa. */
export function lerNoDaUrl(busca, ids) {
  const p = busca instanceof URLSearchParams ? busca : new URLSearchParams(busca || "");
  const id = (p.get("no") || "").trim();
  if (!id || id.length > 200) return null;
  if (ids && !(ids instanceof Set ? ids : new Set(ids)).has(id)) return null;
  return id;
}
/** Link que abre este nó: `?mapa=<slug>&no=<id>`. */
export const urlDoNo = (base, slug, id) => `${base}?${new URLSearchParams({ mapa: slug, no: id })}`;

/** Links do nó que valem abrir (https/http pela mesma regra do hrefLink): Linear da tarefa, Linear/board da ficha. */
export function linksDoNo(no) {
  const achados = [];
  const poe = (tipo, url) => { if (linkValido(url) && !achados.some((l) => l.url === url.trim())) achados.push({ tipo, url: url.trim() }); };
  if (no?.tipo === "tarefa") poe("linear", no.url);
  for (const l of no?.ficha?.links || []) if (l?.tipo === "board" || l?.tipo === "linear") poe(l.tipo, l.url);
  if (no?.tipo !== "tarefa" && !achados.length) poe("link", no?.url);
  return achados;
}

const permitida = (a, ctx) => !a.permissao || (ctx.permite || []).includes(a.permissao);
const emLista = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]); // o modelo de filtros guarda listas; as ações falam em um valor só
const filtrar = (c, f) => (c.filtrosApi?.aplicar ? c.filtrosApi.aplicar({ ...("marca" in f ? { marca: emLista(f.marca) } : {}), ...("estado" in f ? { estado: emLista(f.estado) } : {}) }) : "marca" in f && c.app.setMarca(f.marca)); // contrato com ui/filtros.mjs
const slugDoNo = (no) => (slugValido(no?.marca) ? no.marca : null);
const marcaDe = (c, slug) => c.marcas.find((m) => m.slug === slug);

export const ACOES = [
  // ---- geral ----
  { id: "paleta.abrir", grupo: "geral", atalhos: ["$mod+k", "/"], paleta: false, executar: (c) => c.app.abrirPaleta() },
  { id: "ajuda.abrir", grupo: "geral", atalhos: ["[Shift]+?"], mostrar: [["?"]], executar: (c) => c.app.abrirAjuda() },
  { id: "tema.alternar", grupo: "acoes", executar: (c) => c.app.alternarTema() },
  { id: "idioma.alternar", grupo: "acoes", executar: (c) => c.app.alternarIdioma() },
  // ---- no mapa (tratadores que já vivem no app.mjs; o teste confere que continuam lá) ----
  { id: "mostrar.tudo", grupo: "mapa", nativo: true, mostrar: [["0"]], ligadoEm: /e\.key === "0"/, executar: (c) => c.app.mostrarTudo() },
  { id: "foco.alternar", grupo: "mapa", nativo: true, mostrar: [["F"]], ligadoEm: /toLowerCase\(\) !== "f"/, quando: (c) => c.noGrafo && !!c.selecionado, executar: (c) => c.app.alternarFoco() },
  { id: "tipos.alternar", grupo: "mapa", nativo: true, mostrar: [["1…9"]], ligadoEm: /Number\(e\.key\) - 1/, paleta: false },
  { id: "tipos.solo", grupo: "mapa", nativo: true, mostrar: [["Shift", "1…9"]], ligadoEm: /\^Digit\[1-9\]\$/, paleta: false },
  { id: "fechar", grupo: "mapa", nativo: true, mostrar: [["Esc"]], ligadoEm: /e\.key === "Escape" && !\$\("dlg"\)\.open/, paleta: false },
  { id: "menu.abrir", grupo: "menu", nativo: true, mostrar: [["Shift", "F10"], ["ContextMenu"]], paleta: false }, // o navegador dispara `contextmenu` no elemento em foco
  // ---- ir pra uma visão: uma linha por visão (menos a atual) ----
  { id: "ir", grupo: "ir", expandir: (c) => VISOES.filter((v) => v !== c.visao).map((v) => ({ arg: v, rotulo: c.t("acao.ir", { x: c.t(`view.${v}`) }) })), executar: (c, _n, v) => c.app.trocarVisao(v) },
  // ---- marca ----
  { id: "marca.filtrar", grupo: "marcas", quando: (c) => c.agencia,
    expandir: (c) => c.marcas.filter((m) => m.slug !== c.filtroMarca).map((m) => ({ arg: m.slug, rotulo: c.t("acao.marca.filtrar", { x: m.titulo }), no: m.no })),
    executar: (c, _n, slug) => filtrar(c, { marca: slug }) },
  { id: "marca.abrirMapa", grupo: "marcas", quando: (c) => !c.agencia,
    expandir: (c) => c.marcas.filter((m) => !m.semMapa && m.slug !== c.slug).map((m) => ({ arg: m.slug, rotulo: c.t("acao.marca.abrirMapa", { x: m.titulo }), no: m.no })),
    executar: (c, _n, slug) => c.app.abrirMapa(slug) },
  { id: "marca.limpar", grupo: "marcas", quando: (c) => c.agencia && !!c.filtroMarca, executar: (c) => filtrar(c, { marca: null }) },
  // ---- Ver como (só quem tem "previa") ----
  { id: "previa.ver", grupo: "acoes", permissao: "previa", quando: (c) => !!c.eu.opcoesPrevia?.length,
    expandir: (c) => c.eu.opcoesPrevia.map((o) => ({ arg: o.valor, rotulo: c.t("acao.previa.ver", { x: o.nome === o.cargo ? o.cargo : `${o.nome} · ${o.cargo}` }) })),
    executar: (c, _n, v) => c.app.irPrevia(v) },
  { id: "previa.sair", grupo: "acoes", quando: (c) => !!c.eu.previa, executar: (c) => c.app.irPrevia("") },
  // ---- workspace (o dono; fora da prévia) ----
  { id: "workspace.exportar", grupo: "acoes", quando: (c) => !!c.eu.convida && !c.eu.previa && c.app.temZip(), executar: (c) => c.app.exportar() },
  { id: "workspace.importar", grupo: "acoes", quando: (c) => !!c.eu.convida && !c.eu.previa && c.app.temZip(), executar: (c) => c.app.importar() },
  // ---- menu de contexto: um nó (do grafo, de uma linha de Demandas, de um card do Quadro) ou a linha de uma marca ----
  { id: "no.abrir", grupo: "no", alvos: NO, quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => c.app.abrirNo(n) },
  { id: "no.focar", grupo: "no", alvos: NO, quando: (c, n) => c.noGrafo && c.app.noNoMapa(n.id), executar: (c, n) => c.app.focarNo(n.id) },
  { id: "no.icone", grupo: "no", alvos: NO, permissao: "editarIcones", executar: (c, n) => c.app.trocarIcone(n) },
  { id: "no.copiarLink", grupo: "no", alvos: NO, quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => c.app.copiar(urlDoNo(c.origem, c.slug, n.id)) },
  { id: "no.filtrarMarca", grupo: "no", alvos: NO, quando: (c, n) => c.agencia && !!slugDoNo(n) && !!marcaDe(c, slugDoNo(n)) && c.filtroMarca !== slugDoNo(n), executar: (c, n) => filtrar(c, { marca: slugDoNo(n) }) },
  { id: "no.filtrarEstado", grupo: "no", alvos: NO, quando: (c, n) => c.filtros && n.tipo === "tarefa" && !!n.estado, executar: (c, n) => filtrar(c, { estado: n.estado }) },
  { id: "no.linear", grupo: "no", alvos: NO, quando: (_c, n) => linksDoNo(n).some((l) => l.tipo === "linear"), executar: (c, n) => c.app.abrirUrl(linksDoNo(n).find((l) => l.tipo === "linear").url) },
  { id: "no.board", grupo: "no", alvos: NO, quando: (_c, n) => linksDoNo(n).some((l) => l.tipo === "board"), executar: (c, n) => c.app.abrirUrl(linksDoNo(n).find((l) => l.tipo === "board").url) },
  { id: "no.link", grupo: "no", alvos: NO, quando: (_c, n) => linksDoNo(n).some((l) => l.tipo === "link"), executar: (c, n) => c.app.abrirUrl(linksDoNo(n).find((l) => l.tipo === "link").url) },
  { id: "no.mapaMarca", grupo: "no", alvos: NO, quando: (c, n) => { const m = marcaDe(c, slugDoNo(n)); return !!m && !m.semMapa && m.slug !== c.slug; }, executar: (c, n) => c.app.abrirMapa(slugDoNo(n)) },
  // ---- colaborar (ui/colaborar.mjs): mudam só a nota do item, nunca a origem ----
  { id: "no.renomear", nota: true, grupo: "no", alvos: NO, permissao: "capturar", executar: (c, n) => c.app.colab("renomear", n) },
  { id: "no.comentar", nota: true, grupo: "no", alvos: NO, quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => c.app.colab("comentar", n) },
  { id: "no.marcar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", executar: (c, n) => c.app.colab("marcar", n) },
  { id: "no.grifar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => { c.app.abrirNo(n); requestAnimationFrame(() => document.querySelector("#pColab .grifoCx > button")?.click()); } },
  { id: "no.compartilhar", nota: true, grupo: "no", alvos: NO, quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => c.app.colab("compartilhar", n) },
  { id: "no.ocultar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", quando: (_c, n) => !n.raiz && !n.raizMarca && n.id !== "agencia", executar: (c, n) => c.app.colab("ocultar", n) },
  { id: "notas.mencoes", nota: true, grupo: "acoes", quando: (c) => (c.app.mencoes?.() || []).length > 0,
    expandir: (c) => (c.app.mencoes?.() || []).slice(0, 30).map((m) => { const n = c.nos.find((x) => (x.nota?.chave || "") === m.chave); return { arg: m.chave, rotulo: c.t("acao.notas.mencao", { x: m.autor?.nome || "?", y: n?.titulo || m.chave }), sub: m.texto.slice(0, 80), no: n }; }),
    executar: (c, _n, k) => { const n = c.nos.find((x) => x.nota?.chave === k); if (n) c.app.colab("comentar", n); } },
  { id: "notas.marcados", nota: true, grupo: "acoes", quando: (c) => c.nos.some((n) => n.nota?.marcado),
    expandir: (c) => c.nos.filter((n) => n.nota?.marcado).map((n) => ({ arg: n.id, rotulo: c.t("acao.notas.marcado", { x: n.titulo }), no: n })),
    executar: (c, _n, id) => c.app.irPara(id) },
  { id: "notas.ocultos", nota: true, grupo: "acoes", permissao: "capturar", quando: (c) => (c.app.ocultos?.() || []).length > 0,
    expandir: (c) => (c.app.ocultos?.() || []).map((o) => ({ arg: `${o.chave}|${o.id}`, rotulo: c.t("acao.notas.restaurar", { x: o.titulo }) })),
    executar: (c, _n, v) => { const [k, id] = v.split("|"); c.app.colab("restaurar", k, id); } },
  { id: "no.soltar", grupo: "no", alvos: ["grafo"], quando: (c, n) => c.app.fixado(n.id), executar: (c, n) => c.app.soltar(n) },
];

const global = (a) => (a.alvos ?? ["global"]).includes("global");
const liberada = (a, c, no, onde) => permitida(a, c) && (!a.quando || a.quando(c, no, onde));

/** Linhas da paleta: ações globais (e as expandidas), depois um nó por linha. `chave` é o que fica nos recentes. */
export function itensDaPaleta(c) {
  const itens = [];
  const GRUPO = (g) => (g === "ir" || g === "marcas" ? g : "acoes"); // a paleta tem 4 grupos: nós, ir pra, ações, marcas
  for (const a of ACOES) {
    if (!global(a) || a.paleta === false || !liberada(a, c, null, null)) continue;
    if (a.expandir) for (const x of a.expandir(c)) itens.push({ chave: `acao:${a.id}:${x.arg}`, grupo: GRUPO(a.grupo), rotulo: x.rotulo, sub: x.sub, no: x.no, haystack: x.rotulo, executar: () => a.executar(c, null, x.arg) });
    else if (a.executar) { const rotulo = c.t(`acao.${a.id}`); itens.push({ chave: `acao:${a.id}`, grupo: GRUPO(a.grupo), rotulo, haystack: rotulo, executar: () => a.executar(c, null) }); }
  }
  for (const n of c.nos) {
    if (!n.titulo) continue;
    const tipo = c.rotuloTipo(n), marca = n.marcaNome && !n.raizMarca ? n.marcaNome : "";
    itens.push({ chave: `no:${n.id}`, grupo: "nos", rotulo: n.titulo, sub: [tipo, marca].filter(Boolean).join(" · "), no: n, haystack: `${n.titulo} ${marca} ${tipo} ${n.id}`, executar: () => c.app.irPara(n.id) });
  }
  return itens;
}

/** Linhas do menu de contexto de um nó/marca em `onde`: só o que esta pessoa pode e o que faz sentido ali. */
export function acoesDoAlvo(c, no, onde) {
  return ACOES.filter((a) => (a.alvos || []).includes(onde) && a.executar && liberada(a, c, no, onde))
    .map((a) => ({ id: a.id, rotulo: c.t(`acao.${a.id}`), executar: () => a.executar(c, no) }));
}

// ---- atalhos: a ajuda do ? e a ligação do teclado nascem do mesmo registro ----
const NOME_TECLA = { Shift: ["⇧", "Shift"], Alt: ["⌥", "Alt"], Control: ["⌃", "Ctrl"], Meta: ["⌘", "Ctrl"], $mod: ["⌘", "Ctrl"] };
/** "$mod+k" → ["Ctrl", "K"] (ou ["⌘", "K"] no Mac). `[Shift]+?` (Shift opcional) vira só "?". */
export function teclasDe(atalho, mac = false) {
  return atalho.split(/(?<=\w|\])\+/).filter((p) => !/^\[.*\]$/.test(p)).map((p) => (NOME_TECLA[p] ? NOME_TECLA[p][mac ? 0 : 1] : p.length === 1 ? p.toUpperCase() : p));
}
/** [{ id, grupo, rotulo, teclas: [[...], [...]] }] de tudo que tem tecla e está disponível pra esta pessoa. */
export function listaAtalhos(c) {
  return ACOES.filter((a) => (a.atalhos?.length || a.mostrar) && global(a) && permitida(a, c))
    .map((a) => ({ id: a.id, grupo: a.grupo, rotulo: c.t(`acao.${a.id}`), teclas: a.mostrar || a.atalhos.map((s) => teclasDe(s, c.mac)) }));
}
/** O mapa { "$mod+k": id, … } que o tinykeys liga: só o que não é nativo. */
export const atalhosParaLigar = () => ACOES.filter((a) => a.atalhos?.length && !a.nativo).flatMap((a) => a.atalhos.map((s) => [s, a.id]));

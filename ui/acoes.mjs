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
  // Ctrl+Z dentro de um campo é o desfazer do texto (o navegador): `campo: false` = este atalho não vale lá
  { id: "historico.desfazer", grupo: "geral", atalhos: ["$mod+z"], campo: false, executar: (c) => c.app.desfazer() },
  { id: "historico.refazer", grupo: "geral", atalhos: ["$mod+Shift+z", "$mod+y"], campo: false, executar: (c) => c.app.refazer() },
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
  { id: "no.marcar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", rotulo: (c, n) => c.t(n.nota?.marcado ? "acao.no.desfavoritar" : "acao.no.marcar"), icone: (n) => (n.nota?.marcado ? "star-fill" : "star"), executar: (c, n) => c.app.colab("marcar", n) },
  { id: "no.grifar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => { c.app.abrirNo(n); requestAnimationFrame(() => document.querySelector("#pColab .grifoCx > button")?.click()); } },
  { id: "no.compartilhar", nota: true, grupo: "no", alvos: NO, quando: (c, n) => c.app.noNoMapa(n.id), executar: (c, n) => c.app.colab("compartilhar", n) },
  { id: "no.ocultar", nota: true, grupo: "no", alvos: NO, permissao: "capturar", quando: (c, n) => !n.raiz && n.id !== "agencia" && (!n.raizMarca || !!c.agencia), // na agência, arquivar o selo leva a marca inteira
    rotulo: (c, n) => c.t(n.raizMarca ? "acao.no.arquivarMarca" : "acao.no.ocultar"), executar: (c, n) => c.app.colab("ocultar", n) },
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
  // ---- botão direito no fundo do mapa: o que vale pro mapa inteiro ----
  { id: "fundo.buscar", grupo: "mapa", alvos: ["fundo"], paleta: false, executar: (c) => c.app.abrirPaleta() },
  { id: "fundo.mostrarTudo", grupo: "mapa", alvos: ["fundo"], paleta: false, executar: (c) => c.app.mostrarTudo() },
  { id: "notas.verFavoritos", nota: true, grupo: "mapa", alvos: ["fundo"], paleta: false, quando: (c) => c.nos.some((n) => n.nota?.marcado), executar: (c) => c.app.abrirPaleta(c.t("acao.notas.marcado", { x: "" }).trim()) },
  { id: "notas.verOcultos", nota: true, grupo: "mapa", alvos: ["fundo"], paleta: false, permissao: "capturar", quando: (c) => (c.app.ocultos?.() || []).length > 0, executar: (c) => c.app.abrirPaleta(c.t("acao.notas.restaurar", { x: "" }).trim()) },
  // ---- segundo cérebro: nota nova nasce aberta no editor; do menu de um item, já nasce ligada a ele ----
  { id: "notas.nova", nota: true, grupo: "mapa", alvos: ["global", "fundo"], permissao: "capturar", executar: (c) => c.app.novaNota({ sub: "ideia" }) },
  { id: "notas.hoje", nota: true, grupo: "mapa", alvos: ["global", "fundo"], permissao: "capturar", executar: (c) => c.app.novaNota({ sub: "diario" }) },
  { id: "no.novaNota", nota: true, grupo: "item", alvos: ["grafo"], permissao: "capturar", quando: (c, n) => !!n?.id, executar: (c, n) => c.app.novaNota({ sub: "ideia", liga: n.id }) },
  { id: "vista.reorganizar", grupo: "mapa", alvos: ["global", "fundo"], atalhos: ["Shift+R"], mostrar: [["Shift", "R"]], quando: (c) => c.noGrafo, executar: (c) => c.app.reorganizar() },
  { id: "vista.fisica", grupo: "mapa", alvos: ["global", "fundo"], quando: (c) => c.noGrafo, executar: (c) => c.app.fisica() },
  { id: "vista.espacar", grupo: "mapa", alvos: ["global", "fundo"], atalhos: ["]"], mostrar: [["]"]], quando: (c) => c.noGrafo, executar: (c) => c.app.espacar(1.25) },
  { id: "vista.juntar", grupo: "mapa", alvos: ["global", "fundo"], atalhos: ["["], mostrar: [["["]], quando: (c) => c.noGrafo, executar: (c) => c.app.espacar(0.8) },
  { id: "notas.lerImagens", nota: true, grupo: "acoes", alvos: ["global", "fundo"], permissao: "capturar", quando: (c) => c.nos.some((n) => n.img), executar: (c) => c.app.lerImagens() },
  { id: "fundo.soltarTodos", grupo: "mapa", alvos: ["fundo"], paleta: false, quando: (c) => c.noGrafo && c.app.temFixos(), executar: (c) => c.app.soltarTodos() },
];

const global = (a) => (a.alvos ?? ["global"]).includes("global");
const liberada = (a, c, no, onde) => permitida(a, c) && (!a.quando || a.quando(c, no, onde));

/** O que o item diz além do nome: texto, o quê, porquê, e o que a leitura da imagem achou (descrição e tags de estilo, clima…). */
export const textoExtra = (n) => [n.oque, n.texto, n.porque, n.imgDescricao, ...Object.values(n.imgTags || {}).flat()].filter((x) => typeof x === "string" && x).join(" · ");

/** Linhas da paleta: ações globais (e as expandidas), depois um nó por linha. `chave` é o que fica nos recentes. */
export function itensDaPaleta(c) {
  const itens = [];
  const GRUPO = (g) => (g === "ir" || g === "marcas" ? g : "acoes"); // a paleta tem 4 grupos: nós, ir pra, ações, marcas
  for (const a of ACOES) {
    if (!global(a) || a.paleta === false || !liberada(a, c, null, null)) continue;
    if (a.expandir) for (const x of a.expandir(c)) itens.push({ chave: `acao:${a.id}:${x.arg}`, grupo: GRUPO(a.grupo), rotulo: x.rotulo, sub: x.sub, no: x.no, haystack: x.rotulo, executar: () => a.executar(c, null, x.arg) });
    else if (a.executar) { const rotulo = c.t(`acao.${a.id}`); itens.push({ chave: `acao:${a.id}`, grupo: GRUPO(a.grupo), rotulo, haystack: rotulo, executar: () => a.executar(c, null) }); }
  }
  // conceito da marca (voz, arquétipo, conceito: os elementos dela) entra na busca da própria marca: "acolhedor" acha a Comunicart
  const daMarca = new Map();
  for (const n of c.nos) if (n.tipo === "elemento" && n.marca && !n.raizMarca) { const x = textoExtra(n); if (x) daMarca.set(n.marca, [daMarca.get(n.marca), x].filter(Boolean).join(" · ")); }
  for (const n of c.nos) {
    if (!n.titulo) continue;
    const tipo = c.rotuloTipo(n), marca = n.marcaNome && !n.raizMarca ? n.marcaNome : "";
    const extra = [textoExtra(n), n.raizMarca ? daMarca.get(n.marca) : ""].filter(Boolean).join(" · ");
    itens.push({ chave: `no:${n.id}`, grupo: "nos", rotulo: n.titulo, sub: [tipo, marca].filter(Boolean).join(" · "), extra, no: n, haystack: `${n.titulo} ${marca} ${tipo} ${n.id} ${extra}`, executar: () => c.app.irPara(n.id) });
  }
  return itens;
}

/** Linhas do menu de contexto de um nó/marca em `onde`: só o que esta pessoa pode e o que faz sentido ali. */
// Seções do menu, nesta ordem: ir (abrir, focar, mapa), fora (Linear, board, link, copiar, compartilhar), mexer (nome, ícone, favorito, grifo,
// comentário), filtrar, e por último o que tira o item de vista. Ícone discreto por linha (Phosphor regular), o rótulo continua mandando.
const SECAO = { "no.abrir": 0, "no.focar": 0, "no.mapaMarca": 0, "no.linear": 1, "no.board": 1, "no.link": 1, "no.copiarLink": 1, "no.compartilhar": 1,
  "no.renomear": 2, "no.icone": 2, "no.marcar": 2, "no.grifar": 2, "no.comentar": 2, "no.filtrarMarca": 3, "no.filtrarEstado": 3, "no.soltar": 4, "no.ocultar": 4, "fundo.buscar": 0, "fundo.mostrarTudo": 0, "notas.verFavoritos": 1, "notas.verOcultos": 1, "fundo.soltarTodos": 2, "vista.reorganizar": 2, "vista.fisica": 2, "vista.espacar": 2, "vista.juntar": 2, "notas.lerImagens": 2, "notas.nova": 0, "notas.hoje": 0, "no.novaNota": 2 };
const ICONE = { "no.abrir": "arrow-square-out", "no.focar": "crosshair", "no.mapaMarca": "graph", "no.linear": "kanban", "no.board": "squares-four",
  "no.link": "link-simple", "no.copiarLink": "link", "no.compartilhar": "share-network", "no.renomear": "pencil-simple", "no.icone": "shapes",
  "no.grifar": "highlighter", "no.comentar": "chat-circle", "no.filtrarMarca": "funnel-simple", "no.filtrarEstado": "funnel-simple",
  "no.soltar": "push-pin-slash", "no.ocultar": "archive", "fundo.buscar": "magnifying-glass", "fundo.mostrarTudo": "arrows-out", "notas.verFavoritos": "star",
  "notas.verOcultos": "eye", "fundo.soltarTodos": "push-pin-slash", "vista.reorganizar": "shuffle", "vista.fisica": "ph:sliders-horizontal", "vista.espacar": "arrows-out-cardinal", "vista.juntar": "arrows-in-cardinal", "notas.lerImagens": "sparkle", "notas.nova": "note-pencil", "notas.hoje": "calendar-dots", "no.novaNota": "note-pencil" };
export function acoesDoAlvo(c, no, onde) {
  return ACOES.filter((a) => (a.alvos || []).includes(onde) && a.executar && liberada(a, c, no, onde))
    .map((a, i) => ({ id: a.id, secao: SECAO[a.id] ?? 2, ordem: i, icone: (typeof a.icone === "function" ? a.icone(no) : a.icone) || ICONE[a.id] || null,
      perigo: a.id === "no.ocultar", rotulo: a.rotulo ? a.rotulo(c, no) : c.t(`acao.${a.id}`), executar: () => a.executar(c, no) }))
    .sort((x, y) => x.secao - y.secao || x.ordem - y.ordem);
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

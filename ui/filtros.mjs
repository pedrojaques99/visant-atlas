// Um modelo de filtro só, puro (sem DOM): o mapa, a legenda, o dock rápido e as Demandas leem e escrevem os mesmos valores.
// Dimensões combináveis: marca, estado, tipo, resp, prazo + texto livre (q). Dentro de uma dimensão vale OU; entre dimensões, E.
// Tudo que vem da URL é hostil: ler() só deixa passar valor que existe no universo conhecido (lista branca).

export const DIMS = ["marca", "estado", "tipo", "resp", "prazo"];
export const PRAZOS = ["atrasadas", "hoje", "semana", "sem"];
export const AGRUPAR = ["marca", "estado", "resp", "prazo", "nenhum"];
export const ORDENAR = ["prazo", "titulo", "marca", "estado"];
export const VISTA_PADRAO = { agrupar: "marca", ordenar: "prazo" };
const QMAX = 80;

export const vazio = () => ({ marca: [], estado: [], tipo: [], resp: [], prazo: [], q: "" });
export const ativo = (f) => DIMS.some((d) => f[d].length) || !!f.q;
/** Quantas dimensões estão filtrando (o contador do menu conta grupos, não opções). */
export const nAtivos = (f) => DIMS.filter((d) => f[d].length).length + (f.q ? 1 : 0);

/** Minúsculas e sem acento: "Aprovação" casa com "aprovacao". */
export const dobra = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const limpaQ = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, QMAX);

/** Normaliza um filtro parcial: só dimensões conhecidas, valores como texto, sem repetição, q limpo. */
export function normalizar(p = {}) {
  const f = vazio();
  for (const d of DIMS) {
    const v = p[d] == null ? [] : Array.isArray(p[d]) ? p[d] : [p[d]];
    f[d] = [...new Set(v.filter((x) => typeof x === "string" && x && x.length <= 120))];
  }
  f.q = limpaQ(p.q);
  return f;
}
export const mesclar = (f, parcial) => normalizar({ ...f, ...parcial });
export const alternar = (f, dim, valor) => mesclar(f, { [dim]: f[dim].includes(valor) ? f[dim].filter((x) => x !== valor) : [...f[dim], valor] });
export const igual = (a, b) => DIMS.every((d) => a[d].length === b[d].length && a[d].every((v, i) => v === b[d][i])) && a.q === b.q;

// ---------- o que cada nó "tem" em cada dimensão ----------
const dia = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");
const soma = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Faixa de prazo de uma tarefa: atrasadas, hoje, semana (hoje até +6 dias; hoje também conta), sem prazo. */
export function faixasDe(n, hoje) {
  if (n.tipo !== "tarefa") return [];
  const p = dia(n.prazo), f = [];
  if (!p) return ["sem"];
  if (n.atrasada) f.push("atrasadas");
  if (p === hoje) f.push("hoje");
  if (p >= hoje && p <= soma(hoje, 6)) f.push("semana");
  return f;
}
/** ctx opcional: { hoje, tipoDe(n), estadosDe(n), marcasDe(n), isento(n, dim), esqueleto(n), tipoPadrao: Set, semQ } troca o que o app sabe melhor (selos, pessoas, lições). */
const VALORES = {
  marca: (n, c) => (c.marcasDe ? c.marcasDe(n) : n.marca ? [n.marca] : []),
  estado: (n, c) => (c.estadosDe ? c.estadosDe(n) : n.tipo === "tarefa" && n.estado ? [n.estado] : []),
  tipo: (n, c) => (c.tipoDe ? c.tipoDe(n) : n.tipo ? [n.tipo] : []),
  resp: (n) => (n.tipo === "tarefa" && n.resp ? [n.resp] : []),
  prazo: (n, c) => faixasDe(n, c.hoje),
};
export const valoresDe = (n, dim, ctx = {}) => VALORES[dim](n, ctx);
const _texto = new WeakMap(); // normalizar o texto inteiro a cada tecla e a cada palavra custa caro: uma vez por nó
export const textoDe = (n) => { let v = _texto.get(n); if (v === undefined) _texto.set(n, (v = dobra(`${n.titulo || ""} ${n.id || ""} ${n.oque || ""} ${n.texto || ""} ${n.porque || ""} ${n.marcaNome || ""} ${n.respNome || ""} ${n.imgDescricao || ""} ${Object.values(n.imgTags || {}).flat().join(" ")}`))); return v; };
export const casaTexto = (n, q) => !q || dobra(q).split(" ").every((w) => textoDe(n).includes(w));

/** Uma dimensão só. Tipo vazio vale o padrão do mapa (ctx.tipoPadrao: na agência nascem ligados só alguns tipos). */
export function passaDim(n, f, ctx, dim) {
  const sel = f[dim], tem = sel.length ? (v) => sel.includes(v) : dim === "tipo" && ctx.tipoPadrao ? (v) => ctx.tipoPadrao.has(v) : null;
  if (!tem || ctx.isento?.(n, dim)) return true;
  return valoresDe(n, dim, ctx).some(tem);
}
/** O nó passa? `ignorar` (dimensão, "q" ou lista) tira da conta: é o que faz a contagem facetada. ctx.semQ: o texto só destaca (grafo), não filtra. */
export function passa(n, f, ctx = {}, ignorar = []) {
  const ig = typeof ignorar === "string" ? [ignorar] : ignorar;
  for (const d of DIMS) if (!ig.includes(d) && !passaDim(n, f, ctx, d)) return false;
  return ig.includes("q") || !!ctx.semQ || casaTexto(n, f.q);
}
export const aplicar = (nos, f, ctx = {}) => nos.filter((n) => passa(n, f, ctx));

/**
 * Contagem facetada: pra cada opção, quantos nós sobram SE você a escolhesse, dadas as OUTRAS dimensões ativas.
 * Assim um chip nunca promete resultado: ou mostra 0, ou tem o que mostrar. Opções escolhidas e sem nó seguem na lista, com 0.
 * Devolve { dim: [{ valor, n }] } na ordem em que os valores aparecem (o app ordena e rotula).
 */
export function contagens(nos, f, ctx = {}) {
  const out = {};
  for (const d of DIMS) {
    const mapa = new Map();
    for (const n of nos) {
      if (d !== "tipo" && ctx.esqueleto?.(n)) continue; // raiz, marca e projeto sempre ficam no mapa: não contam como resultado
      const vs = valoresDe(n, d, ctx);
      if (!vs.length) continue;
      const ok = passa(n, f, ctx, d);
      for (const v of vs) mapa.set(v, (mapa.get(v) || 0) + (ok ? 1 : 0));
    }
    for (const v of f[d]) if (!mapa.has(v)) mapa.set(v, 0);
    out[d] = [...mapa].map(([valor, n]) => ({ valor, n }));
  }
  return out;
}
/** Quantos nós passariam com este filtro (os chips de Demandas contam o que cada preset daria). */
export const quantos = (nos, f, ctx = {}) => nos.reduce((s, n) => s + (passa(n, f, ctx) ? 1 : 0), 0);

// ---------- URL ----------
// Vírgula separa valores; "~" escapa (a vírgula e o próprio "~" dentro de um valor), então nada se perde na ida e volta.
const esc = (v) => v.replaceAll("~", "~~").replaceAll(",", "~c");
const desesc = (v) => v.replace(/~(~|c)/g, (_, c) => (c === "c" ? "," : "~"));
const lista = (s) => (s ? s.split(",").map(desesc).filter(Boolean) : []);
const CHAVES = { marca: "marca", estado: "estado", tipo: "tipo", resp: "resp", prazo: "prazo", q: "q" };

/** Escreve filtro + vista (agrupar/ordenar) em `u` (URLSearchParams). Só o que foge do padrão vai pra URL. */
export function serializar(f, vista = VISTA_PADRAO, u = new URLSearchParams()) {
  for (const k of [...Object.values(CHAVES), "agrupar", "ordenar"]) u.delete(k);
  for (const d of DIMS) if (f[d].length) u.set(CHAVES[d], f[d].map(esc).join(","));
  if (f.q) u.set("q", f.q);
  if (vista.agrupar && vista.agrupar !== VISTA_PADRAO.agrupar) u.set("agrupar", vista.agrupar);
  if (vista.ordenar && vista.ordenar !== VISTA_PADRAO.ordenar) u.set("ordenar", vista.ordenar);
  return u;
}
/**
 * Lê da URL. `universo` = { marca, estado, tipo, resp } com os valores que existem (array ou Set): o que não está lá cai.
 * prazo, agrupar e ordenar têm lista fixa. Nada aqui chega a HTML: só seleciona entre opções conhecidas.
 */
export function ler(busca, universo = {}) {
  const u = busca instanceof URLSearchParams ? busca : new URLSearchParams(busca);
  const f = vazio();
  for (const d of DIMS) {
    const ok = d === "prazo" ? new Set(PRAZOS) : new Set(universo[d] || []);
    f[d] = [...new Set(lista(u.get(CHAVES[d]) || "").filter((v) => ok.has(v)))];
  }
  f.q = limpaQ(u.get("q"));
  const a = u.get("agrupar"), o = u.get("ordenar");
  return { filtros: f, vista: { agrupar: AGRUPAR.includes(a) ? a : VISTA_PADRAO.agrupar, ordenar: ORDENAR.includes(o) ? o : VISTA_PADRAO.ordenar } };
}

// ---------- agrupar e ordenar (Demandas) ----------
const ORDEM_ESTADO = ["Em aprovação", "Em progresso", "Agendado", "Stand-by"];
const ORDEM_PRAZO = ["atrasadas", "hoje", "semana", "depois", "sem"];
const idxEstado = (e) => { const i = ORDEM_ESTADO.indexOf(e); return i < 0 ? ORDEM_ESTADO.length : i; };
/** A faixa em que a tarefa cai ao agrupar por prazo (uma só, a mais urgente). */
export const faixaUnica = (n, hoje) => { const f = faixasDe(n, hoje); return f.includes("atrasadas") ? "atrasadas" : f.includes("hoje") ? "hoje" : f.includes("semana") ? "semana" : f.includes("sem") ? "sem" : "depois"; };
const chaveGrupo = { marca: (n) => n.marca || "_", estado: (n) => n.estado || "_", resp: (n) => n.resp || "_", prazo: (n, h) => faixaUnica(n, h), nenhum: () => "_" };

export function ordenar(nos, por, { hoje, nomeMarca = (s) => s, loc } = {}) {
  const cmp = (a, b) => String(a).localeCompare(String(b), loc);
  const prazo = (a, b) => cmp(dia(a.prazo) || "9999-99-99", dia(b.prazo) || "9999-99-99");
  const base = {
    prazo: (a, b) => (b.atrasada ? 1 : 0) - (a.atrasada ? 1 : 0) || prazo(a, b),
    titulo: (a, b) => cmp(a.titulo, b.titulo),
    marca: (a, b) => cmp(nomeMarca(a.marca || ""), nomeMarca(b.marca || "")) || prazo(a, b),
    estado: (a, b) => idxEstado(a.estado) - idxEstado(b.estado) || prazo(a, b),
  }[ORDENAR.includes(por) ? por : "prazo"];
  return [...nos].sort((a, b) => base(a, b) || cmp(a.titulo, b.titulo));
}
/** Grupos [{ chave, nos }] já ordenados: dentro, pela ordem pedida; entre eles, pelo que faz sentido da dimensão. */
export function agrupar(nos, por, opts = {}) {
  por = AGRUPAR.includes(por) ? por : VISTA_PADRAO.agrupar;
  const itens = ordenar(nos, opts.ordenar, opts), g = new Map();
  for (const n of itens) { const k = chaveGrupo[por](n, opts.hoje); (g.get(k) || g.set(k, []).get(k)).push(n); }
  const atr = (l) => l.filter((n) => n.atrasada).length, cmp = (a, b) => String(a).localeCompare(String(b), opts.loc);
  const ordem = {
    marca: (a, b) => atr(b[1]) - atr(a[1]) || b[1].length - a[1].length || cmp(a[0], b[0]),
    resp: (a, b) => (a[0] === "_") - (b[0] === "_") || b[1].length - a[1].length || cmp(a[0], b[0]),
    estado: (a, b) => idxEstado(a[0]) - idxEstado(b[0]) || cmp(a[0], b[0]),
    prazo: (a, b) => ORDEM_PRAZO.indexOf(a[0]) - ORDEM_PRAZO.indexOf(b[0]),
    nenhum: () => 0,
  }[por];
  return [...g].sort(ordem).map(([chave, nos]) => ({ chave, nos }));
}

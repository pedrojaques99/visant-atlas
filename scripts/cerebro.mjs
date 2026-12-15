// Segundo cérebro: notas em Markdown, uma pasta por projeto (workspace/notas/<slug>/*.md).
// O formato é o aberto que o Obsidian também lê: cabeçalho YAML + corpo + [[ligações]]. O Atlas não depende de app nenhum
// e não entende plugin: lê o cabeçalho, o corpo e as ligações; o resto fica intocado no arquivo.
// Não intrusivo: o que é só do Atlas vai no cabeçalho com prefixo atlas_ (atlas_tipo, atlas_liga); `tags` é a chave comum.
// O arquivo é a fonte; o que o mapa mostra é derivado dele a cada leitura.
import { readFileSync, writeFileSync, existsSync, readdirSync, renameSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";

export const SUBTIPOS = ["ideia", "conceito", "citacao", "fonte", "diario", "checklist"];
const MAX_CORPO = 200_000; // ~ um capítulo; o livro inteiro mora no PDF, não na nota
const LIXEIRA = ".lixeira";

export const pastaNotas = (raiz, slug) => join(raiz, "notas", slug);

/** Nome de arquivo a partir do título: o que o Obsidian mostra como título é o nome do arquivo. */
export function nomeArquivo(titulo) {
  const n = String(titulo || "").normalize("NFC").replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90).replace(/^\.+/, "");
  return n || "Sem título";
}
const arquivoValido = (a) => typeof a === "string" && a.endsWith(".md") && !/[\\/]|^\./.test(a) && a.length < 120;

/** Separa cabeçalho e corpo. Cabeçalho quebrado não derruba a nota: vira corpo, como o Obsidian faz. */
export function separar(texto) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(texto);
  if (!m) return { cab: {}, corpo: texto };
  try { const cab = parse(m[1]); return { cab: cab && typeof cab === "object" && !Array.isArray(cab) ? cab : {}, corpo: texto.slice(m[0].length) }; }
  catch { return { cab: {}, corpo: texto }; }
}
export function juntar(cab, corpo) {
  const limpo = Object.fromEntries(Object.entries(cab).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length)));
  return (Object.keys(limpo).length ? `---\n${stringify(limpo).trimEnd()}\n---\n` : "") + corpo;
}

const lista = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map(String).filter(Boolean);
/** [[Alvo]], [[Alvo|apelido]], [[Alvo#seção]]: o alvo é o nome da nota. */
export const ligacoesDe = (corpo) => [...new Set([...String(corpo).matchAll(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)].map((m) => m[1].trim()))];

/** O tipo vem do atlas_tipo; sem ele, tenta ler o jeito comum (diário pelo nome de data, checklist pelas caixas). */
function subtipoDe(cab, corpo, titulo) {
  if (SUBTIPOS.includes(cab.atlas_tipo)) return cab.atlas_tipo;
  if (/^\d{4}-\d{2}-\d{2}$/.test(titulo)) return "diario";
  if (cab.autor || cab.author || cab.isbn) return "fonte";
  if (/^>\s/m.test(corpo) && corpo.trim().startsWith(">")) return "citacao";
  if ((corpo.match(/^\s*- \[[ xX]\]/gm) || []).length >= 2) return "checklist";
  return "ideia";
}

export function lerNota(pasta, arquivo) {
  const texto = readFileSync(join(pasta, arquivo), "utf8");
  const { cab, corpo } = separar(texto);
  const titulo = arquivo.slice(0, -3);
  const caixas = [...corpo.matchAll(/^\s*- \[([ xX])\]/gm)];
  return {
    arquivo, titulo, cab, corpo,
    sub: subtipoDe(cab, corpo, titulo),
    tags: lista(cab.tags).map((x) => x.replace(/^#/, "")),
    liga: lista(cab.atlas_liga),
    links: ligacoesDe(corpo),
    feitas: caixas.filter((c) => c[1] !== " ").length, caixas: caixas.length,
    em: statSync(join(pasta, arquivo)).mtime.toISOString().slice(0, 10),
  };
}

export function lerCerebro(pasta) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).filter(arquivoValido).sort().map((a) => { try { return lerNota(pasta, a); } catch { return null; } }).filter(Boolean);
}
/** Os arquivos que mudam o resultado (pro cache do mapa saber quando refazer). */
export const arquivosDoCerebro = (pasta) => existsSync(pasta) ? [pasta, ...readdirSync(pasta).filter(arquivoValido).map((a) => join(pasta, a))] : [pasta];

export const idNota = (arquivo) => `nota:${arquivo.slice(0, -3)}`;
const resumo = (corpo) => corpo.replace(/^#+\s.*$/gm, "").replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, a, b) => b || a).replace(/[*_>`#-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);

/** Põe as notas no mapa: um nó por nota, ligação por atlas_liga (com qualquer nó do mapa) e por [[nome]] (entre notas). */
export function aplicarCerebro(mapa, notas) {
  if (!notas.length) return mapa;
  const nos = [...mapa.nos], arestas = [...mapa.arestas];
  const ids = new Set(nos.map((n) => n.id));
  const porNome = new Map(notas.map((x) => [x.titulo.toLowerCase(), idNota(x.arquivo)]));
  for (const x of notas) {
    nos.push({
      id: idNota(x.arquivo), tipo: "nota", sub: x.sub, titulo: x.titulo, texto: resumo(x.corpo), corpo: x.corpo, arquivo: x.arquivo,
      tags: x.tags, quando: x.cab.data ? String(x.cab.data).slice(0, 10) : x.em,
      ...(x.cab.autor || x.cab.author ? { autor: String(x.cab.autor || x.cab.author) } : {}),
      ...(x.cab.ano ? { ano: String(x.cab.ano) } : {}),
      ...(x.cab.pagina ? { pagina: String(x.cab.pagina) } : {}),
      ...(/^\/midia\/[^?#]+$/.test(String(x.cab.imagem || "")) && !String(x.cab.imagem).includes("..") ? { img: String(x.cab.imagem) } : {}), // imagem solta no mapa
      ...(x.caixas ? { caixas: x.caixas, feitas: x.feitas } : {}),
    });
  }
  const visto = new Set();
  const ligar = (de, para, tipo) => { const k = `${de}>${para}`; if (de === para || visto.has(k) || visto.has(`${para}>${de}`)) return; visto.add(k); arestas.push({ de, para, tipo }); };
  for (const x of notas) {
    const de = idNota(x.arquivo);
    for (const alvo of x.liga) if (ids.has(alvo)) ligar(de, alvo, x.sub === "citacao" ? "cita" : "anota");
    for (const nome of x.links) { const para = porNome.get(nome.toLowerCase()); if (para) ligar(de, para, x.sub === "citacao" ? "cita" : "menciona"); }
  }
  // nota solta (sem ligação nenhuma) se prende à raiz do mapa: não sai flutuando pra longe da marca
  const raiz = nos.find((n) => n.raiz)?.id, ligadas = new Set(arestas.flatMap((a) => [a.de, a.para]));
  if (raiz) for (const x of notas) if (!ligadas.has(idNota(x.arquivo))) arestas.push({ de: idNota(x.arquivo), para: raiz, tipo: "anota" });
  return { ...mapa, nos, arestas };
}

/** Cria ou atualiza. Atualizar preserva o cabeçalho que não é do Atlas (o que o Obsidian ou a pessoa escreveu). */
export function gravarNota(pasta, { arquivo, titulo, corpo, sub, liga, tags, autor, ano, pagina, imagem } = {}) {
  if (corpo != null && String(corpo).length > MAX_CORPO) throw Object.assign(new Error("Nota grande demais."), { status: 413 });
  mkdirSync(pasta, { recursive: true });
  let atual = { cab: {}, corpo: "" }, nome = arquivo;
  if (arquivo) {
    if (!arquivoValido(arquivo) || !existsSync(join(pasta, arquivo))) throw Object.assign(new Error("Nota não existe."), { status: 404 });
    atual = separar(readFileSync(join(pasta, arquivo), "utf8"));
  }
  const cab = { ...atual.cab };
  if (sub !== undefined) cab.atlas_tipo = SUBTIPOS.includes(sub) ? sub : undefined;
  if (liga !== undefined) cab.atlas_liga = lista(liga);
  if (tags !== undefined) cab.tags = lista(tags).map((x) => x.replace(/^#/, "").trim()).filter(Boolean);
  for (const [k, v] of Object.entries({ autor, ano, pagina })) if (v !== undefined) cab[k] = v === "" ? undefined : String(v);
  if (imagem !== undefined) cab.imagem = /^\/midia\/[^?#]+$/.test(String(imagem)) && !String(imagem).includes("..") ? String(imagem) : undefined;
  if (!arquivo && !cab.data) cab.data = new Date().toISOString().slice(0, 10);
  const texto = juntar(cab, corpo != null ? String(corpo) : atual.corpo);
  // renomear = trocar o título; não sobrescreve outra nota com o mesmo nome
  const quer = titulo != null ? `${nomeArquivo(titulo)}.md` : nome;
  if (!quer) throw Object.assign(new Error("Falta o título."), { status: 400 });
  let destino = quer;
  if (destino !== arquivo) { let i = 2; while (existsSync(join(pasta, destino))) destino = quer.replace(/\.md$/, ` ${i++}.md`); }
  writeFileSync(join(pasta, destino + ".tmp"), texto); renameSync(join(pasta, destino + ".tmp"), join(pasta, destino));
  if (arquivo && destino !== arquivo) apagarNota(pasta, arquivo); // renomeou: o arquivo do nome velho vai pra lixeira, não fica duplicado
  return lerNota(pasta, destino);
}

/** Apagar = mover pra .lixeira da pasta (dá pra recuperar no explorador de arquivos). */
export function apagarNota(pasta, arquivo) {
  if (!arquivoValido(arquivo) || !existsSync(join(pasta, arquivo))) throw Object.assign(new Error("Nota não existe."), { status: 404 });
  mkdirSync(join(pasta, LIXEIRA), { recursive: true });
  const lixo = `${Date.now()}-${arquivo}`;
  renameSync(join(pasta, arquivo), join(pasta, LIXEIRA, lixo));
  return lixo;
}

/** Desfazer o apagar: tira da .lixeira de volta pro nome original (ou "nome 2.md" se já existe outro). */
export function restaurarNota(pasta, lixo) {
  const m = typeof lixo === "string" && lixo.match(/^\d+-(.+)$/);
  if (!m || !arquivoValido(m[1]) || !existsSync(join(pasta, LIXEIRA, lixo))) throw Object.assign(new Error("Nada pra restaurar."), { status: 404 });
  let destino = m[1], i = 2;
  while (existsSync(join(pasta, destino))) destino = m[1].replace(/\.md$/, ` ${i++}.md`);
  renameSync(join(pasta, LIXEIRA, lixo), join(pasta, destino));
  return lerNota(pasta, destino);
}

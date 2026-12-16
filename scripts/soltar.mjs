// Soltar um arquivo no mapa vira nota do segundo cérebro:
//   imagem → guardada na mídia da marca + nota de referência com a imagem (a paleta e as tags vêm da leitura de imagens);
//   PDF    → guardado na mídia + nota "fonte" (título, autor, ano, resumo, tags) + uma nota "citação" por trecho que vale guardar,
//            cada citação (título = o começo do trecho) ligada à fonte por [[título]]. O texto sai do PDF aqui (unpdf, pdf.js); quem lê é o `perguntar`
//            (local: o Claude Code de quem usa; nuvem: a IA da Visant). Sem leitura, a fonte entra só com o começo do texto.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { ws } from "./lugar.mjs";
import { gravarNota, idNota } from "./cerebro.mjs";

export const IMAGENS = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const limpaNome = (s) => String(s).normalize("NFC").replace(/\.{2,}/g, ".").replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) || "arquivo";

/** Guarda o arquivo em midia/<pasta>/notas/ sem sobrescrever outro; devolve o caminho /midia/... */
export function guardar(pasta, nome, buf) {
  const ext = extname(nome).toLowerCase(), base = limpaNome(nome.slice(0, nome.length - ext.length));
  const dir = join(ws().midia, pasta, "notas"); mkdirSync(dir, { recursive: true });
  let f = `${base}${ext}`, i = 2;
  while (existsSync(join(dir, f))) { if (readFileSync(join(dir, f)).equals(buf)) break; f = `${base} ${i++}${ext}`; } // o mesmo arquivo de novo: reaproveita (o nó duplicado é pego pelo img)
  if (!existsSync(join(dir, f))) writeFileSync(join(dir, f), buf);
  return `/midia/${pasta}/notas/${f.split("/").map(encodeURIComponent).join("/")}`;
}

/** Texto e metadados do PDF. */
export async function lerPdf(buf) {
  const { getDocumentProxy, extractText, getMeta } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  try {
    const { totalPages, text } = await extractText(pdf); // uma string por página: a citação sabe a página
    const { info = {} } = await getMeta(pdf).catch(() => ({}));
    return { paginas: totalPages, texto: text, titulo: String(info.Title || "").trim(), autor: String(info.Author || "").trim() };
  } finally { await pdf.loadingTask.destroy(); }
}

export const SCHEMA_PDF = {
  type: "object", additionalProperties: false, required: ["titulo", "autor", "ano", "resumo", "tags", "citacoes"],
  properties: {
    titulo: { type: "string", description: "título da obra" },
    autor: { type: "string", description: "autor(es); vazio se não der pra saber" },
    ano: { type: "string", description: "ano de publicação; vazio se não der pra saber" },
    resumo: { type: "string", description: "3 a 5 frases, em português: do que trata e por que importa pra um estúdio de branding" },
    tags: { type: "array", items: { type: "string" }, description: "3 a 6 temas, palavras curtas e minúsculas" },
    citacoes: {
      type: "array", description: "até 8 trechos que valem guardar, copiados do texto sem mudar uma palavra",
      items: { type: "object", additionalProperties: false, required: ["texto", "pagina"], properties: { texto: { type: "string" }, pagina: { type: "integer" } } },
    },
  },
};

const MAX_TEXTO = 60000; // o que vai pra leitura: o começo do livro (sumário, introdução, primeiros capítulos) cabe aqui
export function promptPdf(nome, pdf) {
  let texto = "", n = 0;
  for (const [i, pg] of pdf.texto.entries()) { const t = `\n[página ${i + 1}]\n${pg.trim()}`; if (n + t.length > MAX_TEXTO) break; texto += t; n += t.length; }
  return `Este é o texto de um PDF ("${nome}"${pdf.titulo ? `, título nos metadados: ${pdf.titulo}` : ""}${pdf.autor ? `, autor: ${pdf.autor}` : ""}, ${pdf.paginas} páginas). ` +
    `Faça a ficha de leitura pra um estúdio de branding. As citações são cópia exata de frases do texto, com a página marcada em [página N].\n${texto}`;
}

/**
 * Soltar no mapa. `perguntar({ prompt, schema })` devolve o JSON (ou lança { codigo }). Devolve { nos: [ids], erro? }.
 * `liga`: o nó em que o arquivo foi solto (a nota nasce ligada a ele).
 */
export async function soltar({ slug, pastaNotas, nome, buf, liga, perguntar }) {
  const ext = extname(nome).toLowerCase(), titulo = limpaNome(nome.slice(0, nome.length - ext.length));
  if (IMAGENS.includes(ext)) {
    const img = guardar(slug, nome, buf);
    const x = gravarNota(pastaNotas, { titulo, sub: "ideia", liga: liga ? [liga] : undefined, corpo: "", imagem: img });
    return { nos: [idNota(x.arquivo)], img };
  }
  if (ext !== ".pdf") throw Object.assign(new Error("Só PDF ou imagem (jpg, png, webp, gif)."), { status: 415 });
  const arquivo = guardar(slug, nome, buf), pdf = await lerPdf(buf);
  let ficha = null, erro;
  try { if (pdf.texto.join("").trim()) ficha = await perguntar({ prompt: promptPdf(nome, pdf), schema: SCHEMA_PDF }); else erro = "semTexto"; }
  catch (e) { erro = e.codigo || e.message; }
  const t = limpaNome(ficha?.titulo || pdf.titulo || titulo);
  const corpo = ficha?.resumo
    ? `${ficha.resumo.trim()}\n\n[PDF](${arquivo}) · ${pdf.paginas} páginas\n`
    : `[PDF](${arquivo}) · ${pdf.paginas} páginas\n\n${pdf.texto.join("\n").trim().slice(0, 1500)}\n`;
  const fonte = gravarNota(pastaNotas, { titulo: t, sub: "fonte", corpo, autor: ficha?.autor || pdf.autor || undefined, ano: ficha?.ano || undefined,
    tags: ficha?.tags?.slice(0, 6), liga: liga ? [liga] : undefined });
  const nos = [idNota(fonte.arquivo)], nomeFonte = fonte.arquivo.slice(0, -3);
  for (const c of (ficha?.citacoes || []).slice(0, 8)) {
    const texto = String(c.texto || "").trim(); if (texto.length < 12) continue;
    const x = gravarNota(pastaNotas, { titulo: texto.length > 60 ? `${texto.slice(0, 60).replace(/\s+\S*$/, "")}…` : texto.replace(/[.!?]$/, ""), sub: "citacao", pagina: c.pagina || undefined,
      corpo: `> ${texto.replace(/\n+/g, " ")}\n\n— [[${nomeFonte}]]${c.pagina ? `, p. ${c.pagina}` : ""}\n` });
    nos.push(idNota(x.arquivo));
  }
  return { nos, pdf: arquivo, ...(erro ? { erro } : {}) };
}

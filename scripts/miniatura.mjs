// Miniatura no servidor: o navegador recebe a imagem já no tamanho do nó (webp de 96/192/384 px), da mesma origem.
// Antes, cada imagem remota chegava inteira (às vezes 1-3 MB) e era reduzida no navegador, na thread do desenho.
// Cache em disco por workspace (.cache/mini, fora do zip) e um pedido por vez pra mesma miniatura.
import sharp from "sharp";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LADOS = [96, 192, 384];
const MAX_ORIGEM = 25e6; // imagem de origem maior que isso não vira miniatura
const andando = new Map();

/** Reduz para caber em lado×lado, sem aumentar, e grava webp. */
export const reduzir = (buf, lado) => sharp(buf, { failOn: "none" }).rotate().resize(lado, lado, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();

async function baixar(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!r.ok) throw Object.assign(new Error(`origem respondeu ${r.status}`), { status: 502 });
  if (!/^image\//.test(r.headers.get("content-type") || "")) throw Object.assign(new Error("origem não é imagem"), { status: 415 });
  if (+r.headers.get("content-length") > MAX_ORIGEM) throw Object.assign(new Error("origem grande demais"), { status: 413 });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_ORIGEM) throw Object.assign(new Error("origem grande demais"), { status: 413 });
  return buf;
}

/** Miniatura de `fonte` (URL https ou caminho de arquivo local) com `lado` px; `ler` dá os bytes da fonte. */
export function miniatura(raiz, fonte, lado, ler = () => (/^https:/.test(fonte) ? baixar(fonte) : readFileSync(fonte))) {
  const id = createHash("sha1").update(`${fonte}|${lado}`).digest("hex");
  const pasta = join(raiz, ".cache", "mini"), arq = join(pasta, id + ".webp");
  if (existsSync(arq)) return Promise.resolve(readFileSync(arq));
  if (andando.has(arq)) return andando.get(arq);
  const p = (async () => {
    const buf = await reduzir(await ler(), lado);
    mkdirSync(pasta, { recursive: true }); writeFileSync(arq + ".tmp", buf); renameSync(arq + ".tmp", arq);
    return buf;
  })().finally(() => andando.delete(arq));
  andando.set(arq, p); return p;
}

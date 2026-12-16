import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { miniatura } from "../scripts/miniatura.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const foto = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#3a6" } }).jpeg().toBuffer();

test("miniatura: cabe no lado, não aumenta, grava cache e lê a fonte uma vez só", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "mini-")); let leituras = 0;
  const ler = async () => { leituras++; return foto(1600, 900); };
  const [a, b] = await Promise.all([miniatura(raiz, "https://x/a.jpg", 192, ler), miniatura(raiz, "https://x/a.jpg", 192, ler)]);
  assert.equal(leituras, 1, "dois pedidos ao mesmo tempo, uma leitura");
  const m = await sharp(a).metadata(); assert.equal(m.format, "webp"); assert.equal(m.width, 192); assert.equal(m.height, 108);
  assert.deepEqual(a, b);
  await miniatura(raiz, "https://x/a.jpg", 192, ler); assert.equal(leituras, 1, "segunda vez vem do disco");
  assert.equal(readdirSync(join(raiz, ".cache", "mini")).length, 1);
  const p = await sharp(await miniatura(raiz, "https://x/p.jpg", 384, () => foto(40, 30))).metadata();
  assert.equal(p.width, 40, "imagem pequena não é aumentada");
});

test("/api/mini: local respeita a mídia; remota só se for imagem de nó; nada de proxy aberto", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "mini-srv-"));
  mkdirSync(join(raiz, "dados")); mkdirSync(join(raiz, "midia", "roane"), { recursive: true });
  copyFileSync(join(RAIZ, "test", "fixtures", "acessos.json"), join(raiz, "dados", "_acessos.json"));
  writeFileSync(join(raiz, "dados", "_board.json"), JSON.stringify({ pessoas: [{ id: "dono", nome: "Dono", papel: "dono" }], clientes: [], jobs: [], tarefas: [] }));
  writeFileSync(join(raiz, "dados", "roane.json"), JSON.stringify({ slug: "roane", marca: "Roane", nos: [{ id: "raiz", tipo: "marca", titulo: "Roane", raiz: true }, { id: "a", tipo: "peca", titulo: "A", img: "/midia/roane/a.jpg" }], arestas: [] }));
  writeFileSync(join(raiz, "midia", "roane", "a.jpg"), await foto(1200, 800));
  const s = await subirServidor({ ATLAS_DIR: raiz });
  try {
    const pede = (w, u) => fetch(`${s.base}/api/mini?w=${w}&u=${encodeURIComponent(u)}`);
    const ok = await pede(192, "/midia/roane/a.jpg"); assert.equal(ok.status, 200); assert.equal(ok.headers.get("content-type"), "image/webp");
    assert.equal((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).width, 192);
    assert.equal((await pede(100, "/midia/roane/a.jpg")).status, 400, "só os tamanhos da lista");
    assert.equal((await pede(192, "/midia/../atlas.config.json")).status, 404, "não sai da pasta de mídia");
    assert.equal((await pede(192, "https://exemplo.invalid/qualquer.jpg")).status, 404, "URL que não é imagem de nó não é buscada");
    assert.equal((await pede(192, "http://127.0.0.1:1/x.jpg")).status, 400, "só https");
  } finally { await s.parar(); }
});

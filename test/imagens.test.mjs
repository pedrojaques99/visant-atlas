import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { noWorkspace } from "../scripts/lugar.mjs";
import { imagensDosMapas, lerPaletas, lerTags, leitorVisant, aplicarImagens, lerImagens, arquivoDe } from "../scripts/imagens.mjs";

async function workspaceCom() {
  const raiz = mkdtempSync(join(tmpdir(), "imagens-")); mkdirSync(join(raiz, "dados")); mkdirSync(join(raiz, "midia", "roane"), { recursive: true });
  const { default: sharp } = await import("sharp");
  await sharp({ create: { width: 40, height: 30, channels: 3, background: "#8a5a2b" } }).jpeg().toFile(join(raiz, "midia", "roane", "a.jpg"));
  return raiz;
}
const mapa = { marca: "roane", nos: [{ id: "a", titulo: "Mesa", tipo: "peca", img: "/midia/roane/a.jpg" }, { id: "b", titulo: "Fora", img: "https://x/y.jpg" }, { id: "c", titulo: "Fuga", img: "/midia/../segredo.jpg" }] };

test("só imagem local do workspace entra; caminho que foge da mídia não", async () => {
  const raiz = await workspaceCom();
  await noWorkspace(raiz, async () => {
    assert.deepEqual(imagensDosMapas([mapa]).map((x) => x.img), ["/midia/roane/a.jpg"]);
    assert.equal(arquivoDe("/midia/../segredo.jpg"), null);
  });
});

test("paleta local uma vez por arquivo; tags pela Visant uma vez; erro de crédito para sem gravar", async () => {
  const raiz = await workspaceCom(), velho = globalThis.fetch, chamadas = [];
  try {
    await noWorkspace(raiz, async () => {
      const lista = imagensDosMapas([mapa]);
      assert.equal(await lerPaletas(lista), 1); assert.equal(await lerPaletas(lista), 0, "a mesma imagem não é lida de novo");
      assert.ok(lerImagens()["/midia/roane/a.jpg"].cores.length >= 1);
      globalThis.fetch = async (url, o) => { chamadas.push([url, o.headers.authorization, JSON.parse(o.body).context]); return url.endsWith("/describe-image")
        ? new Response(JSON.stringify({ description: "mesa de madeira escura" }), { status: 200 })
        : new Response(JSON.stringify({ json: { descricao: "Mesa de madeira", estilo: ["Artesanal", "minimalista"], categoria: "Mobiliário", material: ["madeira"], clima: ["quente"], tecnica: [] } }), { status: 200 }); };
      const r = await lerTags(lista, leitorVisant(async () => "tk", { api: "https://api.exemplo" }));
      assert.deepEqual(r, { lidas: 1, faltam: 0 });
      assert.deepEqual(chamadas.map(([u, a]) => [u, a]), [["https://api.exemplo/api/ai/describe-image", "Bearer tk"], ["https://api.exemplo/api/ai/json", "Bearer tk"]]);
      assert.match(chamadas[0][2], /Título no mapa: ".+"; tipo de nó: .+; marca: roane/, "a descrição recebe o que o mapa já sabe da peça");
      const x = lerImagens()["/midia/roane/a.jpg"];
      assert.deepEqual(x.tags.estilo, ["artesanal", "minimalista"]); assert.deepEqual(x.tags.categoria, ["mobiliário"]); assert.ok(x.cores.length, "a paleta fica");
      chamadas.length = 0; assert.deepEqual(await lerTags(lista, leitorVisant(async () => "tk", { api: "https://api.exemplo" })), { lidas: 0, faltam: 0 }); assert.equal(chamadas.length, 0, "não cobra de novo");
      const m = aplicarImagens(mapa); assert.deepEqual(m.nos[0].imgTags.material, ["madeira"]); assert.equal(m.nos[1].imgTags, undefined);
    });
    const raiz2 = await workspaceCom();
    await noWorkspace(raiz2, async () => {
      globalThis.fetch = async () => new Response("{}", { status: 402 });
      assert.deepEqual(await lerTags(imagensDosMapas([mapa]), leitorVisant(async () => "tk", { api: "https://api.exemplo" })), { lidas: 0, faltam: 1, erro: "semCreditos" });
      assert.equal(lerImagens()["/midia/roane/a.jpg"], undefined);
    });
  } finally { globalThis.fetch = velho; }
});

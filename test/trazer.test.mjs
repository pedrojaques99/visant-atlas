import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { ipPublico, lerLink, urlsDe, baixarImagem } from "../scripts/link.mjs";
import { relacoesSugeridas } from "../scripts/relacoes.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

const foto = (cor) => sharp({ create: { width: 64, height: 48, channels: 3, background: cor } }).jpeg().toBuffer();
/** Site falso em 127.0.0.1: /pagina (Open Graph), /foto.jpg, /pula → /pagina, /zip. */
async function site() {
  const jpg = await foto("#7a4b2c");
  const s = createServer((req, res) => {
    if (req.url === "/pagina") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(`<html><head><title>Fallback</title><meta property="og:title" content="Loja Bontempo"><meta property="og:description" content="Madeira escura e pedra clara."><meta property="og:image" content="/capa.jpg"><meta property="og:site_name" content="Bontempo"></head></html>`); }
    if (req.url === "/foto.jpg") { res.writeHead(200, { "content-type": "image/jpeg" }); return res.end(jpg); }
    if (req.url === "/pula") { res.writeHead(302, { location: "/pagina" }); return res.end(); }
    if (req.url === "/fechado") { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "application/zip" }); res.end("PK");
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  return { base: `http://127.0.0.1:${s.address().port}`, parar: () => new Promise((ok) => s.close(ok)) };
}

test("link: só IP público; acha URLs no texto colado", () => {
  for (const ip of ["127.0.0.1", "10.0.0.2", "192.168.1.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "0.0.0.0", "fc00::1"]) assert.equal(ipPublico(ip), false, ip);
  for (const ip of ["8.8.8.8", "151.101.1.69", "2606:4700::6810:84e5"]) assert.equal(ipPublico(ip), true, ip);
  assert.deepEqual(urlsDe("olha https://a.com/x e\nhttps://b.com/y). https://a.com/x"), ["https://a.com/x", "https://b.com/y"]);
});

test("link: lê Open Graph (com redirecionamento), imagem direta; recusa endereço interno e o que não é página", async () => {
  const s = await site();
  try {
    const p = await lerLink(`${s.base}/pula`, { permitirLocal: true });
    assert.equal(p.tipo, "pagina"); assert.equal(p.titulo, "Loja Bontempo"); assert.equal(p.site, "Bontempo"); assert.match(p.descricao, /Madeira/);
    assert.equal(p.img, null, "imagem http não vira link (a tela só pede https pela mini)");
    const i = await lerLink(`${s.base}/foto.jpg`, { permitirLocal: true }); assert.equal(i.tipo, "imagem"); assert.ok(i.buf.length > 100);
    await assert.rejects(lerLink(`${s.base}/zip`, { permitirLocal: true }), (e) => e.codigo === "naoSuportado");
    await assert.rejects(lerLink(`${s.base}/fechado`, { permitirLocal: true }), (e) => e.codigo === "privado");
    await assert.rejects(lerLink(`${s.base}/pagina`), (e) => e.codigo === "enderecoInterno", "sem permitirLocal, 127.0.0.1 é recusado");
    await assert.rejects(lerLink(s.base.replace("127.0.0.1", "localhost") + "/pagina"), (e) => e.codigo === "enderecoInterno", "nome que resolve pra interno: barrado no DNS");
    await assert.rejects(lerLink(`http://[::ffff:127.0.0.1]:1/x`), (e) => e.codigo === "enderecoInterno");
    await assert.rejects(lerLink("file:///etc/passwd"), (e) => e.codigo === "linkInvalido");
    await assert.rejects(baixarImagem("https://169.254.169.254/latest/meta-data"), (e) => e.codigo === "enderecoInterno", "miniatura/leitura de imagem: mesma guarda");
    await assert.rejects(baixarImagem(`${s.base}/foto.jpg`), (e) => e.codigo === "linkInvalido", "imagem remota só https");
  } finally { await s.parar(); }
});

test("relações: o projeto que tem madeira em volta vem primeiro, com o motivo; referência parecida compartilha", () => {
  const mapa = { nos: [
    { id: "raiz", tipo: "marca", titulo: "Roane", raiz: true },
    { id: "pj-loja", tipo: "projeto", titulo: "Loja BH" }, { id: "pc1", tipo: "peca", titulo: "Fachada", imgTags: { material: ["madeira", "pedra"] }, imgCores: ["#7a4b2c"] },
    { id: "pj-app", tipo: "projeto", titulo: "App de pedidos" }, { id: "pc2", tipo: "peca", titulo: "Tela", imgTags: { categoria: ["interface", "celular"] }, imgCores: ["#1060ff"] },
    { id: "ref1", tipo: "referencia", titulo: "Marcenaria escura", imgTags: { material: ["madeira escura"] } },
    { id: "cc", tipo: "nota", sub: "conceito", titulo: "Caleidoscópio" },
  ], arestas: [{ de: "pc1", para: "pj-loja", tipo: "de" }, { de: "pc2", para: "pj-app", tipo: "de" }] };
  const r = relacoesSugeridas({ id: "novo", titulo: "Bontempo", texto: "madeira escura, pedra clara", imgCores: ["#7b4a2d"] }, mapa);
  assert.ok(r.length >= 2);
  const loja = r.find((x) => x.id === "pj-loja"), app = r.find((x) => x.id === "pj-app");
  assert.ok(loja && loja.motivos.includes("madeira")); assert.ok(!app || app.nota < loja.nota);
  assert.equal(r.find((x) => x.id === "ref1")?.ligacao, "compartilha"); assert.equal(loja.ligacao, "inspira");
  assert.ok(r.some((x) => x.forte));
});

test("rotas: trazer link e arquivo, não duplicar, ligar (tira a provisória da raiz), reclassificar, SSRF na rota", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "trazer-")); mkdirSync(join(raiz, "dados")); mkdirSync(join(raiz, "midia"));
  copyFileSync(join(RAIZ, "test", "fixtures", "acessos.json"), join(raiz, "dados", "_acessos.json"));
  writeFileSync(join(raiz, "dados", "_board.json"), JSON.stringify({ pessoas: [{ id: "dono", nome: "Dono", papel: "dono" }], clientes: [], jobs: [], tarefas: [] }));
  writeFileSync(join(raiz, "dados", "roane.json"), JSON.stringify({ slug: "roane", marca: "Roane", nos: [{ id: "raiz", tipo: "marca", titulo: "Roane", raiz: true }, { id: "pj-loja", tipo: "projeto", titulo: "Loja de madeira" }], arestas: [] }));
  const w = await site(), s = await subirServidor({ ATLAS_DIR: raiz, ATLAS_LINK_LOCAL: "1" }), sem = await subirServidor({ ATLAS_DIR: raiz });
  const mapa = () => JSON.parse(readFileSync(join(raiz, "dados", "roane.json"), "utf8"));
  try {
    const link = (srv, url) => fetch(`${srv.base}/api/mapa/roane/trazer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
    const a = await (await link(s, `${w.base}/pagina`)).json();
    assert.equal(a.no.tipo, "referencia"); assert.equal(a.no.titulo, "Loja Bontempo"); assert.equal(a.no.url, `${w.base}/pagina`);
    assert.ok(a.relacoes.some((x) => x.id === "pj-loja" && x.motivos.includes("madeira")), "sugere o projeto pela palavra");
    assert.ok(mapa().arestas.some((x) => x.de === a.no.id && x.para === "raiz"), "entra ligada à raiz até confirmar");
    assert.equal((await (await link(s, `${w.base}/pagina`)).json()).duplicado, true);
    assert.equal((await link(sem, `${w.base}/pagina`)).status, 400, "sem a chave de teste, endereço interno é recusado na rota");
    // arquivo
    const f = await (await fetch(`${s.base}/api/mapa/roane/trazer`, { method: "POST", headers: { "x-arquivo": encodeURIComponent("HM_PRINT_035preview.jpg") }, body: await foto("#7a4b2c") })).json();
    assert.equal(f.no.titulo, "HM Print 035"); assert.match(f.no.img, /^\/midia\/roane\//); assert.ok(f.no.imgCores?.length, "paleta lida na entrada");
    assert.equal((await fetch(`${s.base}/api/mapa/roane/trazer`, { method: "POST", headers: { "x-arquivo": "a.exe" }, body: "MZ" })).status, 415);
    // ligar e reclassificar
    assert.deepEqual((await (await fetch(`${s.base}/api/mapa/roane/ligar`, { method: "POST", body: JSON.stringify({ de: a.no.id, para: ["pj-loja", "nao-existe"] }) })).json()).ligadas, ["pj-loja"]);
    const m = mapa(); assert.ok(m.arestas.some((x) => x.de === a.no.id && x.para === "pj-loja" && x.tipo === "inspira")); assert.ok(!m.arestas.some((x) => x.de === a.no.id && x.para === "raiz"));
    assert.equal((await (await fetch(`${s.base}/api/mapa/roane/no/${f.no.id}/tipo`, { method: "PATCH", body: JSON.stringify({ tipo: "peca" }) })).json()).no.tipo, "peca");
    assert.equal((await fetch(`${s.base}/api/mapa/roane/no/pj-loja/tipo`, { method: "PATCH", body: JSON.stringify({ tipo: "peca" }) })).status, 400);
    assert.equal((await (await fetch(`${s.base}/api/mapa/roane/relacoes/${a.no.id}`)).json()).no.id, a.no.id);
    const uso = await (await fetch(`${s.base}/api/uso?dias=7`)).json();
    assert.ok(uso.todos, "o dono na máquina vê tudo");
    assert.ok(uso.tipo.some((x) => x.chave === "trazer:link" && x.acoes >= 2) && uso.tipo.some((x) => x.chave === "trazer:arquivo"), "cada entrada vira uma linha de uso");
    assert.ok(uso.tipo.some((x) => x.chave === "trazer" && x.falhas >= 1), "a recusa também (arquivo .exe, endereço interno)");
  } finally { await s.parar(); await sem.parar(); await w.parar(); }
});

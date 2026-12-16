import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sugerir } from "../scripts/sugerir-refs.mjs";
import { subirServidor, RAIZ } from "./_servidor.mjs";

// biblioteca de 60 referências: metade madeira/pedra (o que a marca diz de si), metade celular/camiseta (fora do assunto)
const biblioteca = () => ({ slug: "referencias", marca: "Referências", nos: [{ id: "raiz", tipo: "marca", titulo: "Referências", raiz: true },
  ...Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, tipo: "referencia", titulo: i % 2 ? `phone mockup ${i}` : `${["oak", "walnut", "marble", "stone", "pine", "ash", "teak", "birch", "cedar", "maple"][(i / 2) % 10 | 0]} wood interior ${i}`, img: `https://exemplo.invalid/r${i}.jpg`,
    imgTags: i % 2 ? { categoria: ["phone", "device"], material: ["plastic"] } : { categoria: ["interior design"], material: ["wood", "stone"] }, imgCores: i % 2 ? ["#1060ff"] : ["#8a5a3c", "#d8cbb8"] }))], arestas: [] });
const marca = () => ({ slug: "roane", marca: "Roane", nos: [{ id: "raiz", tipo: "marca", titulo: "Roane", raiz: true, texto: "Marcenaria com madeira e pedra." },
  { id: "e1", tipo: "elemento", titulo: "Madeira natural e pedra", texto: "lâminas de madeira, mármore" }, { id: "p1", tipo: "peca", titulo: "Peça", img: "/midia/roane/p.jpg", imgCores: ["#8b5b3d", "#d6c9b6"] }], arestas: [] });

test("sugerir: o assunto da marca e a paleta mandam; o motivo vem nas palavras da marca; no máximo 2 por série", () => {
  const r = sugerir(marca(), biblioteca(), { n: 10 });
  assert.ok(r.length > 0 && r.length <= 10);
  assert.ok(r.every((x) => /wood/.test(x.no.titulo)), "celular e camiseta ficam de fora");
  assert.ok(r[0].termos.some((t) => /madeira|pedra|mármore/.test(t.de)), "o motivo cita o que a marca escreveu");
  const series = {}; for (const x of r) { const s = x.no.titulo.replace(/\d+/g, "").trim(); series[s] = (series[s] || 0) + 1; }
  assert.ok(Object.values(series).every((k) => k <= 2), "diversidade: no máximo 2 da mesma série");
});

test("rotas: sugestões, levar pra marca (sem duplicar) e tag editada à mão", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "sug-")); mkdirSync(join(raiz, "dados")); mkdirSync(join(raiz, "midia", "roane"), { recursive: true });
  copyFileSync(join(RAIZ, "test", "fixtures", "acessos.json"), join(raiz, "dados", "_acessos.json"));
  writeFileSync(join(raiz, "dados", "_board.json"), JSON.stringify({ pessoas: [{ id: "dono", nome: "Dono", papel: "dono" }], clientes: [], jobs: [], tarefas: [] }));
  writeFileSync(join(raiz, "dados", "roane.json"), JSON.stringify(marca())); writeFileSync(join(raiz, "dados", "referencias.json"), JSON.stringify(biblioteca()));
  const s = await subirServidor({ ATLAS_DIR: raiz });
  try {
    const g = await (await fetch(`${s.base}/api/mapa/roane/sugestoes?n=5`)).json();
    assert.equal(g.de, "referencias", "acha a biblioteca sozinha (o mapa com mais referências)");
    assert.equal(g.sugestoes.length, 5); assert.ok(g.sugestoes[0].motivos.length);
    const leva = () => fetch(`${s.base}/api/mapa/roane/referencia`, { method: "POST", body: JSON.stringify({ de: "referencias", id: g.sugestoes[0].id, motivos: g.sugestoes[0].motivos }) });
    assert.equal((await leva()).status, 200); assert.equal((await leva()).status, 200);
    const m = JSON.parse(readFileSync(join(raiz, "dados", "roane.json"), "utf8"));
    const novos = m.nos.filter((n) => n.img === g.sugestoes[0].img);
    assert.equal(novos.length, 1, "levar duas vezes não duplica");
    assert.match(novos[0].texto, /Sugerida pela biblioteca/); assert.ok(m.arestas.some((a) => a.de === novos[0].id && a.para === "raiz" && a.tipo === "inspira"));
    const depois = await (await fetch(`${s.base}/api/mapa/roane/sugestoes?n=60`)).json();
    assert.ok(!depois.sugestoes.some((x) => x.img === g.sugestoes[0].img), "o que já está na marca não volta como sugestão");
    assert.equal((await fetch(`${s.base}/api/mapa/roane/referencia`, { method: "POST", body: JSON.stringify({ de: "referencias", id: "nao-existe" }) })).status, 404);
    // tag à mão
    const patch = (img, tags) => fetch(`${s.base}/api/mapa/roane/imagem`, { method: "PATCH", body: JSON.stringify({ img, tags }) });
    const t = await (await patch("/midia/roane/p.jpg", { material: ["Madeira", "madeira", " pedra "] })).json();
    assert.deepEqual(t.tags.material, ["madeira", "pedra"], "minúscula, sem espaço, sem repetir");
    assert.equal((await patch("/midia/roane/outra.jpg", { material: ["x"] })).status, 404, "só imagem do mapa");
  } finally { await s.parar(); }
});

test("sem nicho: série do arquivo vira grupo (3+), título legível", async () => {
  const { agruparSemNicho, tituloDeArquivo } = await import("../scripts/sugerir-refs.mjs");
  assert.equal(tituloDeArquivo("HM_PRINT_035preview.jpg"), "HM Print 035");
  assert.equal(tituloDeArquivo("12-blend-coffee-mockup Média"), "12 Blend Coffee");
  const nos = [...[1, 2, 3, 4].map((i) => ({ original: `HM PRINT 00${i}preview`, _nicho: "sem nicho" })), { original: "solta.png", _nicho: "sem nicho" }, { original: "HM PRINT 009", _nicho: "tech" }];
  assert.equal(agruparSemNicho(nos), 4);
  assert.deepEqual(nos.map((n) => n._nicho), ["HM Print", "HM Print", "HM Print", "HM Print", "sem nicho", "tech"]);
});

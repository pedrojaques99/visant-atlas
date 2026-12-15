import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { noWorkspace } from "../scripts/lugar.mjs";
import { soltar, lerPdf } from "../scripts/soltar.mjs";
import { lerCerebro, aplicarCerebro } from "../scripts/cerebro.mjs";

/** PDF mínimo de 2 páginas, escrito à mão (xref com os deslocamentos certos). */
function pdfDe(paginas) {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${paginas.length} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (const [i, txt] of paginas.entries()) {
    const fluxo = `BT /F1 12 Tf 72 720 Td (${txt}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${fluxo.length} >>\nstream\n${fluxo}\nendstream`);
  }
  let s = "%PDF-1.4\n"; const pos = [];
  objs.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(s, "latin1");
}
const ws = () => { const r = mkdtempSync(join(tmpdir(), "soltar-")); mkdirSync(join(r, "dados")); mkdirSync(join(r, "midia")); return r; };

test("o texto sai do PDF por página", async () => {
  const p = await lerPdf(pdfDe(["A forma segue a funcao.", "Menos e mais."]));
  assert.equal(p.paginas, 2); assert.match(p.texto[0], /forma segue/); assert.match(p.texto[1], /Menos/);
});

test("PDF solto vira fonte + citações ligadas por [[ ]]; a leitura recebe as páginas marcadas", async () => {
  const raiz = ws(), pasta = join(raiz, "notas", "roane"); let pedido;
  await noWorkspace(raiz, async () => {
    const r = await soltar({ slug: "roane", pastaNotas: pasta, nome: "livro.pdf", buf: pdfDe(["A forma segue a funcao.", "Menos e mais, sempre."]), liga: "dec-1",
      perguntar: async (x) => { pedido = x; return { titulo: "Forma e Função", autor: "Fulana", ano: "1990", resumo: "Sobre forma.", tags: ["forma"], citacoes: [{ texto: "Menos e mais, sempre.", pagina: 2 }, { texto: "curta", pagina: 1 }] }; } });
    assert.match(pedido.prompt, /\[página 2\]\nMenos/);
    assert.equal(r.nos.length, 2, "a citação curta demais fica de fora");
    assert.ok(existsSync(join(raiz, "midia", "roane", "notas", "livro.pdf")));
    const notas = lerCerebro(pasta), fonte = notas.find((n) => n.sub === "fonte"), cit = notas.find((n) => n.sub === "citacao");
    assert.equal(fonte.titulo, "Forma e Função"); assert.equal(fonte.cab.autor, "Fulana"); assert.deepEqual(fonte.liga, ["dec-1"]);
    assert.deepEqual(cit.links, ["Forma e Função"]); assert.equal(cit.cab.pagina, "2");
    const m = aplicarCerebro({ nos: [{ id: "dec-1", titulo: "d" }], arestas: [] }, notas);
    assert.ok(m.arestas.some((a) => a.tipo === "cita" && a.para === "nota:Forma e Função"));
  });
});

test("sem leitura (sem Claude, sem crédito), o PDF entra mesmo assim, com o começo do texto", async () => {
  const raiz = ws(), pasta = join(raiz, "notas", "roane");
  await noWorkspace(raiz, async () => {
    const r = await soltar({ slug: "roane", pastaNotas: pasta, nome: "doc.pdf", buf: pdfDe(["Texto do documento."]), perguntar: async () => { throw Object.assign(new Error("x"), { codigo: "semClaude" }); } });
    assert.equal(r.erro, "semClaude"); assert.equal(r.nos.length, 1);
    assert.match(lerCerebro(pasta)[0].corpo, /Texto do documento/);
  });
});

test("imagem solta vira nota com a imagem no nó; outro tipo de arquivo é recusado", async () => {
  const raiz = ws(), pasta = join(raiz, "notas", "roane");
  await noWorkspace(raiz, async () => {
    const { default: sharp } = await import("sharp"), buf = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).png().toBuffer();
    const r = await soltar({ slug: "roane", pastaNotas: pasta, nome: "ref/../x.png", buf });
    assert.match(r.img, /^\/midia\/roane\/notas\/[^/]+\.png$/, "o nome não carrega pasta");
    const no = aplicarCerebro({ nos: [], arestas: [] }, lerCerebro(pasta)).nos[0];
    assert.equal(no.img, r.img);
    await assert.rejects(soltar({ slug: "roane", pastaNotas: pasta, nome: "a.exe", buf }), /Só PDF ou imagem/);
  });
});

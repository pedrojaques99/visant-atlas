/* global window, requestAnimationFrame */ // o que vai dentro de p.evaluate() roda no navegador
// Mede o mapa grande de verdade, num workspace sintético (nada de cliente): sobe o servidor, abre no Chromium e roda
// abrir, pan, zoom e física. Falha se aparecer erro na página, se a abertura pedir imagem pra fora, se imagem de nó
// vier inteira em vez da miniatura do servidor, ou (com --gpu) se o quadro passar do orçamento.
//
//   npm run perf                 # 1300 nós; orçamentos de correção
//   npm run perf -- --gpu        # na máquina com placa de vídeo: também cobra qps
//   npm run perf -- --nos 3000   # outro tamanho
//   npm run perf -- --perfil     # + as funções que mais gastam com a física rodando
//
// Precisa do Playwright: `npm i -D playwright && npx playwright install chromium`.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { subirServidor } from "../test/_servidor.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const profile_nos = (pf) => pf.nodes.map((n) => [n.id, n]);
const PERFIL = process.argv.includes("--perfil"), GPU = process.argv.includes("--gpu"), NOS = +arg("nos", 1300), NICHOS = 50, FIGURAS = 60;
// orçamentos medidos numa RX 6650 XT com 1290 nós (dez/2026): pan ~60, zoom ~57, física ~55-59 qps
const ORCAMENTO = { panQps: 45, zoomQps: 45, fisicaQps: 45, jsQuadroMs: 14 };

let chromium;
try { ({ chromium } = await import("playwright")); } catch { console.error("perf: falta o Playwright. Rode: npm i -D playwright && npx playwright install chromium"); process.exit(2); }

// ---------- workspace sintético ----------
const raiz = mkdtempSync(join(tmpdir(), "atlas-perf-"));
mkdirSync(join(raiz, "dados"), { recursive: true }); mkdirSync(join(raiz, "midia", "perf"), { recursive: true });
writeFileSync(join(raiz, "atlas.config.json"), JSON.stringify({ org: { nome: "Perf" }, mapaInicial: "perf" }));
copyFileSync(join(import.meta.dirname, "..", "test", "fixtures", "acessos.json"), join(raiz, "dados", "_acessos.json")); // cargos: o dono vê todas as marcas
writeFileSync(join(raiz, "dados", "_board.json"), JSON.stringify({ fonte: "perf", pessoas: [{ id: "dono", nome: "Dono", papel: "dono" }], clientes: [], jobs: [], tarefas: [] }));
for (let i = 0; i < FIGURAS; i++) { // fotos grandes de propósito: a miniatura do servidor é que tem que chegar pequena
  const cor = { r: (i * 53) % 256, g: (i * 97) % 256, b: (i * 151) % 256 };
  await sharp({ create: { width: 1600, height: i % 3 ? 1200 : 2000, channels: 3, background: cor } }).jpeg({ quality: 80 }).toFile(join(raiz, "midia", "perf", `f${i}.jpg`));
}
const nos = [{ id: "raiz", tipo: "marca", titulo: "Perf", raiz: true }], arestas = [];
for (let i = 0; i < NICHOS; i++) { nos.push({ id: `nicho-${i}`, tipo: "projeto", titulo: `nicho ${i}` }); arestas.push({ de: `nicho-${i}`, para: "raiz", tipo: "de" }); }
for (let i = 0; nos.length < NOS; i++) {
  nos.push({ id: `ref-${i}`, tipo: "referencia", titulo: `referência ${i}`, img: `/midia/perf/f${i % FIGURAS}.jpg` });
  arestas.push({ de: `ref-${i}`, para: `nicho-${i % NICHOS}`, tipo: "inspira" });
}
writeFileSync(join(raiz, "dados", "perf.json"), JSON.stringify({ slug: "perf", marca: "Perf", nos, arestas, pendentes: [] }));

// ---------- medição ----------
const s = await subirServidor({ ATLAS_DIR: raiz });
const b = await chromium.launch(GPU ? { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] } : {});
const falhas = [], r = {};
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const erros = [], fora = [], inteiras = []; let mexeu = false;
  p.on("pageerror", (e) => erros.push(e.message));
  p.on("request", (q) => {
    const u = new URL(q.url());
    if (q.resourceType() !== "image") return; // fonte e script de CDN são do index.html; a regra aqui é sobre imagem
    if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol !== "data:") fora.push(u.href);
    if (u.pathname.startsWith("/midia/perf/") && !mexeu) inteiras.push(u.pathname); // depois do 1º gesto, a prévia do hover mostra a original (de propósito)
  });
  const t0 = Date.now();
  await p.goto(`${s.base}/?mapa=perf`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__map?.G?.graphData().nodes.length > 0, null, { timeout: 60000 }).catch(async (e) => { console.error((await p.innerText("body")).slice(0, 400), erros, s.log().slice(-600)); throw e; });
  await p.waitForTimeout(8000); // física assenta, miniaturas chegam
  r.abrirMs = Date.now() - t0;
  r.nos = await p.evaluate(() => window.__map.G.graphData().nodes.length);

  // conta quadros e o tempo de JS do desenho do force-graph (onRenderFramePre → Post)
  await p.evaluate(() => {
    const G = window.__map.G; window.__js = []; let ini = 0;
    const pre = G.onRenderFramePre(), pos = G.onRenderFramePost();
    G.onRenderFramePre((c, k) => { ini = performance.now(); pre && pre(c, k); });
    G.onRenderFramePost((c, k) => { pos && pos(c, k); window.__js.push(performance.now() - ini); });
  });
  const janela = async (nome, fazer, ms) => {
    mexeu = true;
    await p.evaluate(() => { window.__q = 0; window.__js = []; const vez = (window.__vez = (window.__vez || 0) + 1); const f = () => { if (window.__vez !== vez) return; window.__q++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const t = Date.now(); await fazer(); const resto = ms - (Date.now() - t); if (resto > 0) await p.waitForTimeout(resto);
    const m = await p.evaluate((ms) => { window.__vez++; const js = window.__js.slice().sort((a, b) => a - b); return { qps: Math.round(window.__q / (ms / 1000)), jsMed: js.length ? Math.round(js[js.length >> 1] * 10) / 10 : null }; }, Math.max(ms, Date.now() - t));
    r[nome] = m;
  };
  await p.mouse.move(720, 450);
  await janela("pan", async () => { await p.mouse.down(); for (let i = 0; i < 60; i++) { await p.mouse.move(720 + Math.sin(i / 6) * 300, 450 + Math.cos(i / 6) * 200); await p.waitForTimeout(40); } await p.mouse.up(); }, 3000);
  await janela("zoom", async () => { for (let i = 0; i < 16; i++) { await p.mouse.wheel(0, i < 8 ? -200 : 200); await p.waitForTimeout(110); } }, 2500);
  const cdp = PERFIL && (await p.context().newCDPSession(p));
  if (cdp) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start"); }
  await janela("fisica", () => p.evaluate(() => window.__map.G.d3ReheatSimulation()), 4000);
  if (cdp) { // --perfil: as funções que mais gastam CPU com a física rodando (tempo próprio)
    const { profile: pf } = await cdp.send("Profiler.stop"), por = new Map(profile_nos(pf)); let tot = 0; const self = new Map();
    pf.samples.forEach((id, i) => { const f = por.get(id).callFrame, k = `${f.functionName || "(anônima)"} ${f.url.split("/").pop()}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + pf.timeDeltas[i]); tot += pf.timeDeltas[i]; });
    r.perfilFisica = [...self].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${((v / tot) * 100).toFixed(1)}% ${k}`);
  }

  // rótulos: depois do zoom de leitura, nenhum par aceso se cobre em mais de 5% da área (o "emaranhado" da imagem #26)
  const foca = () => p.evaluate(() => { const G = window.__map.G, hub = G.graphData().nodes.find((n) => n.id.startsWith("nicho-")); G.centerAt(hub.x, hub.y); G.zoom(1.1); });
  await foca(); await p.waitForTimeout(1500); await foca(); await p.waitForTimeout(1500); // o mapa se reenquadra quando a física assenta
  r.rotulos = await p.evaluate(() => {
    const ls = window.__map.G.graphData().nodes.filter((n) => n.__lab && n.__ra > 0.5).map((n) => n.__lab); let cobre = 0;
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const a = ls[i], o = ls[j], ix = Math.min(a[0] + a[2], o[0] + o[2]) - Math.max(a[0], o[0]), iy = Math.min(a[1] + a[3], o[1] + o[3]) - Math.max(a[1], o[1]); if (ix > 0 && iy > 0 && ix * iy > 0.05 * Math.min(a[2] * a[3], o[2] * o[3])) cobre++; }
    return { acesos: ls.length, cobre, k: +window.__map.G.zoom().toFixed(2) };
  });

  r.erros = erros.length; r.pedidosFora = fora.length; r.imagensInteiras = new Set(inteiras).size;
  if (erros.length) falhas.push(`erro na página: ${erros[0]}`);
  if (fora.length) falhas.push(`pedido pra fora do Atlas: ${fora[0]}`);
  if (r.rotulos.cobre) falhas.push(`${r.rotulos.cobre} pares de rótulos se cobrindo (de ${r.rotulos.acesos} acesos)`);
  if (inteiras.length) falhas.push(`imagem de nó baixada inteira (sem /api/mini): ${inteiras[0]}`);
  if (GPU) {
    if (r.pan.qps < ORCAMENTO.panQps) falhas.push(`pan ${r.pan.qps} qps (< ${ORCAMENTO.panQps})`);
    if (r.zoom.qps < ORCAMENTO.zoomQps) falhas.push(`zoom ${r.zoom.qps} qps (< ${ORCAMENTO.zoomQps})`);
    if (r.fisica.qps < ORCAMENTO.fisicaQps) falhas.push(`física ${r.fisica.qps} qps (< ${ORCAMENTO.fisicaQps})`);
    if (r.pan.jsMed > ORCAMENTO.jsQuadroMs) falhas.push(`JS do quadro no pan ${r.pan.jsMed} ms (> ${ORCAMENTO.jsQuadroMs})`);
  }
} finally { await b.close(); await s.parar(); rmSync(raiz, { recursive: true, force: true }); }

console.log(JSON.stringify(r, null, 1));
if (falhas.length) { console.error("\nperf: FALHOU\n- " + falhas.join("\n- ")); process.exit(1); }
console.log(`\nperf: ok${GPU ? "" : " (sem --gpu: qps só informado, não cobrado)"}`);

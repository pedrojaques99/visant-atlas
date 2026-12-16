// Importa a biblioteca de referências curadas da Visant Labs pra um mapa do Atlas.
// Usa a rota PÚBLICA de busca (sem login, até 40 por busca, sem paginação). Pra chegar na biblioteca inteira, a busca é
// em bola de neve: começa por alguns termos e usa as tags de cada referência nova como próximos termos, até parar de vir novidade.
//
// Mídia sem duplicar: por padrão o nó aponta pra imagem original (URL da Visant); nada é copiado pro disco. A paleta é lida
// da imagem em memória, uma vez só: o que já está em dados/_imagens.json (chave = endereço da imagem) não é baixado de novo.
// Quem já tem cópia em midia/<mapa>/ (importação anterior ou --baixar) continua usando a cópia: nem baixa de novo, nem duplica.
// --baixar copia as que faltam pra midia/<mapa>/ (pra usar offline).
//
// Reimportar é seguro: o id do nó é estável (nome + id da Visant), então conceitos, notas e posições continuam ligados;
// nós que não vieram deste script (os que você criou no mapa) ficam.
//
//   ATLAS_DIR=<pasta> node scripts/importar-referencias.mjs [--mapa referencias] [--max 5000] [--buscas 400] [--baixar] [--termos a,b]
import { mkdirSync, writeFileSync, readFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ws } from "./lugar.mjs";
import { arqImagens, lerImagens } from "./imagens.mjs";
import { agruparSemNicho, tituloDeArquivo } from "./sugerir-refs.mjs";

const API = process.env.VISANT_API || "https://api.visantlabs.com";
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const MAPA = arg("mapa", "referencias"), MAX = Number(arg("max", 5000)), BUSCAS = Number(arg("buscas", 400)), BAIXAR = process.argv.includes("--baixar");
const SEMENTES = arg("termos", "logo,brand system,packaging,stationery,editorial,poster,signage,typography,luxury,food,tech,beauty,minimalist,brutalist,retro,organic,japan,swiss,nordic,brazil").split(",").map((s) => s.trim()).filter(Boolean);

const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const uniq = (a) => [...new Set((a || []).filter(Boolean).map((x) => String(x).toLowerCase()))];
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const idDe = (x) => `ref-${slug(x.slug || x.name)}-${x.id.slice(0, 4)}`; // o mesmo de sempre: conceitos e posições já salvos continuam valendo

// 1) busca em bola de neve
const refs = new Map(), fila = [...SEMENTES], vistos = new Set(fila.map((x) => x.toLowerCase()));
let buscas = 0, semNovidade = 0;
while (fila.length && buscas < BUSCAS && refs.size < MAX) {
  const q = fila.shift(); buscas++;
  const r = await fetch(`${API}/api/community/references/smart?query=${encodeURIComponent(q)}&limit=40`, { headers: { accept: "application/json" } });
  if (r.status === 429) { await dorme(15000); fila.unshift(q); buscas--; continue; }
  if (!r.ok) { console.warn(`\n  ${q}: HTTP ${r.status}`); continue; }
  const lista = await r.json(); let novas = 0;
  for (const x of lista) {
    if (!x?.id || !x.referenceImageUrl || refs.has(x.id) || refs.size >= MAX) continue;
    refs.set(x.id, x); novas++;
    for (const t of Object.values(x.dimensions || {}).flat()) { const k = String(t).toLowerCase(); if (k && !vistos.has(k)) { vistos.add(k); fila.push(k); } }
    for (const k of [x.country, x.studio].filter(Boolean).map((s) => s.toLowerCase())) if (!vistos.has(k)) { vistos.add(k); fila.push(k); }
  }
  semNovidade = novas ? 0 : semNovidade + 1;
  process.stdout.write(`\r  busca ${buscas} (${q.slice(0, 18).padEnd(18)}) → ${refs.size} referências, ${fila.length} termos na fila   `);
  if (semNovidade >= 60) break; // 60 buscas seguidas sem nada novo: a biblioteca acabou
  await dorme(250);
}
console.log(`\n  ${refs.size} referências em ${buscas} buscas`);

// 2) imagens: cópia que já existe > link (padrão) > cópia nova (--baixar); a paleta só pra quem ainda não tem
const { default: sharp } = await import("sharp");
const { Vibrant } = await import("node-vibrant/node");
const paleta = async (buf) => {
  const png = await sharp(buf).resize(256, 256, { fit: "inside" }).png().toBuffer();
  const p = await Vibrant.from(png).getPalette();
  return Object.values(p).filter(Boolean).sort((a, b) => b.population - a.population).map((s) => s.hex).filter((h, i, a) => a.indexOf(h) === i).slice(0, 6);
};
const dirMidia = join(ws().midia, MAPA); if (BAIXAR) mkdirSync(dirMidia, { recursive: true });
const imgs = lerImagens(), nos = [];
const conta = { lidas: 0, reaproveitadas: 0, copiadas: 0, locais: 0, linkadas: 0 };
async function preparar(x) {
  const id = idDe(x), local = join(dirMidia, `${id}.jpg`);
  try {
    let buf = null;
    if (BAIXAR && !existsSync(local)) {
      const r = await fetch(x.referenceImageUrl); if (!r.ok) throw new Error(`HTTP ${r.status}`); buf = Buffer.from(await r.arrayBuffer());
      await sharp(buf).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toFile(local); conta.copiadas++;
    }
    const temLocal = existsSync(local), img = temLocal ? `/midia/${MAPA}/${id}.jpg` : x.referenceImageUrl;
    conta[temLocal ? "locais" : "linkadas"]++;
    const d = x.dimensions || {};
    const tags = {
      estilo: uniq(d.aesthetic).slice(0, 4),
      categoria: uniq([...(d.brand_artifact || []), ...(d.mockup_type || []), ...(d.logo_construction || [])]).slice(0, 4),
      material: uniq([...(d.material || []), ...(d.texture || [])]).slice(0, 4),
      clima: uniq([...(d.vibe || []), ...(d.color_mood || [])]).slice(0, 4),
      tecnica: uniq([...(d.type_style || []), ...(d.lighting || []), ...(d.angle || [])]).slice(0, 4),
    };
    if (imgs[img]?.cores) conta.reaproveitadas++;
    else {
      if (!buf) buf = temLocal ? readFileSync(local) : Buffer.from(await (await fetch(x.referenceImageUrl)).arrayBuffer()); // link: lida em memória, nada vai pro disco
      imgs[img] = { ...(temLocal && { digital: createHash("sha1").update(readFileSync(local)).digest("hex").slice(0, 16) }), cores: await paleta(buf) }; conta.lidas++;
    }
    Object.assign(imgs[img], { descricao: String(x.description || "").slice(0, 300), tags, em: imgs[img].em || new Date().toISOString().slice(0, 10) });
    nos.push({ id, tipo: "referencia", titulo: [tags.categoria[0], tags.estilo[0]].filter(Boolean).join(" · ") || tituloDeArquivo(x.name || id), // o nome do arquivo não diz nada; o que a peça é + o estilo diz
      original: x.name, texto: String(x.description || "").slice(0, 280), fonte: [x.studio, x.country].filter(Boolean).join(" · ") || "Visant Labs", img,
      ...(x.sourceUrl && { url: x.sourceUrl }), _nicho: uniq(d.niche)[0] || "sem nicho" });
  } catch (e) { console.warn(`\n  pulou ${x.name}: ${e.message}`); }
}
const todas = [...refs.values()];
for (let i = 0; i < todas.length; i += 8) { await Promise.all(todas.slice(i, i + 8).map(preparar)); process.stdout.write(`\r  imagens ${Math.min(i + 8, todas.length)}/${todas.length}`); }
console.log(`\n  paleta lida agora: ${conta.lidas} · já lidas antes: ${conta.reaproveitadas} · cópia local: ${conta.locais} (${conta.copiadas} novas) · só link: ${conta.linkadas}`);

// 3) mapa: raiz → nichos (3+ referências; o resto em "outros") → referências. Junta com o que já existe no mapa.
const destino = join(ws().dados, `${MAPA}.json`); mkdirSync(ws().dados, { recursive: true });
const antes = existsSync(destino) ? JSON.parse(readFileSync(destino, "utf8")) : { nos: [], arestas: [] };
const deste = (id) => id === "raiz" || id.startsWith("ref-") || id.startsWith("nicho-");
const meus = antes.nos.filter((n) => !deste(n.id)), minhas = antes.arestas.filter((a) => !deste(a.de) || !deste(a.para));
const emSerie = agruparSemNicho(nos); // sem nicho da Visant: a série do arquivo ("HM PRINT 001…035") vira o grupo
const porNicho = {}; for (const n of nos) porNicho[n._nicho] = (porNicho[n._nicho] || 0) + 1;
const nichoDe = (x) => (porNicho[x] >= 3 ? x : "outros");
const nichos = [...new Set(nos.map((n) => nichoDe(n._nicho)))].sort();
const arestas = [];
const raiz = antes.nos.find((n) => n.id === "raiz") || { id: "raiz", tipo: "marca", raiz: true, titulo: "Referências Visant" };
raiz.texto = `Biblioteca curada da Visant Labs: ${nos.length} referências em ${nichos.length} nichos.`;
const hubs = nichos.map((ni) => { arestas.push({ de: `nicho-${slug(ni)}`, para: "raiz", tipo: "de" }); return { id: `nicho-${slug(ni)}`, tipo: "projeto", titulo: ni, texto: `${nos.filter((n) => nichoDe(n._nicho) === ni).length} referências.` }; });
for (const n of nos) { arestas.push({ de: n.id, para: `nicho-${slug(nichoDe(n._nicho))}`, tipo: "inspira" }); delete n._nicho; }
const mapa = { ...antes, slug: MAPA, marca: MAPA, base: "Visant Labs · biblioteca de referências", atualizado: new Date().toISOString(), nos: [raiz, ...hubs, ...nos, ...meus], arestas: [...arestas, ...minhas], pendentes: antes.pendentes || [] };
writeFileSync(destino + ".tmp", JSON.stringify(mapa, null, 2)); renameSync(destino + ".tmp", destino);
writeFileSync(arqImagens() + ".tmp", JSON.stringify(imgs, null, 2)); renameSync(arqImagens() + ".tmp", arqImagens());
console.log(`pronto: ${nos.length} referências, ${nichos.length} nichos (${emSerie} agrupadas por série), ${meus.length} nós seus mantidos → ${destino}`);

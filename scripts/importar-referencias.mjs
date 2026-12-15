// Importa uma amostra da biblioteca de referências curadas da Visant Labs pra um mapa do Atlas.
// Usa a rota PÚBLICA de busca (sem login, até 40 por busca): várias buscas por termo, sem repetir id.
// Cada referência vira um nó "referencia" com a imagem baixada pra midia/ (o Atlas funciona igual offline),
// a paleta lida na hora e as dimensões da Visant traduzidas pras tags do Atlas (estilo, categoria, material, clima, técnica).
// Os nós se penduram num nó por nicho, e os nichos na raiz.
//
//   ATLAS_DIR=<pasta> node scripts/importar-referencias.mjs [--mapa referencias] [--max 200] [--termos logo,packaging,...]
//
// Rode com ATLAS_DIR apontando pra um workspace de teste: o script cria/substitui dados/<mapa>.json ali.
import { mkdirSync, writeFileSync, readFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ws } from "./lugar.mjs";
import { paletaDe, arqImagens, lerImagens } from "./imagens.mjs";

const API = process.env.VISANT_API || "https://api.visantlabs.com";
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const MAPA = arg("mapa", "referencias"), MAX = Number(arg("max", 200));
const TERMOS = arg("termos", "logo,brand system,packaging,stationery,editorial,poster,signage,typography,luxury,food,tech,beauty,minimalist,brutalist,retro,organic,japan,swiss,nordic,brazil").split(",").map((s) => s.trim()).filter(Boolean);

const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const uniq = (a) => [...new Set((a || []).filter(Boolean).map((x) => String(x).toLowerCase()))];

// 1) busca: um termo por vez (a rota é limitada por taxa), sem repetir
const refs = new Map();
for (const q of TERMOS) {
  if (refs.size >= MAX) break;
  const r = await fetch(`${API}/api/community/references/smart?query=${encodeURIComponent(q)}&limit=40`, { headers: { accept: "application/json" } });
  if (!r.ok) { console.warn(`  ${q}: HTTP ${r.status}`); continue; }
  const lista = await r.json(); let novas = 0;
  for (const x of lista) if (x?.id && x.referenceImageUrl && !refs.has(x.id) && refs.size < MAX) { refs.set(x.id, x); novas++; }
  console.log(`  ${q}: ${lista.length} achadas, ${novas} novas (total ${refs.size})`);
}

// 2) imagens: baixa pra midia/<mapa>/ em jpg (6 por vez), com paleta
const dirMidia = join(ws().midia, MAPA); mkdirSync(dirMidia, { recursive: true });
const { default: sharp } = await import("sharp");
const imgsLidas = lerImagens(), nos = [], arestas = [];
const fila = [...refs.values()];
async function baixa(x) {
  const id = `ref-${slug(x.slug || x.name)}-${x.id.slice(0, 4)}`, arq = join(dirMidia, `${id}.jpg`), img = `/midia/${MAPA}/${id}.jpg`;
  try {
    if (!existsSync(arq)) {
      const r = await fetch(x.referenceImageUrl); if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await sharp(Buffer.from(await r.arrayBuffer())).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toFile(arq);
    }
    const d = x.dimensions || {};
    const tags = {
      estilo: uniq(d.aesthetic).slice(0, 4),
      categoria: uniq([...(d.brand_artifact || []), ...(d.mockup_type || []), ...(d.logo_construction || [])]).slice(0, 4),
      material: uniq([...(d.material || []), ...(d.texture || [])]).slice(0, 4),
      clima: uniq([...(d.vibe || []), ...(d.color_mood || [])]).slice(0, 4),
      tecnica: uniq([...(d.type_style || []), ...(d.lighting || []), ...(d.angle || [])]).slice(0, 4),
    };
    const digital = createHash("sha1").update(readFileSync(arq)).digest("hex").slice(0, 16);
    imgsLidas[img] = { digital, cores: await paletaDe(arq), descricao: String(x.description || "").slice(0, 300), tags, em: new Date().toISOString().slice(0, 10) };
    const nicho = uniq(d.niche)[0] || "sem nicho";
    nos.push({ id, tipo: "referencia", titulo: [tags.categoria[0], tags.estilo[0]].filter(Boolean).join(" · ") || String(x.name || id).replace(/_/g, " "), // o nome do arquivo (ref_urbanstay_06) não diz nada; o que a peça é + o estilo diz
      original: x.name, texto: String(x.description || "").slice(0, 280),
      fonte: [x.studio, x.country].filter(Boolean).join(" · ") || "Visant Labs", img, _nicho: nicho });
  } catch (e) { console.warn(`  pulou ${x.name}: ${e.message}`); }
}
for (let i = 0; i < fila.length; i += 6) { await Promise.all(fila.slice(i, i + 6).map(baixa)); process.stdout.write(`\r  imagens ${Math.min(i + 6, fila.length)}/${fila.length}`); }
console.log();

// 3) mapa: raiz → nichos (os que têm 3+ referências; o resto vai pra "outros") → referências
const conta = {}; for (const n of nos) conta[n._nicho] = (conta[n._nicho] || 0) + 1;
const nichoDe = (x) => (conta[x] >= 3 ? x : "outros");
const nichos = [...new Set(nos.map((n) => nichoDe(n._nicho)))];
const raiz = { id: "raiz", tipo: "marca", titulo: "Referências Visant", texto: `Amostra da biblioteca curada da Visant Labs: ${nos.length} referências em ${nichos.length} nichos.`, raiz: true };
for (const ni of nichos) { const id = `nicho-${slug(ni)}`; nos.push({ id, tipo: "projeto", titulo: ni, // projeto: o rótulo do hub aparece sempre, como as marcas
  texto: `${nos.filter((n) => n._nicho && nichoDe(n._nicho) === ni).length} referências.` }); arestas.push({ de: id, para: "raiz", tipo: "de" }); }
for (const n of nos) if (n._nicho) { arestas.push({ de: n.id, para: `nicho-${slug(nichoDe(n._nicho))}`, tipo: "inspira" }); delete n._nicho; }
const mapa = { slug: MAPA, marca: MAPA, base: "Visant Labs · biblioteca de referências", atualizado: new Date().toISOString(), nos: [raiz, ...nos], arestas, pendentes: [] };
const destino = join(ws().dados, `${MAPA}.json`); mkdirSync(ws().dados, { recursive: true });
writeFileSync(destino + ".tmp", JSON.stringify(mapa, null, 2)); renameSync(destino + ".tmp", destino);
writeFileSync(arqImagens() + ".tmp", JSON.stringify(imgsLidas, null, 2)); renameSync(arqImagens() + ".tmp", arqImagens());
console.log(`pronto: ${nos.length - nichos.length} referências, ${nichos.length} nichos → ${destino}`);

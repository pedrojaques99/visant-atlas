// Sugere referências visuais de uma biblioteca (um mapa de referências, ex. o importado da Visant) pra uma marca.
// Local e de graça: nada de IA. Duas pistas, cada uma explicável:
//   1. significado: o que a marca diz de si (conceito, materiais, gosto, tags das imagens dela, em português) vira o
//      vocabulário da biblioteca (tags e descrições em inglês) por um dicionário curto; termo raro pesa mais (idf);
//   2. cor: a paleta das imagens da marca contra a paleta de cada referência.
// Uma série de mockups (o mesmo pacote) entra no máximo 2 vezes, pra sugestão não virar 10 fotos do mesmo kit.
import { distancia, paletaAgregada } from "../ui/design.mjs";

// raiz em português (sem acento) → termos da biblioteca. Raiz curta casa com o começo da palavra ("madeir" → madeira, madeiras)
export const DICIONARIO = {
  madeir: ["wood", "wood grain", "wooden"], lamina: ["wood grain", "veneer"], marcenar: ["wood", "furniture", "interior"], nogueir: ["walnut", "wood"],
  carvalh: ["oak", "wood"], jequitib: ["wood"], "pau-ferro": ["wood"], pinho: ["wood"], mdf: ["wood"],
  pedra: ["stone", "marble"], marmore: ["marble"], granit: ["stone"], terrazz: ["terrazzo"], ceramic: ["ceramic"], concret: ["concrete"],
  serralher: ["metal", "metallic"], metal: ["metal", "metallic"], ferr: ["metal"], aco: ["metal", "steel"], vidr: ["glass"],
  tecid: ["fabric", "textile"], tapecar: ["fabric", "textile", "pattern"], jacquard: ["textile", "pattern"], "papel de parede": ["pattern", "decorative"], couro: ["leather"], linho: ["linen", "fabric"],
  organic: ["organic"], minimal: ["minimalist", "minimal"], contemporan: ["contemporary", "modern"], modern: ["modern", "modernist"],
  brutalis: ["brutalist", "raw", "concrete"], artesan: ["handcrafted", "artisanal", "authentic"], atelie: ["handcrafted", "artistic"],
  luxo: ["luxurious", "premium", "elegant", "refined"], luxuos: ["luxurious", "premium"], "alta-costura": ["luxurious", "refined", "elegant"], hermes: ["luxurious", "refined"],
  sofistic: ["sophisticated"], elegan: ["elegant"], refinad: ["refined"], discret: ["understated", "subtle", "low-key"], sobri: ["understated", "muted", "serious"],
  seri: ["serious"], adult: ["sophisticated", "mature"], feminin: ["elegant", "soft", "romantic"], quent: ["warm"], acolhe: ["cozy", "inviting", "warm"],
  aconcheg: ["cozy", "warm"], calm: ["calm", "serene"], seren: ["serene", "calm"], natural: ["natural"], terros: ["earth-tones"], terracot: ["earth-tones", "terracotta"],
  ouro: ["gold", "golden"], dourad: ["gold", "golden"], colorid: ["vibrant", "colorful"], maximal: ["decorative", "ornate", "vibrant"], textur: ["textured", "texture"],
  geometric: ["geometric"], caleidosc: ["kaleidoscope", "geometric", "pattern", "symmetry"], editorial: ["editorial"], arquitet: ["architectural", "architecture"],
  interior: ["interior"], mobili: ["furniture", "interior"], movel: ["furniture"], moveis: ["furniture"], casa: ["interior", "home"], escultur: ["sculptural"],
  atemporal: ["timeless", "classic"], classic: ["classic"], tradicion: ["traditional"], artistic: ["artistic"], pintur: ["painting", "artistic"], tecnolog: ["technological"],
  desconstru: ["experimental", "deconstructed"], industrial: ["industrial"], rustic: ["rustic"], vintage: ["vintage"], retro: ["retro"],
};
// o que a peça É (material, assunto) diz mais que o adjetivo: "minimal" e "moderno" casam com metade da biblioteca
export const ASSUNTO = new Set(["wood", "wood grain", "wooden", "veneer", "walnut", "oak", "stone", "marble", "terrazzo", "ceramic", "concrete", "metal", "metallic", "steel",
  "glass", "fabric", "textile", "leather", "linen", "furniture", "interior", "home", "architectural", "architecture", "sculptural", "kaleidoscope", "pattern", "painting", "gold", "golden", "terracotta"]);
const FORA = /\b(device|phone|iphone|laptop|screen|app|ui|social media|apparel|t-shirt|hoodie|cap|sportswear|jersey)\b/;
const sem = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const palavras = (s) => sem(s).split(/[^a-z0-9-]+/).filter((w) => w.length > 2);

/** Termos da biblioteca que o texto em português evoca: Map(termo → { peso, de: palavra em português que trouxe }). */
export function termosDe(textos) {
  const t = new Map();
  for (const { texto, peso = 1 } of textos) {
    const s = sem(texto), orig = String(texto || "").toLowerCase().split(/[^\p{L}0-9-]+/u).filter((w) => w.length > 2);
    for (const [raiz, ens] of Object.entries(DICIONARIO)) {
      const achada = raiz.includes(" ") ? (s.includes(raiz) ? raiz : null) : orig.find((w) => sem(w).startsWith(raiz)); // a palavra como a marca escreveu: vira o motivo
      if (!achada) continue;
      for (const en of ens) { const x = t.get(en) || { peso: 0, de: achada }; x.peso += peso; t.set(en, x); }
    }
    const ws = palavras(texto);
    for (const w of ws) if (/^[a-z-]+$/.test(w) && !t.has(w) && INGLES.has(w)) t.set(w, { peso, de: w }); // tag que já veio em inglês
  }
  return t;
}
const INGLES = new Set(Object.values(DICIONARIO).flat());

/** Perfil da marca a partir do mapa dela (já com imgTags/imgCores aplicados). */
export function perfilDaMarca(mapa) {
  const textos = [], comImg = [];
  for (const n of mapa.nos) {
    if (n.status === "substituida" || n.tipo === "pessoa") continue;
    const peso = n.raiz ? 2 : n.tipo === "elemento" ? 2 : n.tipo === "gosto" ? 3 : 1; // conceito e gosto dizem mais que uma tarefa
    textos.push({ texto: `${n.titulo || ""} ${n.texto || ""} ${n.resposta || ""}`, peso });
    if (n.imgTags) textos.push({ texto: Object.values(n.imgTags).flat().join(" "), peso: 3 }); // o que se vê nas imagens da marca pesa mais
    if (n.imgDescricao) textos.push({ texto: n.imgDescricao, peso: 1 });
    if (n.imgCores?.length) comImg.push(n);
  }
  return { termos: termosDe(textos), paleta: paletaAgregada(comImg, 10) };
}

/** 0..1: quanto as cores da referência (a 1ª pesa mais) caem perto da paleta da marca. */
export function afinidadeCor(cores = [], paleta = []) {
  if (!cores.length || !paleta.length) return 0;
  let s = 0, w = 0;
  cores.slice(0, 5).forEach((c, i) => { const p = 1 / (i + 1), d = Math.min(...paleta.map((x) => distancia(x.cor, c))); s += p * Math.max(0, 1 - d / 160); w += p; });
  return s / w;
}
export const serieDe = (n) => sem(n.original || n.titulo).replace(/\.[a-z]+$/, "").replace(/[_-]+/g, " ").replace(/\b(preview|mockups?|copy|final|m[ée]dia)\b/g, " ").replace(/\d+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Referências da `biblioteca` (mapa com nós tipo "referencia", imgTags/imgCores/imgDescricao aplicados) que combinam
 * com a `marca`. Devolve [{ no, nota, cor, termos: [{ en, de }] }], da melhor pra pior.
 */
export function sugerir(marca, biblioteca, { n = 24, porSerie = 2 } = {}) {
  const { termos, paleta } = perfilDaMarca(marca);
  const ja = new Set(marca.nos.map((x) => x.img).filter(Boolean));
  const refs = biblioteca.nos.filter((x) => x.tipo === "referencia" && x.img && !ja.has(x.img));
  // tag vale 1; palavra só da descrição vale metade (a descrição cita o fundo, a mesa onde o celular está…)
  const bag = (x) => { const m = new Map(); for (const w of palavras(x.imgDescricao || x.texto)) m.set(w, 0.5); for (const w of Object.values(x.imgTags || {}).flat().map(sem)) m.set(w, 1); return m; };
  const bags = refs.map(bag), df = new Map();
  for (const b of bags) for (const w of b.keys()) df.set(w, (df.get(w) || 0) + 1);
  const idf = (w) => Math.log((refs.length + 1) / (1 + (df.get(w) || 0)));
  const brutos = refs.map((x, i) => {
    const achou = [];
    let s = 0;
    for (const [en, { peso, de }] of termos) {
      const onde = bags[i].get(en); if (!onde) continue;
      const v = Math.min(peso, 6) * idf(en) * onde * (ASSUNTO.has(en) ? 1.6 : 0.6); s += v; achou.push({ en, de, v });
    }
    // vidro de celular e tecido de boné não são o vidro e o tecido da marca: mockup de tela ou de roupa só vale cheio
    // quando a marca fala disso
    const cat = (x.imgTags?.categoria || []).join(" ").toLowerCase();
    if (FORA.test(cat) && !((termos.get("technological")?.peso || 0) >= 6 || (termos.get("apparel")?.peso || 0) >= 6)) s *= 0.55;
    const vistos = new Set(), motivos = achou.sort((a, b) => b.v - a.v).filter((a) => !vistos.has(a.de) && vistos.add(a.de)).slice(0, 3);
    return { no: x, sig: s, cor: afinidadeCor(x.imgCores, paleta), termos: motivos.map(({ en, de }) => ({ en, de })) };
  });
  const max = Math.max(1e-9, ...brutos.map((b) => b.sig));
  for (const b of brutos) b.nota = 0.6 * (b.sig / max) + 0.4 * b.cor;
  const conta = new Map(), saida = [];
  for (const b of brutos.sort((a, c) => c.nota - a.nota)) {
    const k = serieDe(b.no); if ((conta.get(k) || 0) >= porSerie) continue;
    conta.set(k, (conta.get(k) || 0) + 1); saida.push({ no: b.no, nota: +b.nota.toFixed(3), cor: +b.cor.toFixed(2), termos: b.termos });
    if (saida.length >= n) break;
  }
  return saida;
}

/** Título legível de um nome de arquivo: "HM_PRINT_035preview.jpg" → "HM Print 035". */
export function tituloDeArquivo(nome) {
  const t = String(nome || "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_-]+/g, " ").replace(/(preview|mockups?|copy|final|m[ée]dia)\b/gi, " ").replace(/\s+/g, " ").trim();
  return t.replace(/\b([A-Za-zÀ-ÿ]{4,})\b/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()) || String(nome || "");
}
/**
 * Referências sem nicho da Visant (`_nicho === "sem nicho"`) agrupadas pela série do nome do arquivo: série com `minimo`+
 * vira o nicho (com nome legível); o resto fica em "sem nicho". Muda os nós no lugar; devolve quantas ganharam série.
 */
export function agruparSemNicho(nos, { minimo = 3 } = {}) {
  const soltos = nos.filter((n) => n._nicho === "sem nicho"), por = new Map();
  for (const n of soltos) { const k = serieDe(n); if (k.length >= 3) por.set(k, [...(por.get(k) || []), n]); }
  let k = 0; // nome do grupo sem número na ponta: "12 Blend Coffee 03" → "Blend Coffee"
  for (const [, grupo] of por) if (grupo.length >= minimo) { const nome = tituloDeArquivo(grupo[0].original || grupo[0].titulo).replace(/^\d+\s+|\s*\d+\s*$/g, "").trim(); for (const n of grupo) { n._nicho = nome; k++; } }
  return k;
}

// Ler um link colado no mapa: título, descrição e imagem da página (Open Graph), ou a própria imagem se o link for direto.
// Quem busca é o servidor (na nuvem, o de todo mundo), então nunca abre endereço interno: cada conexão confere o IP resolvido
// na hora de conectar (vale contra DNS rebinding e pra cada redirecionamento), só http(s), com tempo e tamanho no teto.
// O parse é do open-graph-scraper, com o HTML que a gente mesmo buscou (ele não faz rede).
import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as uFetch } from "undici";
import ipaddr from "ipaddr.js";

const erro = (codigo, msg) => Object.assign(new Error(msg), { codigo });
/** IP de internet pública? (loopback, rede privada, link-local, multicast, reservado: não) */
export function ipPublico(ip) {
  try { let a = ipaddr.parse(ip); if (a.kind() === "ipv6" && a.isIPv4MappedAddress()) a = a.toIPv4Address(); return a.range() === "unicast"; } catch { return false; }
}
const guardado = new Agent({
  connect: {
    lookup(host, opts, cb) {
      dnsLookup(host, { ...opts, all: true }, (e, lista) => {
        if (e) return cb(e);
        const ruim = lista.find((x) => !ipPublico(x.address));
        if (ruim) return cb(erro("enderecoInterno", `endereço interno recusado (${host})`));
        return opts.all ? cb(null, lista) : cb(null, lista[0].address, lista[0].family);
      });
    },
  },
});

const TETO_HTML = 2e6, TETO_IMG = 25e6;
/**
 * Busca o link (até 4 redirecionamentos, cada um conferido) e devolve
 * { url, tipo: "pagina" | "imagem", titulo, descricao, site, img (https ou null), buf (só imagem direta) }.
 * `permitirLocal` só pros testes (servidor em 127.0.0.1).
 */
export async function lerLink(entrada, { permitirLocal = false, tempo = 12000 } = {}) {
  let url;
  try { url = new URL(String(entrada).trim()); } catch { throw erro("linkInvalido", "link inválido"); }
  const sinal = AbortSignal.timeout(tempo);
  for (let salto = 0; salto < 5; salto++) {
    if (!/^https?:$/.test(url.protocol)) throw erro("linkInvalido", "só http e https");
    if (url.username || url.password) throw erro("linkInvalido", "link com senha recusado");
    // IP escrito direto no link não passa pelo DNS (nem pelo lookup do Agent): confere aqui, em cada salto
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!permitirLocal && isIP(host) && !ipPublico(host)) throw erro("enderecoInterno", `endereço interno recusado (${host})`);
    const r = await uFetch(url, { redirect: "manual", signal: sinal, dispatcher: permitirLocal ? undefined : guardado,
      headers: { "user-agent": "Mozilla/5.0 (compatible; VisantAtlas/1.0; +https://atlas.visantlabs.com)", accept: "text/html,image/*;q=0.9,*/*;q=0.5" } })
      .catch((e) => { throw e.cause?.codigo ? e.cause : erro("origem", `não deu pra abrir o link (${e.cause?.code || e.message})`); });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url); await r.body?.cancel(); continue; }
    if (!r.ok) { await r.body?.cancel(); throw erro([401, 403, 404].includes(r.status) ? "privado" : "origem", `o site respondeu ${r.status}`); } // privado: arquivo do Figma/Drive sem link público, ou página que pede login
    const tipo = (r.headers.get("content-type") || "").toLowerCase();
    if (tipo.startsWith("image/")) {
      const buf = await lerAte(r, TETO_IMG);
      return { url: url.href, tipo: "imagem", titulo: decodeURIComponent(url.pathname.split("/").pop() || url.hostname), descricao: "", site: url.hostname, img: url.protocol === "https:" ? url.href : null, buf };
    }
    if (!tipo.includes("html")) { await r.body?.cancel(); throw erro("naoSuportado", `esse link não é página nem imagem (${tipo || "sem tipo"})`); }
    const html = (await lerAte(r, TETO_HTML)).toString("utf8");
    const { default: ogs } = await import("open-graph-scraper");
    const { result: o } = await ogs({ html }).catch(() => ({ result: {} }));
    const abs = (u) => { try { const x = new URL(u, url); return x.protocol === "https:" ? x.href : null; } catch { return null; } };
    const img = (o.ogImage || o.twitterImage || []).map((x) => abs(x.url)).find(Boolean) || null;
    const titulo = (o.ogTitle || o.twitterTitle || o.dcTitle || /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] || url.hostname).trim();
    return { url: url.href, tipo: "pagina", titulo: titulo.slice(0, 160), descricao: String(o.ogDescription || o.twitterDescription || "").trim().slice(0, 400), site: o.ogSiteName || url.hostname.replace(/^www\./, ""), img };
  }
  throw erro("origem", "redirecionamentos demais");
}
async function lerAte(r, teto) {
  const partes = []; let n = 0;
  for await (const c of r.body) { n += c.length; if (n > teto) { await r.body.cancel?.(); throw erro("grande", "arquivo grande demais"); } partes.push(c); }
  return Buffer.concat(partes);
}
/** Bytes de uma imagem remota (https), com a mesma guarda: o link de imagem que entra no mapa vem de página de terceiro. */
export async function baixarImagem(url, opts) {
  if (!/^https:\/\//.test(url || "")) throw erro("linkInvalido", "imagem inválida");
  const l = await lerLink(url, opts);
  if (l.tipo !== "imagem") throw erro("naoSuportado", "origem não é imagem");
  return l.buf;
}
/** URLs num texto colado (uma por linha ou soltas no meio). */
export const urlsDe = (texto) => [...new Set(String(texto || "").match(/https?:\/\/[^\s<>"')]+/g) || [])].slice(0, 30);

// Nuvem → local: o Atlas local avisa "3 atualizações da nuvem" e atualiza com um clique. Só existe no modo local.
// Nada de adivinhar quem é mais novo: o local guarda o retrato (manifesto sha256) da última sincronia em
// <workspace>/.nuvem-base.json. Com a base, cada arquivo cai em um destes:
//   atualização  mudou na nuvem, o local ainda é o da base    → o clique traz
//   conflito     mudou nos dois lados, com conteúdo diferente → listado, nunca sobrescrito
//   local        mudou só aqui                                → fica (a ida local → nuvem é outro passo)
// Sem base, só se oferece "vincular" (a nuvem de agora vira o ponto de partida); nada é contado como atualização.
// Segurança: a URL da nuvem vem só do ambiente (ATLAS_URL), nunca de um pedido. O Bearer (login do MCP, mcp-sessao)
// só vai pra essa origem, com https (ou localhost); redirecionamento é recusado (nunca segue pra outra origem).
// O zip baixado passa por lerZip: os mesmos limites e regras de caminho da importação.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, copyFileSync, rmSync, realpathSync, readdirSync } from "node:fs";
import { join, dirname, basename, normalize, sep } from "node:path";
import { manifestoDoWorkspace, lerZip, caminhoSeguro, classificar, sha256 } from "./pacote-workspace.mjs";
const GUARDAR = 10; // cópias de antes de cada atualização que ficam em <workspace>.nuvem-anterior/

const MAX_ARQUIVOS = 20000, SHA = /^[0-9a-f]{64}$/;
const origem = (u) => new URL(u).origin;
const httpsOuLocal = (o) => /^https:\/\//.test(o) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(o);
const erro = (msg, status = 502, codigo) => Object.assign(new Error(msg), { status, ...(codigo && { codigo }) });

/** Compara base × nuvem × local (cada um { rel: sha256 }). Puro. */
export function planejar(base, nuvem, local) {
  const atualizacoes = [], conflitos = [], locais = [], iguais = [];
  for (const rel of new Set([...Object.keys(base), ...Object.keys(nuvem), ...Object.keys(local)])) {
    const b = base[rel], c = nuvem[rel], l = local[rel];
    const nuvemMudou = c !== b, localMudou = l !== b;
    if (nuvemMudou && !localMudou) atualizacoes.push(rel);
    else if (nuvemMudou && localMudou) (c === l ? iguais : conflitos).push(rel); // mudou igual nos dois: nada a fazer, só a base avança
    else if (localMudou) locais.push(rel);
  }
  return { atualizacoes: atualizacoes.sort(), conflitos: conflitos.sort(), locais: locais.sort(), iguais };
}

/** Manifesto vindo de fora (a nuvem): só caminhos e hashes que o formato aceita. */
function validarManifesto(j) {
  const a = j?.arquivos;
  if (!a || typeof a !== "object" || Array.isArray(a)) throw erro("A nuvem respondeu uma versão que não entendi.");
  const ks = Object.keys(a);
  if (ks.length > MAX_ARQUIVOS) throw erro("A nuvem respondeu arquivos demais.");
  for (const k of ks) if (!caminhoSeguro(k) || classificar(k) !== "entra" || !SHA.test(a[k])) throw erro("A nuvem respondeu uma versão que não entendi.");
  return { ...a };
}

/** Lê o corpo com teto de bytes: quem manda mais que o limite é cortado, não bufferizado inteiro. */
async function corpoLimitado(r, max) {
  const decl = Number(r.headers.get("content-length"));
  if (decl > max) throw erro("O zip da nuvem passa do limite.", 413);
  const partes = []; let n = 0;
  for await (const c of r.body) { n += c.length; if (n > max) throw erro("O zip da nuvem passa do limite.", 413); partes.push(c); }
  return Buffer.concat(partes);
}

/**
 * url: ATLAS_URL (ou vazio). sessao: criarSessaoMcp(). raiz: () => pasta do workspace. cota: bytes.
 * fetch/agora: injetáveis. intervalo: ms entre checagens (30 s).
 */
export function criarNuvemLocal({ url, sessao, raiz, cota, fetch = globalThis.fetch, agora = Date.now, intervalo = 30000 }) {
  let base0 = null; try { base0 = url ? origem(url) : null; } catch {}
  const ORIGEM = base0 && httpsOuLocal(base0) ? base0 : null;
  const arqBase = () => join(raiz(), ".nuvem-base.json");
  let ultimo = { manifesto: null, etag: null, quando: null, falhas: 0, proxima: 0, erro: null }, voando = null;

  const configurada = (host) => !!ORIGEM && sessao.ler()?.para === ORIGEM && !(host && new URL(ORIGEM).host === host); // não pergunta pra si mesmo

  /** Pedido à nuvem com o Bearer: só pra ORIGEM, sem seguir redirecionamento. */
  async function pedir(caminho, opts = {}) {
    const alvo = new URL(caminho, ORIGEM + "/");
    if (alvo.origin !== ORIGEM) throw erro("Endereço fora da nuvem configurada.");
    const r = await sessao.pedir(alvo.href, { ...opts, redirect: "manual", signal: AbortSignal.timeout(/zip/.test(alvo.pathname) ? 120000 : 20000) }); // o zip pode ser grande; o manifesto não
    if (r.status >= 300 && r.status < 400 && r.status !== 304) { r.body?.cancel?.().catch(() => {}); throw erro("A nuvem tentou redirecionar o pedido; recusado.", 502, "redirecionou"); }
    if (r.status === 401) { r.body?.cancel?.().catch(() => {}); throw erro("A nuvem pede login da Visant. Rode: npm run mcp:entrar", 401, "semSessao"); }
    return r;
  }

  function lerBase() {
    try {
      const b = JSON.parse(readFileSync(arqBase(), "utf8"));
      if (b?.versao !== 1 || b.nuvem !== ORIGEM) return null; // de outra nuvem: não vale
      return validarManifesto(b);
    } catch { return null; }
  }
  function gravarBase(arquivos) {
    const arq = arqBase(), tmp = arq + ".tmp";
    writeFileSync(tmp, JSON.stringify({ versao: 1, nuvem: ORIGEM, em: new Date(agora()).toISOString(), arquivos }, null, 2));
    renameSync(tmp, arq);
  }

  /** Manifesto da nuvem, com If-None-Match quando já tem um. Respeita o recuo depois de erros. */
  async function checar({ forcar = false } = {}) {
    if (!forcar && ultimo.quando && agora() < ultimo.proxima) return;
    if (voando) return voando;
    return (voando = (async () => {
      try {
        const r = await pedir("/api/workspace/versao", { headers: { accept: "application/json", ...(ultimo.etag && !forcar && { "if-none-match": ultimo.etag }) } });
        if (r.status === 304 && ultimo.manifesto) { /* igual à última */ }
        else if (r.ok) {
          const j = await r.json().catch(() => null);
          ultimo.manifesto = validarManifesto(j); ultimo.etag = r.headers.get("etag");
        } else { r.body?.cancel?.().catch(() => {}); throw erro(`A nuvem respondeu ${r.status}.`); }
        ultimo.falhas = 0; ultimo.erro = null; ultimo.proxima = agora() + intervalo;
      } catch (e) {
        ultimo.falhas++; ultimo.erro = e.codigo || "nuvemFora"; // recuo: 30 s, 60 s, 2 min… até 10 min
        ultimo.proxima = agora() + Math.min(intervalo * 2 ** ultimo.falhas, 600000);
      } finally { ultimo.quando = agora(); voando = null; }
    })());
  }

  const nomes = (l) => l.slice(0, 50);
  /** O que a tela mostra. A checagem acontece aqui (só quando há tela perguntando: sem aba aberta, nada é consultado). */
  async function estado({ host } = {}) {
    if (!configurada(host)) return { configurada: false, vinculada: false, atualizacoes: 0, conflitos: 0, locais: 0, ultimaChecagem: null };
    await checar();
    const base = lerBase(), q = { configurada: true, vinculada: !!base, atualizacoes: 0, conflitos: 0, locais: 0, ultimaChecagem: ultimo.quando && new Date(ultimo.quando).toISOString(), ...(ultimo.erro && { erro: ultimo.erro }) };
    if (!base || !ultimo.manifesto) return q;
    const p = planejar(base, ultimo.manifesto, manifestoDoWorkspace(raiz()));
    return { ...q, atualizacoes: p.atualizacoes.length, conflitos: p.conflitos.length, locais: p.locais.length, lista: { atualizacoes: nomes(p.atualizacoes), conflitos: nomes(p.conflitos), locais: nomes(p.locais) } };
  }

  /** Primeira ligação: a nuvem de agora vira o ponto de partida. Diferenças de hoje não viram "atualização". */
  async function vincular() {
    if (!configurada()) throw erro("Esta máquina não está ligada à nuvem (ATLAS_URL + npm run mcp:entrar).", 400, "semNuvem");
    await checar({ forcar: true });
    if (!ultimo.manifesto) throw erro("Não consegui ler a nuvem agora. Tente de novo.", 502, "nuvemFora");
    gravarBase(ultimo.manifesto);
    return { ok: true, arquivos: Object.keys(ultimo.manifesto).length };
  }

  /**
   * Traz as atualizações. Baixa o zip, confere com lerZip e aplica só o que mudou na nuvem e não mudou aqui.
   * Cada arquivo trocado ou removido vai antes pra <workspace>.nuvem-anterior/<data>/. Conflitos e edições locais ficam.
   * `travar(fn)`: o servidor roda o miolo síncrono sob a trava de importação e depois troca a geração.
   */
  async function atualizar() {
    if (!configurada()) throw erro("Esta máquina não está ligada à nuvem (ATLAS_URL + npm run mcp:entrar).", 400, "semNuvem");
    if (!lerBase()) throw erro("Vincule à nuvem antes: ainda não há ponto de partida.", 409, "semBase");
    const r = await pedir("/api/workspace/zip", { headers: { accept: "application/zip" } });
    if (!r.ok) { r.body?.cancel?.().catch(() => {}); throw erro(`A nuvem respondeu ${r.status} ao baixar o zip.`); }
    const zip = await corpoLimitado(r, cota + 1e6);
    const arqs = lerZip(zip, { cota }); // mesmos limites e regras de caminho da importação (400/413 se malicioso)
    return () => aplicar(arqs);
  }

  /** Síncrono: lê o local de agora, planeja e grava. Devolve contagens. */
  function aplicar(arqs) {
    const R = normalize(raiz()), base = lerBase();
    if (!base) throw erro("Vincule à nuvem antes: ainda não há ponto de partida.", 409, "semBase");
    const nuvem = Object.fromEntries(Object.entries(arqs).map(([k, b]) => [k, sha256(b)]));
    const p = planejar(base, nuvem, manifestoDoWorkspace(R));
    const pasta = `${R}.nuvem-anterior`, bak = join(pasta, new Date(agora()).toISOString().replace(/[:.]/g, "-"));
    const alvo = (rel) => { const f = normalize(join(R, rel)); if (!caminhoSeguro(rel) || !f.startsWith(R + sep)) throw erro(`Caminho recusado: ${rel}`, 400); return f; };
    const guardar = (rel) => { const f = alvo(rel); if (!existsSync(f)) return; const d = join(bak, rel); mkdirSync(dirname(d), { recursive: true }); copyFileSync(f, d); };
    let atualizadas = 0, removidas = 0;
    for (const rel of p.atualizacoes) alvo(rel); // todos os caminhos conferidos antes de tocar em qualquer arquivo
    for (const rel of p.atualizacoes) {
      const f = alvo(rel); guardar(rel);
      if (rel in arqs) { mkdirSync(dirname(f), { recursive: true }); const rd = realpathSync(dirname(f)), rr = realpathSync(R); if (rd !== rr && !rd.startsWith(rr + sep)) throw erro(`Caminho recusado: ${rel}`, 400); const tmp = f + ".tmp"; writeFileSync(tmp, arqs[rel]); renameSync(tmp, f); atualizadas++; }
      else { rmSync(f, { force: true }); removidas++; }
    }
    // a base avança nos arquivos que ficaram iguais à nuvem; conflitos e edições locais mantêm o valor antigo (seguem contados)
    const nova = { ...base };
    for (const rel of [...p.atualizacoes, ...p.iguais]) { if (rel in nuvem) nova[rel] = nuvem[rel]; else delete nova[rel]; }
    gravarBase(nova);
    ultimo = { manifesto: nuvem, etag: null, quando: agora(), falhas: 0, proxima: agora() + intervalo, erro: null };
    try { const velhos = readdirSync(pasta).sort().slice(0, -GUARDAR); for (const v of velhos) rmSync(join(pasta, v), { recursive: true, force: true }); } catch {} // só as últimas GUARDAR cópias
    return { atualizadas, removidas, conflitos: p.conflitos.length, locais: p.locais.length, backup: atualizadas + removidas ? `${basename(pasta)}/${basename(bak)}` : null, lista: { conflitos: nomes(p.conflitos) } };
  }

  return { configurada, estado, vincular, atualizar, checar, lerBase };
}

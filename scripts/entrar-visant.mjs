// "Entrar com Visant". OAuth 2.1 + PKCE com o cliente público da casa (visant-atlas, sem segredo).
// Guia da plataforma: visantlabs-os/docs/ENTRAR-COM-VISANT.md.
// - Local (padrão): login OPCIONAL, só pra mostrar quem é. Escopo identity, só na própria máquina (o endereço de
//   volta cadastrado é http://localhost/...), e o access_token é descartado logo depois: na sessão fica só o perfil.
// - Nuvem (nuvem: true): é a porta de entrada. Escopo "identity generate" (a IA gasta créditos da conta), volta em
//   ATLAS_URL_PUBLICA, cookies Secure em https. Os tokens ficam na sessão cifrados (AES-256-GCM, chave de ATLAS_SEGREDO);
//   o refresh token gira a cada uso e o novo é gravado na hora.
// - Bearer (nuvem): agente (MCP) manda "Authorization: Bearer <access token>" com a audiência do Atlas (device flow ou
//   refresh com resource=<origem do Atlas>, npm run mcp:entrar). contaBearer() confere em POST /oauth/introspect
//   (RFC 7662), autenticado como visant-atlas com VISANT_ATLAS_CLIENT_SECRET, e devolve o mesmo perfil do login por
//   cookie. Só token ativo com aud = a origem pública deste Atlas. Sem o segredo, Bearer fica desligado (503).
// - Atlas → Labs (IA): tokenPara(req). Sessão de navegador: o token do login já tem aud do Labs (login sem resource) e
//   o refresh comum devolve outro do Labs. Bearer: troca RFC 8693 (subject = token do Atlas → token do Labs, scope
//   generate, 10 min), só em memória, chave = sha256 do subject. O segredo só vai pra /oauth/introspect e /oauth/token.
// - Início sem estado no servidor: {state, verifier, volta, exp} vão num cookie HttpOnly cifrado (AES-256-GCM), que o
//   callback confere (state igual, no prazo) e apaga; um state já usado é recusado. Token nunca vai pro log.
import { randomBytes, createHash, createCipheriv, createDecipheriv, scryptSync } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const CLIENT_ID = "visant-atlas";
export const VOLTA = "/api/auth/callback/visant";
const ESTADO = "atlas_visant_estado", SESSAO = "atlas_visant";
const VIDA_ESTADO = 10 * 60 * 1000;
const VIDA_SESSAO = 30 * 24 * 3600 * 1000;
const ENTRAR_POR_MIN = 20, MAX_USADOS = 5000; // /entrar não pede sessão: limite leve por IP (nunca global)
// Bearer (agente na nuvem): o token é conferido na Visant (/oauth/introspect) e a resposta fica em memória um pouco,
// pela chave sha256 do token (o token mesmo nunca é guardado). Aceito fica 10 s (revogar na Visant vale em até 10 s);
// recusado fica 60 s (não martela a API com o mesmo token ruim).
const VIDA_BEARER = 10 * 1000, VIDA_BEARER_RUIM = 60 * 1000, MAX_BEARER = 5000, BEARER_NOVO_POR_MIN = 60;
// cookies do Atlas que sair também apaga na nuvem (convite, workspace de convite, prévia)
const DO_ATLAS = ["atlas_t", "atlas_w", "atlas_como", "atlas_convite"];

const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256 = (s) => createHash("sha256").update(s).digest();
export const desafio = (verifier) => b64url(sha256(verifier));
const cookie = (req, nome) => { const v = (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === nome)?.[1]; return v ? decodeURIComponent(v) : null; };
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const ir = (res, para, cookies = []) => { res.writeHead(302, { location: para, "cache-control": "no-store", ...(cookies.length && { "set-cookie": cookies }) }); res.end(); };

/** Basic do client_secret_basic (RFC 6749 §2.3.1: id e segredo form-urlencoded dentro do Basic). */
const basic = (id, segredo) => "Basic " + Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(segredo)}`).toString("base64");
const TROCA = "urn:ietf:params:oauth:grant-type:token-exchange", TIPO_AT = "urn:ietf:params:oauth:token-type:access_token";
/** Troca/introspecção recusou o segredo do Atlas: configuração do servidor, não da pessoa. */
const erroSegredo = () => Object.assign(new Error("O Atlas não conseguiu se identificar na Visant: VISANT_ATLAS_CLIENT_SECRET está ausente ou errado no servidor. Avise quem cuida do Atlas."), { status: 503, codigo: "segredoAtlas" });
const visantFora = () => Object.assign(new Error("A Visant não respondeu. Tente de novo."), { status: 502, codigo: "visantFora" });

const perfilDe = (u) => ({ sub: String(u.sub), nome: u.name || u.preferred_username || u.email || "", usuario: u.preferred_username || null, email: u.email || null, foto: u.picture || null });

/** Cofre: AES-256-GCM com chave derivada do segredo do servidor por scrypt. Formato iv.tag.cifra (base64url). */
export function cofre(segredo) {
  if (String(segredo || "").length < 32) throw new Error("ATLAS_SEGREDO precisa de pelo menos 32 caracteres aleatórios");
  const chave = scryptSync(String(segredo), "visant-atlas/cofre/v1", 32);
  return {
    cifrar(txt) { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", chave, iv), x = Buffer.concat([c.update(String(txt), "utf8"), c.final()]); return [iv, c.getAuthTag(), x].map(b64url).join("."); },
    abrir(s) { const [iv, tag, x] = String(s).split(".").map((p) => Buffer.from(p, "base64url")); const d = createDecipheriv("aes-256-gcm", chave, iv, { authTagLength: 16 }); d.setAuthTag(tag); return Buffer.concat([d.update(x), d.final()]).toString("utf8"); },
  };
}

/**
 * arquivo: onde guardar as sessões (caminho ou função que devolve o caminho). api: base do servidor Visant (VISANT_API).
 * nuvem/urlPublica/segredo: modo nuvem (padrão: do ambiente). fetch e agora: injetáveis nos testes.
 */
export function criarEntrar({ arquivo, api = process.env.VISANT_API || "https://api.visantlabs.com", fetch = globalThis.fetch, agora = Date.now,
  nuvem = process.env.ATLAS_MODO === "nuvem", urlPublica = process.env.ATLAS_URL_PUBLICA, segredo = process.env.ATLAS_SEGREDO,
  segredoCliente = process.env.VISANT_ATLAS_CLIENT_SECRET || "",
  proxies = process.env.ATLAS_PROXY_CONFIAVEL ? Number(process.env.ATLAS_PROXY_CONFIAVEL) || 0 : nuvem ? 1 : 0 } = {}) { // nuvem: 1 proxy na frente, salvo dito
  const porIp = new Map(); // ip → { ate, n }
  const usados = new Map(); // state já trocado → até quando lembrar (o cookie vale VIDA_ESTADO)
  // IP de quem pede: com N proxies confiáveis na frente (Coolify/Traefik = 1), o N-ésimo X-Forwarded-For da direita
  // (o que o nosso proxy escreveu); sem proxy confiável, o socket. O que o cliente põe à esquerda não conta.
  const ipDe = (req) => {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
    return (proxies > 0 && xff.length >= proxies ? xff[xff.length - proxies] : req.socket?.remoteAddress) || "?";
  };
  const demais = (req, mapa = porIp, max = ENTRAR_POR_MIN) => {
    const ip = ipDe(req), t = mapa.get(ip), agoraMs = agora();
    if (!t || t.ate < agoraMs) { if (mapa.size > 10000) mapa.clear(); mapa.set(ip, { ate: agoraMs + 60000, n: 1 }); return false; }
    return ++t.n > max;
  };
  const arq = () => (typeof arquivo === "function" ? arquivo() : arquivo);
  const ler = () => { try { return existsSync(arq()) ? JSON.parse(readFileSync(arq(), "utf8")) : {}; } catch { return {}; } };
  const gravar = (s) => { const f = arq(); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f + ".tmp", JSON.stringify(s, null, 2)); renameSync(f + ".tmp", f); };
  const chave = (sid) => createHash("sha256").update(sid).digest("base64url"); // no arquivo vai o hash do id, não o id do cookie
  if (nuvem && (!urlPublica || !segredo)) throw new Error("Entrar com Visant na nuvem precisa de ATLAS_URL_PUBLICA e ATLAS_SEGREDO");
  const base = nuvem ? urlPublica.replace(/\/$/, "") : null;
  const seguro = nuvem && base.startsWith("https:") ? "; Secure" : "";
  // em https, __Host-: o navegador só aceita com Secure, Path=/ e sem Domain (subdomínio nenhum planta ou sobrescreve).
  // http (local, testes) não pode usar o prefixo e fica com os nomes simples.
  const pre = seguro ? "__Host-" : "", COOKIE_ESTADO = pre + ESTADO, COOKIE_SESSAO = pre + SESSAO, PATH_ESTADO = pre ? "/" : "/api/auth";
  const cf = nuvem ? cofre(segredo) : null;
  // cofre do cookie de início: na nuvem o do servidor; local, uma chave do processo (reiniciar só invalida logins pela metade)
  const cfEstado = cf || cofre(randomBytes(32).toString("hex"));

  // ---------- Bearer ----------
  // a audiência deste Atlas é a origem pública dele (a que o Labs registrou pro visant-atlas)
  const audiencia = base ? new URL(base).origin : null;
  const bearers = new Map(), bearerPorIp = new Map(); // sha256(token) → { ate, perfil|null }
  /** O token do cabeçalho Authorization: Bearer, ou null. */
  const temBearer = (req) => /^Bearer\s+([\w.~+/=-]{10,4096})$/i.exec(String(req.headers.authorization || "").trim())?.[1] || null;
  /** exp do JWT sem conferir assinatura (só pra não perguntar à Visant por token já vencido e não cachear além dele). */
  const expDe = (tk) => { try { return Number(JSON.parse(Buffer.from(tk.split(".")[1], "base64url").toString("utf8")).exp) || null; } catch { return null; } };
  /** Pedido autenticado como visant-atlas (client_secret_basic). O segredo só sai por aqui. */
  const comoAtlas = (caminho, corpo) => fetch(`${api}${caminho}`, {
    method: "POST", body: new URLSearchParams(corpo),
    headers: { authorization: basic(CLIENT_ID, segredoCliente), "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
  });
  /** Bearer ligado: só na nuvem com o segredo do Atlas. */
  const bearerLigado = () => !!(nuvem && segredoCliente);
  /** Perfil da conta dona do token, ou null (inativo, vencido, revogado ou de outra audiência). Erro 429/502/503 sem cachear. */
  async function contaBearer(req) {
    const tk = temBearer(req); if (!tk) return null;
    if (!bearerLigado()) throw Object.assign(new Error("Acesso por token (MCP) desligado neste Atlas: falta VISANT_ATLAS_CLIENT_SECRET no servidor. O login pelo navegador segue funcionando."), { status: 503, codigo: "bearerDesligado" });
    const k = createHash("sha256").update(tk).digest("base64url"), c = bearers.get(k);
    if (c && c.ate > agora()) return c.perfil;
    if (demais(req, bearerPorIp, BEARER_NOVO_POR_MIN)) throw Object.assign(new Error("Muitos tokens novos. Espere um minuto."), { status: 429, codigo: "taxa" });
    let exp = expDe(tk), perfil = null;
    if (!(exp && exp * 1000 <= agora())) {
      let r;
      try { r = await comoAtlas("/oauth/introspect", { token: tk, token_type_hint: "access_token" }); } catch { throw visantFora(); }
      if (r.status === 401) throw erroSegredo();
      if (!r.ok) throw visantFora();
      const d = await r.json().catch(() => null);
      const escopos = String(d?.scope || "").split(/\s+/);
      // só token ativo emitido pra ESTE Atlas: token do Labs, do Board ou de outro app não abre o mapa de ninguém
      if (d?.active === true && d.sub && typeof d.aud === "string" && d.aud === audiencia && escopos.includes("identity")) { perfil = perfilDe(d); exp = Number(d.exp) || exp; }
    }
    for (const [x, v] of bearers) if (v.ate <= agora()) bearers.delete(x);
    if (bearers.size >= MAX_BEARER) bearers.delete(bearers.keys().next().value);
    bearers.set(k, { perfil, ate: Math.min(agora() + (perfil ? VIDA_BEARER : VIDA_BEARER_RUIM), exp ? exp * 1000 : Infinity) });
    return perfil;
  }

  // Token trocado (RFC 8693) do Bearer: sha256(subject)+destino → { at, ate }. Só em memória, nunca em disco.
  const trocados = new Map(), trocando = new Map();
  /** Troca o token do Atlas (subject) por um do destino: "" = Labs, ou a audiência de outro servidor (Board). */
  function trocar(subject, recurso, escopo) {
    const k = createHash("sha256").update(subject).digest("base64url") + "|" + recurso, c = trocados.get(k);
    if (c && c.ate > agora()) return Promise.resolve(c.at);
    if (!segredoCliente) return Promise.reject(erroSegredo());
    if (!trocando.has(k)) trocando.set(k, (async () => {
      let r;
      try { r = await comoAtlas("/oauth/token", { grant_type: TROCA, subject_token: subject, subject_token_type: TIPO_AT, ...(recurso && { resource: recurso }), scope: escopo }); }
      catch { throw visantFora(); }
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) throw erroSegredo();
      if (d.error === "invalid_grant") throw Object.assign(new Error("O login da Visant do MCP venceu ou foi revogado. Rode: npm run mcp:entrar"), { status: 401, codigo: "semSessao" });
      if (d.error === "invalid_scope") throw Object.assign(new Error("O login do MCP não autorizou isso na Visant. Rode: npm run mcp:entrar"), { status: 403, codigo: "semEscopo" });
      if (!r.ok || !d.access_token) throw visantFora();
      for (const [x, v] of trocados) if (v.ate <= agora()) trocados.delete(x);
      if (trocados.size >= MAX_BEARER) trocados.delete(trocados.keys().next().value);
      // vale 10 min; guarda até 1 min antes, e nunca além do subject
      const fim = Math.min(agora() + ((Number(d.expires_in) || 600) - 60) * 1000, (expDe(subject) || Infinity) * 1000);
      trocados.set(k, { at: d.access_token, ate: fim });
      return d.access_token;
    })().finally(() => trocando.delete(k)));
    return trocando.get(k);
  }

  const sessao = (req) => { const sid = cookie(req, COOKIE_SESSAO); if (!sid) return null; const s = ler()[chave(sid)]; return s && s.ate > agora() ? { k: chave(sid), s } : null; };
  const conta = (req) => sessao(req)?.s.perfil || null;

  /** Grava os tokens de uma resposta do /oauth/token na sessão, cifrados. */
  const comTokens = (s, tk) => ({ ...s, at: cf.cifrar(tk.access_token), atAte: agora() + (Number(tk.expires_in) || 3600) * 1000, ...(tk.refresh_token && { rt: cf.cifrar(tk.refresh_token) }) });

  // Um refresh por sessão de cada vez: o refresh token gira, dois pedidos juntos queimariam o mesmo.
  const renovando = new Map();
  /** Access token válido da conta desta requisição (renova pelo refresh token quando vence). Só na nuvem. */
  async function token(req) {
    const x = sessao(req);
    if (!cf || !x?.s.at) throw Object.assign(new Error("Entre de novo com a sua conta da Visant."), { status: 401, codigo: "semSessao" });
    if (x.s.atAte - 60000 > agora()) return cf.abrir(x.s.at);
    if (!renovando.has(x.k)) renovando.set(x.k, (async () => {
      const r = await fetch(`${api}/oauth/token`, {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cf.abrir(x.s.rt), client_id: CLIENT_ID }),
      });
      if (!r.ok) throw Object.assign(new Error("A sessão Visant venceu. Entre de novo."), { status: 401, codigo: "semSessao" });
      const tk = await r.json(), todas = ler();
      if (!todas[x.k]) throw Object.assign(new Error("Sessão encerrada."), { status: 401, codigo: "semSessao" });
      todas[x.k] = comTokens(todas[x.k], tk); gravar(todas);
      return tk.access_token;
    })().finally(() => renovando.delete(x.k)));
    return renovando.get(x.k);
  }

  /**
   * Token pra chamar um recurso da Visant em nome de quem fez este pedido. recurso "" = Labs (/api/ai/json, scope
   * generate). Bearer (MCP): troca RFC 8693. Sessão de navegador: no Labs, o token da sessão (login sem resource =
   * aud do Labs). Outro recurso (Board, ainda não ligado): refresh com resource, que não gira o refresh. Quando o Board
   * entrar, o token dele ganha cache em memória por sessão (como o trocado do Bearer).
   */
  async function tokenPara(req, recurso = "", escopo = recurso ? undefined : "generate") {
    const bearer = temBearer(req);
    if (bearer) return trocar(bearer, recurso, escopo);
    if (!recurso) return token(req);
    const x = sessao(req);
    if (!cf || !x?.s.rt) throw Object.assign(new Error("Entre de novo com a sua conta da Visant."), { status: 401, codigo: "semSessao" });
    const r = await fetch(`${api}/oauth/token`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cf.abrir(x.s.rt), client_id: CLIENT_ID, resource: recurso, ...(escopo && { scope: escopo }) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw Object.assign(new Error("A conta da Visant não autorizou isso. Entre de novo."), { status: 401, codigo: "semSessao" });
    return d.access_token;
  }

  /** Responde as rotas de login. Devolve true se respondeu. */
  async function rota(req, res, url, { local }) {
    const p = url.pathname, pode = local || nuvem;
    if (p === "/api/auth/visant/eu" && req.method === "GET") return json(res, 200, { disponivel: pode, conta: conta(req) }), true;

    if (p === "/api/auth/visant/sair" && req.method === "POST") {
      const sid = cookie(req, COOKIE_SESSAO);
      if (sid) { const s = ler(); if (s[chave(sid)]) { delete s[chave(sid)]; gravar(s); } }
      const apaga = [COOKIE_SESSAO, ...(nuvem ? DO_ATLAS : [])].map((n) => `${n}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${seguro}`);
      res.writeHead(204, { "set-cookie": apaga, "cache-control": "no-store" }); res.end();
      return true;
    }

    if (p === "/api/auth/visant/entrar" && req.method === "GET") {
      if (!pode) return json(res, 403, { erro: "Entrar com Visant por enquanto só funciona na própria máquina." }), true;
      if (demais(req)) return json(res, 429, { erro: "Muitas tentativas de entrar. Espere um minuto." }), true;
      let volta;
      if (nuvem) volta = `${base}${VOLTA}`;
      else {
        const host = String(req.headers.host || "");
        const porta = host.match(/:(\d+)$/)?.[1];
        // o endereço cadastrado é "localhost": vindo de 127.0.0.1, passa pro localhost antes (o cookie do state é por host)
        if (!/^localhost(:\d+)?$/.test(host)) return ir(res, `http://localhost${porta ? ":" + porta : ""}${p}`), true;
        volta = `http://${host}${VOLTA}`;
      }
      const state = b64url(randomBytes(24)), verifier = b64url(randomBytes(48));
      const selado = cfEstado.cifrar(JSON.stringify({ s: state, v: verifier, volta, exp: agora() + VIDA_ESTADO }));
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: volta, response_type: "code", scope: nuvem ? "identity generate" : "identity", state, code_challenge: desafio(verifier), code_challenge_method: "S256" });
      return ir(res, `${api}/oauth/authorize?${q}`, [`${COOKIE_ESTADO}=${selado}; HttpOnly; SameSite=Lax; Path=${PATH_ESTADO}; Max-Age=${VIDA_ESTADO / 1000}${seguro}`]), true;
    }

    if (p === VOLTA && req.method === "GET") {
      const limpa = `${COOKIE_ESTADO}=; HttpOnly; SameSite=Lax; Path=${PATH_ESTADO}; Max-Age=0${seguro}`;
      const state = url.searchParams.get("state");
      let pend = null;
      try { pend = JSON.parse(cfEstado.abrir(cookie(req, COOKIE_ESTADO))); } catch {} // sem cookie, forjado ou de outra chave: nada
      for (const [k, ate] of usados) if (ate < agora()) usados.delete(k);
      const valido = pend && state && pend.s === state && pend.exp > agora() && !usados.has(state);
      if (valido) { usados.set(state, pend.exp); if (usados.size > MAX_USADOS) usados.delete(usados.keys().next().value); } // state vale uma vez só
      if (url.searchParams.get("error")) return ir(res, `/?visant=${url.searchParams.get("error") === "access_denied" ? "recusado" : "erro"}`, [limpa]), true;
      if (!valido || !url.searchParams.get("code")) return ir(res, "/?visant=erro", [limpa]), true;
      try {
        const r = await fetch(`${api}/oauth/token`, {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
          body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code"), code_verifier: pend.v, client_id: CLIENT_ID, redirect_uri: pend.volta }),
        });
        if (!r.ok) throw new Error(`token ${r.status}`);
        const tk = await r.json();
        if (!tk.access_token) throw new Error("token sem access_token");
        const ui = await fetch(`${api}/oauth/userinfo`, { headers: { authorization: `Bearer ${tk.access_token}`, accept: "application/json" } });
        if (!ui.ok) throw new Error(`userinfo ${ui.status}`);
        const u = await ui.json();
        if (!u?.sub) throw new Error("userinfo sem sub");
        // a chave é o sub (nunca o e-mail). Local: o token sai de escopo aqui e não é gravado. Nuvem: vai cifrado.
        const perfil = perfilDe(u);
        const sid = b64url(randomBytes(32)), s = ler();
        for (const [k, v] of Object.entries(s)) if (!(v.ate > agora())) delete s[k];
        const nova = { perfil, ate: agora() + VIDA_SESSAO };
        s[chave(sid)] = nuvem ? comTokens(nova, tk) : nova; gravar(s);
        return ir(res, "/", [limpa, `${COOKIE_SESSAO}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${VIDA_SESSAO / 1000}${seguro}`]), true;
      } catch (e) {
        console.error("Entrar com Visant falhou:", e.message); // só o status, nunca o token nem o code
        return ir(res, "/?visant=erro", [limpa]), true;
      }
    }
    return false;
  }
  return { rota, conta, token, tokenPara, temBearer, contaBearer, bearerLigado };
}

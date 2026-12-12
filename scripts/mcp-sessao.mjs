// Login da Visant pro MCP do Atlas (agente na máquina falando com o Atlas na nuvem).
// Device flow (RFC 8628) no cliente visant-atlas: a pessoa abre um link, aprova, e o MCP recebe access + refresh token.
// Os tokens ficam cifrados (AES-256-GCM, cofre() do entrar-visant) na pasta local do usuário, nunca no repo nem no
// .env: %LOCALAPPDATA%\visant-atlas no Windows (Local, não Roaming: não viaja com o perfil), $XDG_CONFIG_HOME/visant-atlas
// (ou ~/.config/visant-atlas) no resto. A chave mora num arquivo à parte na mesma pasta: o arquivo de sessão sozinho
// (copiado, anexado, colado) não abre. Quem lê a pasta inteira lê os dois: a proteção de verdade é a permissão da pasta
// do usuário. No Linux/macOS os arquivos saem 0600 (pasta 0700); no Windows o chmod não vale e fica a ACL herdada do perfil.
// O token só vai pro Atlas em que a pessoa entrou (a origem fica gravada junto): ATLAS_URL apontando pra outro lugar não recebe.
// Audiência (RFC 8707): o device flow e o refresh pedem resource=<origem do Atlas>, então o token só vale nesse Atlas (a API do
// Labs e a MCP recusam). O refresh com resource não gira nem devolve refresh_token: o mesmo refresh segue guardado.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { cofre, CLIENT_ID } from "./entrar-visant.mjs";

export const ESCOPO = "identity generate";
const DEVICE = "urn:ietf:params:oauth:grant-type:device_code";

export function pastaConfig(env = process.env) {
  if (env.ATLAS_MCP_DIR) return env.ATLAS_MCP_DIR;
  if (process.platform === "win32" && (env.LOCALAPPDATA || env.APPDATA)) return join(env.LOCALAPPDATA || env.APPDATA, "visant-atlas");
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "visant-atlas");
}
const origem = (u) => new URL(u).origin;
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const form = (o) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams(o) });

/**
 * dir: pasta de config. api: base da Visant. fetch/agora/esperar: injetáveis nos testes.
 */
export function criarSessaoMcp({ dir = pastaConfig(), api = process.env.VISANT_API || "https://api.visantlabs.com", fetch = globalThis.fetch, agora = Date.now, esperar = dorme } = {}) {
  const arqChave = join(dir, "chave"), arqSessao = join(dir, "sessao-mcp");
  const privado = (f) => { try { chmodSync(f, 0o600); } catch {} };
  const grava = (f, txt) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(f + ".tmp", txt, { mode: 0o600 }); renameSync(f + ".tmp", f); privado(f); };
  const cf = () => {
    if (!existsSync(arqChave)) grava(arqChave, randomBytes(32).toString("hex"));
    return cofre(readFileSync(arqChave, "utf8").trim());
  };
  /** { para, sub?, at, atAte, rt } em claro, ou null. */
  const ler = () => { try { return existsSync(arqSessao) ? JSON.parse(cf().abrir(readFileSync(arqSessao, "utf8").trim())) : null; } catch { return null; } };
  const gravar = (s) => grava(arqSessao, cf().cifrar(JSON.stringify(s)));
  const comTokens = (s, tk) => ({ ...s, at: tk.access_token, atAte: agora() + (Number(tk.expires_in) || 3600) * 1000, rt: tk.refresh_token || s.rt });

  /** Device flow. `para`: o Atlas que vai receber o token. `mostrar(link)`: o único que a pessoa vê. */
  async function entrar({ para, mostrar }) {
    const r = await fetch(`${api}/oauth/device/code`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ client_id: CLIENT_ID, scope: ESCOPO, resource: origem(para) }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.device_code || !d.verification_uri_complete) throw new Error(`A Visant recusou o login por dispositivo (${d.error || r.status}).`);
    mostrar(d.verification_uri_complete);
    let intervalo = (Number(d.interval) || 5) * 1000;
    const fim = agora() + (Number(d.expires_in) || 600) * 1000;
    while (agora() < fim) {
      await esperar(intervalo);
      const t = await fetch(`${api}/oauth/token`, form({ grant_type: DEVICE, device_code: d.device_code, client_id: CLIENT_ID }));
      const tk = await t.json().catch(() => ({}));
      if (t.ok && tk.access_token) {
        const s = comTokens({ para: origem(para) }, tk);
        gravar(s); return s;
      }
      if (tk.error === "authorization_pending") continue;
      if (tk.error === "slow_down") { intervalo += 5000; continue; }
      if (tk.error === "access_denied") throw new Error("Login recusado na Visant.");
      if (tk.error === "expired_token") break;
      throw new Error(`A Visant respondeu ${tk.error || t.status} no login.`);
    }
    throw new Error("O link venceu antes da aprovação. Rode de novo.");
  }

  let renovando = null;
  /** Refresh com resource = o Atlas da sessão (token com a aud dele; se vier refresh novo, é gravado na hora). Um de cada vez. */
  function renovar() {
    return (renovando ||= (async () => {
      const s = ler();
      if (!s?.rt) throw new Error("Sem login da Visant no MCP. Rode: npm run mcp:entrar");
      const r = await fetch(`${api}/oauth/token`, form({ grant_type: "refresh_token", refresh_token: s.rt, client_id: CLIENT_ID, resource: s.para }));
      const tk = await r.json().catch(() => ({}));
      if (!r.ok || !tk.access_token) throw new Error("O login da Visant no MCP venceu. Rode: npm run mcp:entrar");
      const n = comTokens(s, tk); gravar(n); return n;
    })().finally(() => { renovando = null; }));
  }

  /** Cabeçalho de autorização pra `url`, se houver login pra aquela origem. Renova antes de vencer. */
  async function autorizacao(url) {
    let s = ler();
    if (!s?.at || s.para !== origem(url)) return null;
    if (!/^https:\/\//.test(s.para) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(s.para)) return null; // nunca manda token em claro pela rede
    if (s.atAte - 60000 <= agora()) s = await renovar();
    return `Bearer ${s.at}`;
  }

  /** fetch com o Bearer da sessão; um 401 do Atlas renova uma vez e tenta de novo. */
  async function pedir(url, opts = {}) {
    const auth = await autorizacao(url);
    const com = (a) => fetch(url, { ...opts, headers: { ...opts.headers, ...(a && { authorization: a }) } });
    const r = await com(auth);
    if (r.status !== 401 || !auth) return r;
    const n = await renovar();
    return com(`Bearer ${n.at}`);
  }

  const sair = () => rmSync(arqSessao, { force: true });
  return { entrar, renovar, autorizacao, pedir, ler, sair, arquivo: arqSessao };
}

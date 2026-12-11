// Conectores: cada ferramenta do usuário entra como um servidor MCP (HTTP ou stdio), declarado em atlas.config.json.
// A chave nunca fica no config: o config guarda só o NOME da variável de ambiente (tokenEnv), e o valor vem do .env.
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { config, NUVEM } from "./lugar.mjs";
import { resolver } from "./receitas.mjs";

const abertos = new Map();

// Na nuvem não há conector: o config é da conta, e um conector rodaria comando ou leria variável do servidor.
export const conector = (id) => { if (NUVEM) return null; const c = config().conectores.find((x) => x.id === id); return c ? resolver(c) : null; };
/** Tem o que precisa pra conectar: o conector existe e, se pede chave, a chave está no ambiente. */
export const pronto = (id) => { const c = conector(id); return !!c && (!c.tokenEnv || !!process.env[c.tokenEnv]); };

async function cliente(id) {
  if (abertos.has(id)) return abertos.get(id);
  const c = conector(id);
  if (!c) throw new Error(`Conector "${id}" não está em atlas.config.json`);
  if (c.tokenEnv && !process.env[c.tokenEnv]) throw new Error(`Falta ${c.tokenEnv} no .env (conector "${id}")`);
  const t = c.url
    ? new StreamableHTTPClientTransport(new URL(c.url), { requestInit: { headers: c.tokenEnv ? { Authorization: `Bearer ${process.env[c.tokenEnv].replace(/^Bearer\s+/i, "")}` } : {} } })
    : new StdioClientTransport({ command: c.comando, args: c.args || [], env: { ...process.env, ...Object.fromEntries(Object.entries(c.env || {}).map(([k, v]) => [k, process.env[v] ?? v])) } });
  const p = (async () => { const cl = new Client({ name: "visant-atlas", version: "0.1.0" }); await cl.connect(t); return cl; })();
  abertos.set(id, p); p.catch(() => abertos.delete(id));
  return p;
}

/** Chama uma ferramenta do conector e devolve o JSON da resposta (ou o texto, se não for JSON). */
export async function chamar(id, ferramenta, args = {}) {
  const res = await (await cliente(id)).callTool({ name: ferramenta, arguments: args });
  const txt = res.content?.find((b) => b.type === "text")?.text ?? "";
  if (res.isError) throw new Error(`${id}/${ferramenta}: ${txt}`);
  try { return JSON.parse(txt); } catch { return txt; }
}

export const ferramentas = async (id) => (await (await cliente(id)).listTools()).tools.map((t) => t.name);
export async function fechar() { for (const p of abertos.values()) (await p.catch(() => null))?.close(); abertos.clear(); }

// npm run connect — adds one of your tools as a connector, step by step:
// pick a recipe → name the env var that holds the key (the key itself stays in .env) → test → preview 5 tasks → save.
import { createInterface } from "node:readline/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ws } from "./lugar.mjs";
const CONFIG_ARQ = ws().configArq;
import { receitas, resolver } from "./receitas.mjs";
import { ferramentas, fechar } from "./mcp.mjs";
import { puxar } from "./sync.mjs";

// Terminal: pergunta interativa. Entrada em pipe (testes, scripts): uma resposta por linha.
const fila = process.stdin.isTTY ? null : readFileSync(0, "utf8").split(/\r?\n/);
const rl = fila ? null : createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, padrao = "") => {
  const txt = padrao ? `${q} [${padrao}] ` : `${q} `;
  const r = fila ? (process.stdout.write(txt + "\n"), fila.shift() ?? "") : await rl.question(txt);
  return r.trim() || padrao;
};

if (!existsSync(CONFIG_ARQ)) { console.log("No workspace yet. Run: npm start (or npm run setup)"); process.exit(1); }
const lista = receitas();
console.log("\nRecipes:");
lista.forEach((r, i) => console.log(`  ${i + 1}. ${r.nome}${r.testado ? "" : "  (not tested yet)"}`));
console.log(`  ${lista.length + 1}. Any other MCP server (URL)`);
const n = Number(await ask("\nWhich one?")) - 1;
const base = lista[n] || { id: null, nome: "MCP server", url: await ask("MCP URL:") };

const id = await ask("Connector id:", base.id || "tool");
const c = { id, ...(base.id && { receita: base.id }) };
if (!base.id) c.url = base.url;
if (base.arquivo !== undefined) c.arquivo = await ask("CSV path (relative to the workspace):", "tarefas.csv");
if (base.url || c.url) {
  if (base.ajuda) console.log(`Key: ${base.ajuda}`);
  const env = await ask("Name of the env var with the key (blank if none):", base.tokenEnv || "");
  if (env) {
    c.tokenEnv = env;
    if (!process.env[env]) console.log(`\n${env} is not set. Add a line to .env:\n  ${env}=...\nThen run npm run connect again.`);
  }
}
for (const [k, v] of Object.entries(base.tarefas?.args || {})) if (String(v).startsWith("<")) (c.tarefas ||= { args: {} }).args[k] = await ask(`${k}:`);

const r = resolver(c);
try {
  if (r.tarefas && (r.arquivo || !r.tokenEnv || process.env[r.tokenEnv])) {
    const salvo = readFileSync(CONFIG_ARQ, "utf8"), cfg = JSON.parse(salvo);
    cfg.conectores = [...(cfg.conectores || []).filter((x) => x.id !== id), c];
    writeFileSync(CONFIG_ARQ, JSON.stringify(cfg, null, 2)); // provisório pro teste
    try {
      if (r.url) console.log(`\nConnected. Tools: ${(await ferramentas(id)).slice(0, 12).join(", ")}…`);
      const itens = await puxar(r);
      console.log(`\nPreview (${itens.length} tasks):`); console.table(itens.slice(0, 5));
    } catch (e) { writeFileSync(CONFIG_ARQ, salvo); throw e; }
    if ((await ask("Save this connector? (y/n)", "y")).toLowerCase().startsWith("n")) { writeFileSync(CONFIG_ARQ, salvo); console.log("Not saved."); }
    else console.log(`Saved. Pull now with: npm run sync -- ${id}`);
  } else {
    const cfg = JSON.parse(readFileSync(CONFIG_ARQ, "utf8"));
    cfg.conectores = [...(cfg.conectores || []).filter((x) => x.id !== id), c];
    writeFileSync(CONFIG_ARQ, JSON.stringify(cfg, null, 2));
    console.log(`Saved "${id}" without testing.`);
  }
} catch (e) { console.error(`\nCould not connect: ${e.message}`); process.exitCode = 1; }
await fechar(); rl?.close();

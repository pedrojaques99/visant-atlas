// npm run doctor: confere tudo o que o Atlas precisa e diz o que fazer quando falta algo.
// Só lê. Nunca imprime o valor de uma chave, só se ela existe.
import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { RAIZ, ws, config } from "./lugar.mjs";
const { raiz: ATLAS, dados: DADOS, configArq: CONFIG_ARQ } = ws();

const PORTA = Number(process.env.PORT) || 5208;
let falhas = 0;
const ok = (t) => console.log(`  ok    ${t}`);
const aviso = (t, como) => console.log(`  --    ${t}${como ? `\n        ${como}` : ""}`);
const erro = (t, como) => { falhas++; console.log(`  FALTA ${t}${como ? `\n        ${como}` : ""}`); };
const tem = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: "utf8", shell: false }); return r.status === 0 ? (r.stdout || r.stderr).trim() : null; };

console.log("\nVisant Atlas doctor\n");

const [maior] = process.versions.node.split(".").map(Number);
maior >= 22 ? ok(`Node ${process.versions.node}`) : erro(`Node 22 or later (you have ${process.versions.node})`, "https://nodejs.org");
existsSync(join(RAIZ, "node_modules", "@modelcontextprotocol")) ? ok("dependencies installed") : erro("dependencies", "npm install");

if (!existsSync(CONFIG_ARQ)) erro(`workspace at ${ATLAS}`, "npm start (or npm run setup) creates it from the example");
else {
  let c;
  try { c = config(); ok(`workspace "${c.org.nome}" at ${ATLAS}`); } catch (e) { erro(`atlas.config.json is not valid JSON`, e.message); }
  const marcas = existsSync(DADOS) ? readdirSync(DADOS).filter((f) => f.endsWith(".json") && !f.startsWith("_")).length : 0;
  marcas ? ok(`${marcas} brand map${marcas > 1 ? "s" : ""}`) : aviso("no brand maps yet", "create one from the studio map, or copy exemplo/dados");
  if (c) {
    const ia = c.ia || {};
    if (!ia.provedor) aviso("AI capture off (optional)", 'set "ia": { "provedor": "anthropic" } in atlas.config.json');
    else if (ia.provedor === "anthropic") ok("AI capture: anthropic (ANTHROPIC_API_KEY or ant auth login)");
    else ia.tokenEnv && !process.env[ia.tokenEnv] ? erro(`AI capture: ${ia.tokenEnv} is not set`, "add it to .env") : ok(`AI capture: ${ia.provedor}`);
    for (const k of c.conectores || []) {
      const nome = k.id || k.receita;
      k.tokenEnv && !process.env[k.tokenEnv] ? erro(`connector ${nome}: ${k.tokenEnv} is not set`, "add it to .env") : ok(`connector ${nome}`);
    }
    if (!(c.conectores || []).length) aviso("no connectors (optional)", "npm run connect");
  }
}
existsSync(join(RAIZ, ".env")) ? ok(".env present") : aviso("no .env (optional until you add a key)", "npm run setup copies .env.example");

const resp = await fetch(`http://127.0.0.1:${PORTA}/api/eu`).then((r) => r.ok).catch(() => null);
resp ? ok(`Atlas running at http://localhost:${PORTA}`) : aviso(`Atlas not running on port ${PORTA}`, "npm start");

const py = ["python3", "python", "py"].map((p) => [p, tem(p, ["-c", "import PIL; print(PIL.__version__)"])]).find(([, v]) => v);
py ? ok(`Python with Pillow ${py[1]} (thumbnails, logos, avatars)`) : aviso("Python + Pillow not found (optional, only for thumbnails, logos and avatars)", "pip install pillow");
tem("gitleaks", ["version"]) ? ok("gitleaks (secret scan before push)") : aviso("gitleaks not installed (optional, CI runs it)", "https://github.com/gitleaks/gitleaks#installing");
tem("claude", ["--version"]) ? ok("Claude Code found: opening this folder offers the atlas MCP (.mcp.json)") : aviso("Claude Code not found (optional, for agents)");

console.log(falhas ? `\n${falhas} thing${falhas > 1 ? "s" : ""} to fix above.\n` : "\nAll set.\n");
process.exit(falhas ? 1 : 0);

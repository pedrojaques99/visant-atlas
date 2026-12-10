// First run: copies exemplo/ into the workspace (ATLAS_DIR) and sets the organization name.
// npm run init -- "Studio name"   (never overwrites an existing workspace)
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ, ATLAS, CONFIG_ARQ } from "./lugar.mjs";

if (existsSync(CONFIG_ARQ)) { console.log(`A workspace already exists at ${ATLAS}. Nothing changed.`); process.exit(0); }
cpSync(join(RAIZ, "exemplo"), ATLAS, { recursive: true });
const nome = process.argv.slice(2).join(" ").trim();
if (nome) { const c = JSON.parse(readFileSync(CONFIG_ARQ, "utf8")); c.org.nome = nome; writeFileSync(CONFIG_ARQ, JSON.stringify(c, null, 2)); }
console.log(`Workspace created at ${ATLAS} with 2 example brands.
Next: npm run dev  ->  http://localhost:${process.env.PORT || 5208}
Connect your tools: npm run connect`);

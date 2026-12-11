// Preparo de primeira vez, sem perguntas: cria o workspace a partir do exemplo e o .env a partir do .env.example.
// Nunca sobrescreve nada que já exista. Usado por `npm start` e por `npm run setup`.
import { cpSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ, ATLAS, CONFIG_ARQ } from "./lugar.mjs";

export function preparar({ nome, quieto = false } = {}) {
  const feito = [];
  const [maior] = process.versions.node.split(".").map(Number);
  if (maior < 20) throw new Error(`Atlas needs Node 20 or later (you have ${process.versions.node}). Get it at https://nodejs.org`);
  if (!existsSync(join(RAIZ, "node_modules", "@modelcontextprotocol"))) throw new Error("Dependencies are missing. Run: npm install");
  if (!existsSync(CONFIG_ARQ)) {
    cpSync(join(RAIZ, "exemplo"), ATLAS, { recursive: true });
    if (nome) { const c = JSON.parse(readFileSync(CONFIG_ARQ, "utf8")); c.org.nome = nome; writeFileSync(CONFIG_ARQ, JSON.stringify(c, null, 2)); }
    feito.push(`workspace created at ${ATLAS} with 2 fictional example brands`);
  }
  if (!existsSync(join(RAIZ, ".env")) && existsSync(join(RAIZ, ".env.example"))) {
    copyFileSync(join(RAIZ, ".env.example"), join(RAIZ, ".env"));
    feito.push(".env created from .env.example (everything in it is optional)");
  }
  if (!quieto) for (const f of feito) console.log(`  + ${f}`);
  return feito;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  try {
    const f = preparar({ nome: process.argv.slice(2).join(" ").trim() });
    if (!f.length) console.log("Already set up. Nothing changed.");
    console.log("Next: npm start   (or npm run doctor to check everything)");
  } catch (e) { console.error(e.message); process.exit(1); }
}

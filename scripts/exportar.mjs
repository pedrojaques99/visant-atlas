#!/usr/bin/env node
// npm run exportar [-- saida.zip]: zip do workspace local, no formato que a nuvem importa
// (menu da conta → "Importar workspace (.zip)"). Sem sessões, convites nem temporários: as mesmas regras do servidor.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ws } from "./lugar.mjs";
import { zipar } from "./pacote-workspace.mjs";

const saida = resolve(process.argv[2] || `atlas-workspace-${new Date().toISOString().slice(0, 10)}.zip`);
const fora = [], zip = zipar(ws().raiz, fora);
writeFileSync(saida, zip);
console.log(`${saida} (${(zip.length / 1e6).toFixed(2)} MB) do workspace ${ws().raiz}`);
if (fora.length) console.log(`Ficaram de fora (o formato só leva atlas.config.json, dados/*.json, imagens em midia/ e texto em docs/):\n  ${fora.join("\n  ")}`);

// Link pessoal: npm run convite -- <pessoa> [--revogar]. Imprime o link UMA vez; o arquivo guarda só o hash.
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { hashToken } from "./acessos.mjs";
import { ws } from "./lugar.mjs";
const ARQ = join(ws().dados, "_acessos.json");
const [pessoa, flag] = process.argv.slice(2);
const a = JSON.parse(readFileSync(ARQ, "utf8"));
if (!pessoa || !a.pessoas[pessoa]) { console.error(`Pessoa desconhecida. Opções: ${Object.keys(a.pessoas).join(", ")}`); process.exit(1); }
a.tokens ||= {};
let token;
if (flag === "--revogar") delete a.tokens[pessoa];
else { token = randomBytes(32).toString("base64url"); a.tokens[pessoa] = { hash: hashToken(token), criado: new Date().toISOString().slice(0, 10) }; }
const tmp = ARQ + ".tmp"; writeFileSync(tmp, JSON.stringify(a, null, 2)); renameSync(tmp, ARQ);
console.log(token ? `Link de ${pessoa} (guarde, não aparece de novo):\n  ${process.env.ATLAS_URL || "http://localhost:5208"}/?t=${token}` : `Acesso de ${pessoa} revogado.`);

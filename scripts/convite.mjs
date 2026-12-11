// Link pessoal: npm run invite -- <pessoa> [--revogar | --cargo <cargo>]. Imprime o link UMA vez; o arquivo guarda só o hash.
// Pessoa nova precisa de --cargo. A mesma regra vale pro dono pela tela (POST /api/convites).
import { convidar, revogar } from "./acessos.mjs";
import { lerAcessos, gravarAcessos } from "./identidade.mjs";
const [pessoa, flag, valor] = process.argv.slice(2);
const a = lerAcessos();
let token;
try { if (flag === "--revogar") revogar(a, pessoa); else token = convidar(a, pessoa, { cargo: flag === "--cargo" ? valor : undefined }); }
catch (e) { console.error(e.message); process.exit(1); }
gravarAcessos(a);
console.log(token ? `Link de ${pessoa} (guarde, não aparece de novo):\n  ${process.env.ATLAS_URL || "http://localhost:5208"}/?t=${token}` : `Acesso de ${pessoa} revogado.`);

#!/usr/bin/env node
// npm run mcp:entrar: login da Visant pro MCP do Atlas falar com o Atlas na nuvem (device flow).
//   ATLAS_URL   o Atlas (padrão https://atlas.visantlabs.com)
//   --sair      apaga o login guardado
// Os tokens ficam cifrados na pasta de config do usuário (scripts/mcp-sessao.mjs), nunca no repo.
import { criarSessaoMcp } from "./mcp-sessao.mjs";

const ATLAS = (process.env.ATLAS_URL || "https://atlas.visantlabs.com").replace(/\/$/, "");
const s = criarSessaoMcp();

if (process.argv.includes("--sair")) { s.sair(); console.log("Login do MCP apagado."); process.exit(0); }

try {
  await s.entrar({ para: ATLAS, mostrar: (link) => console.log(`Abra e aprove na Visant:\n\n  ${link}\n\nEsperando a aprovação…`) });
  const r = await s.pedir(`${ATLAS}/api/eu`);
  const eu = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(eu.erro || `o Atlas respondeu ${r.status}`);
  console.log(`Pronto. O MCP entra em ${ATLAS} como ${eu.cargoNome || eu.cargo}${eu.workspace ? ` (workspace ${eu.workspace.slice(0, 8)}…)` : ""}.`);
  console.log("Registre o MCP com a mesma ATLAS_URL:  claude mcp add atlas -e ATLAS_URL=" + ATLAS + " -- node <repo>/scripts/atlas-mcp.mjs");
} catch (e) { console.error(e.message); process.exit(1); }

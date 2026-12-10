// Gera ui/icones.json: o catálogo do Phosphor enxuto (nome + tags + categorias) pro seletor de ícone.
// Uso: npm run icones. A versão fica fixa aqui e no carregador da UI.
import { writeFileSync } from "node:fs";
const VERSAO = "2.1.1";
const fonte = await fetch(`https://unpkg.com/@phosphor-icons/core@${VERSAO}/dist/index.mjs`).then((r) => r.text());
const { icons } = await import("data:text/javascript;base64," + Buffer.from(fonte).toString("base64"));
const lista = icons.map((i) => [i.name, [...new Set([...i.tags.filter((t) => !t.startsWith("*")), ...i.categories])].join(" ")]);
writeFileSync(new URL("../ui/icones.json", import.meta.url), JSON.stringify({ versao: VERSAO, icones: lista }));
console.log(`ui/icones.json: ${lista.length} ícones`);

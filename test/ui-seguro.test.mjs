// node:test: a regra de URL/cor da tela (ui/seguro.mjs) e duas travas no código da página: todo src/href/style que
// interpola dado passa por srcImg/hrefLink/esc/corCss, e todo ${…} de template que vira HTML passa por um helper
// aprovado (esc e afins, ou cru() pra HTML montado por outro template conferido). Também a pasta do login do MCP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { imgValida, linkValido, corValida, slugValido } from "../ui/seguro.mjs";
import { pastaConfig } from "../scripts/mcp-sessao.mjs";
import { RAIZ } from "./_servidor.mjs";
import { templates, semLiterais, topo } from "./_templates.mjs";

test("URL and color rules", () => {
  for (const u of ["/midia/orla/a.png", "https://x.example/a.jpg", "data:image/png;base64,iVBOR="]) assert.ok(imgValida(u), u);
  for (const u of ["javascript:alert(1)", "http://x.example/a.png", "data:text/html,<script>", "data:image/svg+xml;utf8,<svg onload=alert(1)>", '/midia/a.png" onerror="x', "//evil.example/a.png", 42]) assert.ok(!imgValida(u), String(u));
  assert.ok(linkValido("https://linear.app/x") && linkValido("http://intranet/x"));
  for (const u of ["javascript:alert(1)", " javascript:alert(1)", "JaVaScRiPt:x", "data:text/html,x", "https://a/\"x"]) assert.ok(!linkValido(u), u);
  for (const c of ["#fff", "#0c0c0cff", "oklch(70% 0.1 200)", "oklch(0.7 0.1 200 / 50%)"]) assert.ok(corValida(c), c);
  for (const c of ["red;background:url(https://x)", "url(x)", "#ggg", "expression(alert(1))"]) assert.ok(!corValida(c), c);
  assert.ok(slugValido("orla") && !slugValido("orla&no=x") && !slugValido("../x"));
});

test("the page code never interpolates data raw into src, href or style", () => {
  const app = readFileSync(join(RAIZ, "ui", "app.mjs"), "utf8");
  const cru = [...app.matchAll(/(src|href)="[^"]*\$\{(?!(srcImg|hrefLink|esc)\()/g)].map((m) => app.slice(m.index, m.index + 60));
  assert.deepEqual(cru, []);
  const estilo = [...app.matchAll(/style="[^"]*\$\{(?!(corCss\(|cru\(ESTADO_TAREFA\[|esc\(im\.natural))/g)].map((m) => app.slice(m.index, m.index + 60));
  assert.deepEqual(estilo, []);
  assert.ok(!/\son[a-z]+="/.test(app), "no inline event handler in generated HTML");
});

// Helpers que devolvem texto seguro pra HTML (ou HTML já conferido, no caso de cru); t() vale se as variáveis valem.
const AJUDA = /^(esc|srcImg|hrefLink|corCss|fmtData|dinheiro|cru|num|CSS\.escape)\(/;
// Template que é argumento direto destes não vira HTML por herança (é chave, seletor ou texto a escapar).
const NAO_HTML = /(^|[^\w.$])(esc|srcImg|hrefLink|corCss|num|t|CSS\.escape)\(\s*$/;
const fechaNoFim = (e) => { let p = 0; for (let i = 0; i < e.length; i++) { if (e[i] === "(") p++; else if (e[i] === ")" && --p === 0) return i === e.length - 1; } return false; };
function interpolacaoSegura(e) {
  e = e.trim();
  if (e === "" || e === '""' || /^-?\d+(\.\d+)?$/.test(e) || /^[\w.$]+\.length$/.test(e)) return true;
  if (e.startsWith("(") && fechaNoFim(e)) return interpolacaoSegura(e.slice(1, -1));
  const q = topo(e, "?"); if (q.length > 1) return topo(q.slice(1).join("?"), ":").every(interpolacaoSegura);
  for (const op of ["||", "??", "+"]) { const p = topo(e, op); if (p.length > 1) return p.every(interpolacaoSegura); }
  const a = topo(e, "&&"); if (a.length > 1) return interpolacaoSegura(a.at(-1));
  if (AJUDA.test(e) && fechaNoFim(e.slice(e.indexOf("(")))) return true;
  // lista.map((x) => `<…>`).join(""): o template do callback é conferido à parte
  if (/^[\w.$]+\.map\((\([^()]*\)|[\w$]+)\s*=>\s*""\s*\)\.join\(""\)$/.test(e)) return true;
  if (/^t\(/.test(e) && fechaNoFim(e.slice(1))) { // t("chave", { x: <seguro> }): a chave é literal (ou ternário de literais)
    const args = topo(e.slice(2, -1), ","), obj = args.slice(1).join(",").trim();
    const chave = (k) => k.trim() === '""' || (topo(k, "?").length > 1 && topo(topo(k, "?").slice(1).join("?"), ":").every(chave));
    return chave(args[0]) && (!obj || topo(obj.replace(/^\{|\}$/g, ""), ",").every((kv) => { const [k, ...v] = topo(kv, ":"); return interpolacaoSegura(v.length ? v.join(":") : k); }));
  }
  return false;
}

test("every ${…} in a page template that builds HTML goes through an approved helper", () => {
  const arquivos = ["app.mjs", "direcao.mjs", "boot.js", "filtros-ui.mjs", "acoes.mjs", "ranque.mjs", "paleta.mjs", "menu-contexto.mjs", "ajuda.mjs", "camadas.mjs", "camada-dom.mjs", "trazer.mjs", "uso.mjs"];
  const cruas = [];
  for (const a of arquivos) {
    const ts = templates(readFileSync(join(RAIZ, "ui", a), "utf8"));
    const html = (t) => /<[a-z!/]|="[^"]*\u0000/i.test(t.estatico) || (t.pai && !NAO_HTML.test(t.exprDoPai) && html(t.pai));
    for (const t of ts) if (html(t)) for (const x of t.exprs) if (!interpolacaoSegura(semLiterais(x))) cruas.push(`${a}:${t.linha}: \${${x.slice(0, 80)}}`);
  }
  assert.deepEqual(cruas, []);
  // e a trava trava: uma interpolação crua num template de HTML é pega
  const ruim = templates("el.innerHTML = `<b>${d.valor}</b>${esc(x)}`;")[0];
  assert.deepEqual(ruim.exprs.map(semLiterais).map(interpolacaoSegura), [false, true]);
});

test("money formatting only formats numbers", async () => {
  const app = readFileSync(join(RAIZ, "ui", "app.mjs"), "utf8");
  const linha = app.match(/^const dinheiro = .*$/m)[0];
  const dinheiro = new Function("LANG", linha.replace("const dinheiro = ", "return "))("pt-BR");
  assert.equal(dinheiro('<img src=x onerror=alert(1)>'), "");
  assert.equal(dinheiro("1000"), "");
  assert.match(dinheiro(1000), /1\.000/);
});

test("the MCP login lives in Local AppData on Windows, not Roaming", { skip: process.platform !== "win32" }, () => {
  assert.equal(pastaConfig({ LOCALAPPDATA: "C:\\L", APPDATA: "C:\\R" }), join("C:\\L", "visant-atlas"));
});

test("the vendored libs in ui/vendor match the pinned npm packages", { skip: !existsSync(join(RAIZ, "node_modules", "force-graph")) }, async () => {
  const { conferirLibs } = await import("../scripts/vendor-libs.mjs");
  assert.deepEqual(conferirLibs(), [], "npm run vendor:libs");
});

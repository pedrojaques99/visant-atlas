// node:test: a regra de URL/cor da tela (ui/seguro.mjs) e uma trava no código da página: todo src/href/style que
// interpola dado passa por srcImg/hrefLink/esc/corCss. Também a pasta do login do MCP (Local, não Roaming).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { imgValida, linkValido, corValida, slugValido } from "../ui/seguro.mjs";
import { pastaConfig } from "../scripts/mcp-sessao.mjs";
import { RAIZ } from "./_servidor.mjs";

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
  const estilo = [...app.matchAll(/style="[^"]*\$\{(?!(corCss\(|ESTADO_TAREFA\[|im\.natural))/g)].map((m) => app.slice(m.index, m.index + 60));
  assert.deepEqual(estilo, []);
  assert.ok(!/\son[a-z]+="/.test(app), "no inline event handler in generated HTML");
});

test("the MCP login lives in Local AppData on Windows, not Roaming", { skip: process.platform !== "win32" }, () => {
  assert.equal(pastaConfig({ LOCALAPPDATA: "C:\\L", APPDATA: "C:\\R" }), join("C:\\L", "visant-atlas"));
});

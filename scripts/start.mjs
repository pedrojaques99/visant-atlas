// npm start: prepara o que faltar, confere a porta, sobe o Atlas e abre o navegador.
// --no-open (ou CI / ATLAS_NO_OPEN=1) não abre o navegador.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { RAIZ } from "./lugar.mjs";
import { preparar } from "./setup.mjs";

const PORTA = Number(process.env.PORT) || 5208, URL = `http://localhost:${PORTA}`;
const abrir = !process.argv.includes("--no-open") && !process.env.CI && !process.env.ATLAS_NO_OPEN;

try { preparar(); } catch (e) { console.error(e.message); process.exit(1); }

const livre = await new Promise((ok) => {
  const s = createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true)));
  s.listen(PORTA);
});
if (!livre) {
  const atlas = await fetch(`${URL}/api/eu`).then((r) => r.ok).catch(() => false);
  console.log(atlas
    ? `Atlas is already running at ${URL}`
    : `Port ${PORTA} is taken by another program. Pick another one: PORT=5209 npm start  (PowerShell: $env:PORT=5209; npm start)`);
  if (atlas && abrir) navegador(URL);
  process.exit(atlas ? 0 : 1);
}

const srv = spawn(process.execPath, [join(RAIZ, "server.mjs")], { stdio: "inherit", env: process.env });
srv.on("exit", (c) => process.exit(c ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => srv.kill(s));

if (abrir) {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${URL}/api/eu`).then((r) => r.ok).catch(() => false)) { navegador(URL); break; }
    await new Promise((r) => setTimeout(r, 200));
  }
}

function navegador(url) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

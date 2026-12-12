// Sobe o server.mjs numa porta livre (PORT=0) e lê a porta do log. `parar()` mata o processo e espera ele sair.
// `log()`: tudo o que o servidor escreveu (stdout + stderr) até agora.
import { spawn } from "node:child_process";
import { join } from "node:path";

export const RAIZ = join(import.meta.dirname, "..");
export function subirServidor(env) {
  const srv = spawn(process.execPath, [join(RAIZ, "server.mjs")], { env: { ...process.env, PORT: "0", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  const parar = () => new Promise((ok) => { if (srv.exitCode !== null || srv.signalCode) return ok(); srv.once("exit", () => ok()); srv.kill(); });
  return new Promise((ok, erro) => {
    const t = setTimeout(() => { parar(); erro(new Error(`server did not start:\n${log}`)); }, 60000); // partida a frio no Z: leva ~21 s
    srv.stderr.on("data", (c) => (log += c));
    srv.stdout.on("data", (c) => {
      log += c; const m = log.match(/localhost:(\d+)/);
      if (m) { clearTimeout(t); srv.stdout.removeAllListeners("data"); srv.stdout.on("data", (c) => (log += c)); ok({ srv, base: `http://127.0.0.1:${m[1]}`, porta: Number(m[1]), parar, log: () => log }); }
    });
    srv.once("exit", (c) => { clearTimeout(t); erro(new Error(`server exited (${c}):\n${log}`)); });
  });
}

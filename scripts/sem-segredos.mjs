// npm run check:secrets — run before every push. Two checks:
// 1. Your private workspace leaks into public files? It reads the names of your brands, clients and people from
//    the workspace (never hardcoded here) and searches every file git would publish.
// 2. Client secrets of the Visant resource servers (VISANT_ATLAS_CLIENT_SECRET, ...) with a real value in a public file.
// 3. Secrets: runs gitleaks when installed (https://github.com/gitleaks/gitleaks); CI runs it on every PR.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { RAIZ, ws } from "./lugar.mjs";

const PULA = new Set(["node_modules", ".git", "workspace"]);
const BINARIO = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip)$/i;
// Catálogo gerado de terceiros (nomes de ícones do Phosphor, que podem coincidir com nomes de clientes): não é texto nosso.
const TERCEIROS = new Set(["ui/icones.json", "package-lock.json"]);

function publicados() {
  try { return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); }
  catch { // sem git ainda: anda na pasta pulando o que o .gitignore sempre ignora
    const out = [], anda = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (PULA.has(f) || f === ".env" || /^\.env\./.test(f) && f !== ".env.example") continue; statSync(p).isDirectory() ? anda(p) : out.push(relative(RAIZ, p).replaceAll("\\", "/")); } };
    anda(RAIZ); return out;
  }
}

function termosPrivados(dados = ws().dados, cfgArq = ws().configArq) {
  const t = new Set(), add = (s) => { s = String(s || "").replace(/[®™]/g, "").trim(); if (s.length >= 5) t.add(s.toLowerCase()); };
  if (!existsSync(dados)) return t;
  for (const f of readdirSync(dados).filter((f) => f.endsWith(".json"))) {
    const d = JSON.parse(readFileSync(join(dados, f), "utf8"));
    if (f === "_board.json") {
      for (const c of d.clientes || []) { add(c.nome); (c.busca || []).forEach(add); }
      for (const p of d.pessoas || []) { add(p.nome); (p.casa || []).forEach(add); }
      for (const x of d.tarefas || []) { const pre = String(x.id).match(/^([A-Z]{2,})-\d+$/)?.[1]; if (pre) t.add(pre.toLowerCase() + "-"); } // prefixo de issue (ex.: ABC-) vale mesmo curto
    } else if (!f.startsWith("_")) {
      add(d.marca);
      for (const n of d.nos || []) if (n.tipo === "pessoa") add(n.titulo);
    }
  }
  for (const s of JSON.stringify(existsSync(cfgArq) ? readFileSync(cfgArq, "utf8") : "").match(/https?:\/\/[a-z0-9.-]+/gi) || []) add(new URL(s.replace(/\\$/, "")).hostname);
  // o que o próprio projeto público usa como nome não conta
  for (const livre of ["visant", "visant atlas", "visant labs", "visant board", "visant.co", "localhost", "example.com"]) t.delete(livre);
  return t;
}

// nomes do exemplo/ são fictícios e públicos de propósito
const doExemplo = termosPrivados(join(RAIZ, "exemplo", "dados"), join(RAIZ, "exemplo", "atlas.config.json"));
const arquivos = publicados(), termos = [...termosPrivados()].filter((x) => !doExemplo.has(x));
const achados = [];
for (const f of arquivos) {
  if (BINARIO.test(f) || TERCEIROS.has(f)) continue;
  // o endereço público do repositório (package.json → repository) pode citar o dono
  const txt = readFileSync(join(RAIZ, f), "utf8").toLowerCase().replace(/github\.com\/[\w-]+\/visant-atlas/g, "github.com/<owner>/visant-atlas");
  for (const termo of termos) {
    const m = new RegExp(`(^|[^a-z0-9])${termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").exec(txt);
    if (m) achados.push(`${f}:${txt.slice(0, m.index).split("\n").length + (m[1] === "\n" ? 1 : 0)}  "${termo}"`);
  }
}
// segredo de cliente da Visant com valor (env, docker -e, objeto com string): o .env.example leva só o nome, vazio
const SEGREDO_CLIENTE = /VISANT_[A-Z_]*CLIENT_SECRET(?:=([^\s.<$"'`][^\s"'`]{7,})|\s*:\s*["'`]([^"'`]{8,})["'`])/;
const segredos = [];
for (const f of arquivos) {
  if (BINARIO.test(f) || TERCEIROS.has(f)) continue;
  readFileSync(join(RAIZ, f), "utf8").split("\n").forEach((l, i) => { if (SEGREDO_CLIENTE.test(l)) segredos.push(`${f}:${i + 1}`); });
}
if (segredos.length) { console.error(`\nVisant client secret with a value in public files (keep it only in .env / the host's env):\n  ${segredos.join("\n  ")}`); process.exitCode = 1; }
console.log(`${arquivos.length} files to publish, ${termos.length} private names checked`);
// imagens e PDFs não dá pra ler por nome: fora do exemplo fictício e dos ícones da UI, não sobem
const MIDIA = /\.(png|jpe?g|webp|gif|avif|heic|pdf|psd|ai|fig|mp4|mov)$/i;
const midiaSolta = arquivos.filter((f) => MIDIA.test(f) && !/^(exemplo|ui)\//.test(f));
if (midiaSolta.length) { console.error(`\nImages or documents outside exemplo/ and ui/ (they may show client work):\n  ${midiaSolta.join("\n  ")}`); process.exitCode = 1; }
if (achados.length) { console.error(`\nPrivate names in public files:\n  ${achados.join("\n  ")}`); process.exitCode = 1; }
else console.log("No private names found.");

try { execFileSync("gitleaks", ["dir", RAIZ, "--no-banner", "--redact", "--config", join(RAIZ, ".gitleaks.toml")], { stdio: "inherit" }); }
catch (e) { if (e.code === "ENOENT") console.log("gitleaks not installed: secret scan skipped here (CI runs it)."); else process.exitCode = 1; }

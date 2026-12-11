// Roda um script Python com o interpretador que existir (python3 no Mac/Linux, python ou py no Windows).
// node scripts/py.mjs scripts/miniaturas.py [args...]
import { spawnSync } from "node:child_process";

const [script, ...args] = process.argv.slice(2);
for (const py of ["python3", "python", "py"]) {
  const r = spawnSync(py, [script, ...args], { stdio: "inherit" });
  if (r.error?.code === "ENOENT" || r.status === 9009) continue; // 9009: atalho da Microsoft Store sem Python
  process.exit(r.status ?? 1);
}
console.error("Python not found. Install Python 3 and Pillow (pip install pillow); these scripts are optional.");
process.exit(1);

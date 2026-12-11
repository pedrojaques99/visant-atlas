import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const roda = (dir, ...args) => spawnSync(process.execPath, ["scripts/setup.mjs", ...args], { encoding: "utf8", env: { ...process.env, ATLAS_DIR: dir } });

test("setup creates the workspace from the example once, and never overwrites it", () => {
  const base = mkdtempSync(join(tmpdir(), "atlas-setup-")), dir = join(base, "ws");
  try {
    const r = roda(dir, "Estudio", "Teste");
    assert.equal(r.status, 0, r.stderr);
    const cfg = JSON.parse(readFileSync(join(dir, "atlas.config.json"), "utf8"));
    assert.equal(cfg.org.nome, "Estudio Teste");
    assert.ok(existsSync(join(dir, "dados", "orla.json")));
    const de_novo = roda(dir, "Outro");
    assert.match(de_novo.stdout, /Nothing changed/);
    assert.equal(JSON.parse(readFileSync(join(dir, "atlas.config.json"), "utf8")).org.nome, "Estudio Teste");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

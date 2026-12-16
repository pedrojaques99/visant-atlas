// node:test: uso e gasto (scripts/uso.mjs): medir() junta o que os provedores anotaram numa linha por ação; resumoUso agrega.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { noWorkspace } from "../scripts/lugar.mjs";
import { medir, anotar, lerUso, resumoUso, arqUso } from "../scripts/uso.mjs";

test("medir: soma o gasto de várias chamadas numa linha; erro também vira linha; fora de medir, anotar não faz nada", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "uso-")); mkdirSync(join(raiz, "dados"));
  await noWorkspace(raiz, async () => {
    anotar({ creditos: 99 }); // solto: ignorado
    const r = await medir({ tipo: "imagens:ler", mapa: "roane", quem: "Lia", cargo: "membro" }, async () => {
      anotar({ provedor: "visant", modelo: "m1", creditos: 2, tokensIn: 100, tokensOut: 20 });
      await new Promise((ok) => setTimeout(ok, 5));
      anotar({ provedor: "visant", creditos: 1, tokensIn: 50, tokensOut: 10 }); // o contexto atravessa o await
      return { lidas: 3 };
    });
    assert.deepEqual(r, { lidas: 3 });
    await assert.rejects(medir({ tipo: "extrair", mapa: "roane", quem: "Rui" }, async () => { throw Object.assign(new Error("x"), { codigo: "semCreditos" }); }));
    await medir({ tipo: "imagens:ler", mapa: "orla", quem: "Lia" }, async () => ({ lidas: 0, erro: "semSessao" }));
    appendFileSync(arqUso(), "linha quebrada\n");
    const evs = lerUso();
    assert.equal(evs.length, 3, "linha quebrada é pulada");
    assert.equal(evs[0].creditos, 3); assert.equal(evs[0].tokensIn, 150); assert.equal(evs[0].chamadas, 2); assert.equal(evs[0].itens, 3); assert.equal(evs[0].modelo, "m1"); assert.equal(evs[0].ok, true);
    assert.equal(evs[1].ok, false); assert.equal(evs[1].erro, "semCreditos"); assert.equal(evs[2].ok, false);
    const s = resumoUso(evs);
    assert.deepEqual([s.total.acoes, s.total.creditos, s.total.falhas, s.total.tokens], [3, 3, 2, 180]);
    assert.equal(s.membro[0].chave, "Lia"); assert.equal(s.membro[0].creditos, 3); assert.equal(s.membro[0].acoes, 2);
    assert.deepEqual(s.tipo.map((x) => x.chave), ["imagens:ler", "extrair"]);
    assert.equal(lerUso({ agora: Date.now() + 40 * 864e5 }).length, 0, "fora do período");
    assert.ok(readFileSync(arqUso(), "utf8").split("\n")[0].includes('"quem":"Lia"'));
  });
});

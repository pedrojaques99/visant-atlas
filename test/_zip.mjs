// Zip cru pros testes de importação: dá pra mentir no tamanho declarado, guardar sem compressão e apontar duas
// entradas pros mesmos dados, coisas que nenhuma biblioteca honesta escreve.
// entradas: [{ nome, dados(Buffer), metodo: 0|8, declarado?, comprimido? (deflate pronto), offsetDe? (índice da entrada cujos dados reusar) }]
import { deflateRawSync, crc32 } from "node:zlib";

export function zipCru(entradas) {
  const partes = [], central = [], locais = []; let off = 0;
  for (const e of entradas) {
    if (e.offsetDe !== undefined) { locais.push(locais[e.offsetDe]); continue; }
    const nome = Buffer.from(e.nome, "utf8"), metodo = e.metodo ?? 0, cru = e.dados ?? Buffer.alloc(0);
    const comp = e.comprimido ?? (metodo === 8 ? deflateRawSync(cru) : cru);
    const crc = e.crc ?? (crc32(cru) >>> 0), usz = e.declarado ?? cru.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(metodo, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(usz, 22); lh.writeUInt16LE(nome.length, 26);
    locais.push({ off, crc, csz: comp.length, usz, metodo });
    partes.push(lh, nome, comp); off += 30 + nome.length + comp.length;
  }
  const inicio = off;
  entradas.forEach((e, i) => {
    const L = locais[e.offsetDe ?? i], nome = Buffer.from(e.nome, "utf8"), ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8);
    ch.writeUInt16LE(L.metodo, 10); ch.writeUInt32LE(L.crc, 16); ch.writeUInt32LE(L.csz, 20); ch.writeUInt32LE(L.usz, 24);
    ch.writeUInt16LE(nome.length, 28); ch.writeUInt32LE(L.off, 42);
    central.push(ch, nome); off += 46 + nome.length;
  });
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(entradas.length, 8); fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(off - inicio, 12); fim.writeUInt32LE(inicio, 16);
  return Buffer.concat([...partes, ...central, fim]);
}

// Lê os template literals de um arquivo JS: pra cada um, o texto estático, as expressões ${…} e o template pai
// (quando ele está dentro do ${…} de outro). Scanner pequeno (strings, comentários, regex por heurística, aninhamento):
// o bastante pro código da página, sem trazer um parser de JS como dependência.
export function templates(src) {
  const achados = [], pilha = [];
  let i = 0;
  const regexPode = (j) => {
    let k = j - 1; while (k >= 0 && /\s/.test(src[k])) k--;
    return k < 0 || /[(,=:[!&|?{};+\-*%<>~^]/.test(src[k]) || /(^|[^\w$])(return|typeof|case|of|in)$/.test(src.slice(Math.max(0, k - 7), k + 1));
  };
  function codigo(dentroDeExpr) {
    let prof = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === "/" && src[i + 1] === "/") { const n = src.indexOf("\n", i); i = n < 0 ? src.length : n; continue; }
      if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2) + 2; continue; }
      if (c === "'" || c === '"') { i++; while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1; i++; continue; }
      if (c === "`") { template(); continue; }
      if (c === "/" && regexPode(i)) {
        i++; let classe = false;
        while (i < src.length && (src[i] !== "/" || classe)) { if (src[i] === "\\") i++; else if (src[i] === "[") classe = true; else if (src[i] === "]") classe = false; i++; }
        i++; continue;
      }
      if (c === "{") prof++;
      if (c === "}") { if (prof === 0 && dentroDeExpr) return i; prof--; }
      i++;
    }
    return i;
  }
  function template() {
    const t = { estatico: "", exprs: [], pai: pilha.at(-1)?.t || null, exprDoPai: pilha.at(-1) ? src.slice(pilha.at(-1).ini, i) : "", linha: src.slice(0, i).split("\n").length };
    achados.push(t); i++;
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\") { t.estatico += src.slice(i, i + 2); i += 2; continue; }
      if (src[i] === "$" && src[i + 1] === "{") {
        i += 2; const ini = i;
        pilha.push({ t, ini }); const fim = codigo(true); pilha.pop();
        t.exprs.push(src.slice(ini, fim)); t.estatico += "\u0000"; i = fim + 1; continue;
      }
      t.estatico += src[i++];
    }
    i++;
  }
  codigo(false);
  return achados;
}

/** Troca strings e templates de uma expressão por "" (os templates aninhados são conferidos à parte). */
export function semLiterais(e) {
  let i = 0;
  const str = () => { const c = e[i++]; while (i < e.length && e[i] !== c) i += e[i] === "\\" ? 2 : 1; i++; };
  const tpl = () => { i++; while (i < e.length && e[i] !== "`") { if (e[i] === "\\") { i += 2; continue; } if (e[i] === "$" && e[i + 1] === "{") { i += 2; cod(); i++; continue; } i++; } i++; };
  const cod = () => { let p = 0; while (i < e.length) { const c = e[i]; if (c === "'" || c === '"') { str(); continue; } if (c === "`") { tpl(); continue; } if (c === "{") p++; if (c === "}") { if (!p) return; p--; } i++; } };
  let out = "";
  while (i < e.length) { const c = e[i]; if (c === "'" || c === '"') { str(); out += '""'; continue; } if (c === "`") { tpl(); out += '""'; continue; } out += c; i++; }
  return out.trim();
}

/** Divide no nível de topo (fora de parênteses, colchetes e chaves) pelo separador. */
export function topo(e, sep) {
  const partes = []; let prof = 0, ini = 0;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if ("([{".includes(c)) prof++; else if (")]}".includes(c)) prof--;
    else if (prof === 0 && e.startsWith(sep, i) && !(sep === "?" && (e[i + 1] === "?" || e[i + 1] === "." || e[i - 1] === "?")) && !(sep === ":" && false)) { partes.push(e.slice(ini, i)); ini = i + sep.length; i += sep.length - 1; }
  }
  partes.push(e.slice(ini));
  return partes.map((p) => p.trim());
}

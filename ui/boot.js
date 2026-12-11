// Boot (era inline no index.html; saiu pro CSP não precisar de script inline).
// Boot: os dados saem já, em paralelo com o download do motor do grafo (o módulo lá embaixo só roda depois dele).
(() => {
  const q = new URLSearchParams(location.search), s = q.get("mapa") || "agencia";
  const j = (u) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${u}: ${r.status}`))));
  // idioma: ?lang= → localStorage atlas.lang → navegador (pt* = pt-BR) → en
  const norm = (l) => (/^pt/i.test(l || "") ? "pt-BR" : /^en/i.test(l || "") ? "en" : null);
  let guardado = null; try { guardado = localStorage.getItem("atlas.lang"); } catch {}
  const lang = norm(q.get("lang")) || norm(guardado) || (/^pt/i.test(navigator.language || "") ? "pt-BR" : "en");
  if (norm(q.get("lang"))) try { localStorage.setItem("atlas.lang", lang); } catch {}
  document.documentElement.lang = lang;
  // tema: ?tema= → localStorage atlas.tema → padrão (escuro). Tema novo = um bloco :root[data-tema=…] no CSS + uma entrada em TEMAS.
  const TEMAS = ["padrao", "caderno"], tq = q.get("tema");
  let tg = null; try { tg = localStorage.getItem("atlas.tema"); } catch {}
  const tema = TEMAS.includes(tq) ? tq : TEMAS.includes(tg) ? tg : "padrao";
  if (TEMAS.includes(tq)) try { localStorage.setItem("atlas.tema", tema); } catch {}
  if (tema !== "padrao") document.documentElement.dataset.tema = tema;
  // nuvem sem sessão (o servidor marca <html data-fora>): só o idioma; o resto pede login
  if (document.documentElement.matches("[data-fora], [data-convite]")) { const nada = Promise.reject(new Error("fora")); window.__boot = { fora: true, eu: nada, icones: nada, i18n: j(`/ui/i18n/${lang}.json`) }; for (const p of Object.values(window.__boot)) p.catch?.(() => {}); return; }
  const mapa = j(`/api/mapa/${s}`);
  window.__boot = { mapa, eu: j("/api/eu"), icones: j("/api/icones"), indice: j("/api/indice"), ag: s === "agencia" ? mapa : j("/api/mapa/agencia"), i18n: j(`/ui/i18n/${lang}.json`) };
  for (const p of Object.values(window.__boot)) p.catch(() => {}); // quem espera trata o erro
})();

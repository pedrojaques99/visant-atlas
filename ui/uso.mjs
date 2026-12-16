// Uso e gasto (PLAN-uso.md): o que a IA e a ingestão gastaram, por membro, tipo, mapa e dia. Lê /api/uso.
// Anatomia de cada linha: rótulo, o número que decide (créditos, ou ações quando não há crédito), a régua (ações · tokens · falhas)
// e a barra: a fatia daquela linha no total. Cor só na falha.
export function criarUso({ t, esc, cru, dialogo, toast }) {
  const fmt = (n, d = 0) => Number(n || 0).toLocaleString(document.documentElement.lang || "pt-BR", { maximumFractionDigits: d });
  const un = (n, k) => t(Number(n) === 1 ? `usage.${k}1` : `usage.${k}`); // 1 ação, 2 ações
  const rotTipo = (k) => { const x = t(`usage.t.${k}`); return x === `usage.t.${k}` ? k : x; };

  function linhas(lista, total, chaveRot = (k) => k) {
    if (!lista.length) return `<p class="usoVazio">${esc(t("usage.none"))}</p>`;
    const base = total.creditos ? "creditos" : "acoes", max = Math.max(...lista.map((x) => x[base]), 1);
    return `<ol class="usoLinhas">${cru(lista.slice(0, 12).map((x) => `<li>
      <span class="usoRot" title="${esc(chaveRot(x.chave))}">${esc(chaveRot(x.chave))}</span>
      <b class="usoVal">${esc(fmt(x[base]))}<small>${esc(un(x[base], base === "creditos" ? "credits" : "actions"))}</small></b>
      <span class="usoQual">${esc([fmt(x.acoes) + " " + un(x.acoes, "actions"), x.tokens ? fmt(x.tokens / 1000, 1) + "k tokens" : "", x.falhas ? t("usage.fails", { n: x.falhas }) : ""].filter(Boolean).join(" · "))}</span>
      <span class="usoBarra" aria-hidden="true"><i style="width:${esc(Math.max(2, Math.round((x[base] / max) * 100)))}%"></i>${x.falhas ? `<i class="falha" style="width:${esc(Math.round((x.falhas / Math.max(x.acoes, 1)) * (x[base] / max) * 100))}%"></i>` : ""}</span>
    </li>`).join(""))}</ol>`;
  }
  function dias(lista, total) {
    if (lista.length < 2) return "";
    const base = total.creditos ? "creditos" : "acoes", max = Math.max(...lista.map((x) => x[base]), 1);
    return `<div class="usoDias" role="img" aria-label="${esc(t("usage.byDay"))}">${cru(lista.map((x) => `<i title="${esc(`${x.chave}: ${fmt(x[base])} ${t(base === "creditos" ? "usage.credits" : "usage.actions")}`)}" style="height:${esc(Math.max(4, Math.round((x[base] / max) * 100)))}%"></i>`).join(""))}</div>`;
  }
  async function abrir(periodo = 30) {
    const r = await fetch(`/api/uso?dias=${periodo}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!r) return toast(t("usage.fail"));
    const T = r.total, abas = [7, 30, 90].map((d) => `<button class="aba" data-dias="${esc(d)}" ${d === periodo ? "aria-current" : ""}>${esc(t("usage.days", { n: d }))}</button>`).join("");
    const kpi = (rot, val, qual) => `<div class="usoKpi"><small>${esc(rot)}</small><b>${esc(val)}</b>${qual ? `<span>${esc(qual)}</span>` : ""}</div>`;
    const html = `<div class="uso">
      <p class="usoDe">${esc(r.todos ? t("usage.scopeAll") : t("usage.scopeMe", { x: r.eu || "" }))}</p>
      <div class="usoKpis">
        ${cru(kpi(t("usage.kActions"), fmt(T.acoes), T.itens ? t("usage.items", { n: fmt(T.itens) }) : ""))}
        ${cru(kpi(t("usage.kCredits"), fmt(T.creditos, 1), !T.creditos && r.provedor.some((x) => x.chave.startsWith("visant")) ? t("usage.notCharged") : t("usage.visantAi")))}
        ${cru(kpi(t("usage.kTokens"), (T.tokens >= 1000 ? fmt(T.tokens / 1000, 1) + "k" : fmt(T.tokens)), T.usd ? t("usage.usd", { n: fmt(T.usd, 2) }) : ""))}
        ${cru(kpi(t("usage.kFails"), fmt(T.falhas), T.acoes ? fmt((T.falhas / T.acoes) * 100) + "%" : ""))}
      </div>
      ${cru(dias(r.dia, T))}
      <div class="usoGrade">
        ${r.todos ? `<section><h3>${esc(t("usage.byMember"))}</h3>${cru(linhas(r.membro, T))}</section>` : ""}
        <section><h3>${esc(t("usage.byType"))}</h3>${cru(linhas(r.tipo, T, rotTipo))}</section>
        <section><h3>${esc(t("usage.byMap"))}</h3>${cru(linhas(r.mapa, T))}</section>
        <section><h3>${esc(t("usage.byProvider"))}</h3>${cru(linhas(r.provedor, T))}</section>
      </div>
    </div>`;
    dialogo(t("usage.title"), html, abas);
    document.querySelectorAll("#dlg [data-dias]").forEach((b) => (b.onclick = () => abrir(+b.dataset.dias)));
  }
  return { abrir };
}

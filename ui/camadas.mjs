// Liga as três camadas (paleta, menu de contexto, ajuda) ao app. O app.mjs entrega só os ganchos (`host`); o resto mora aqui e em acoes.mjs.
// Teclado: o tinykeys (vendorizado) liga o que o registro marca com `atalhos`; os atalhos antigos (0, F, 1–9, Esc) seguem no app.mjs.
import { tinykeys } from "./vendor/tinykeys.mjs";
import { ACOES, atalhosParaLigar, lerNoDaUrl } from "./acoes.mjs";
import { criarPaleta } from "./paleta.mjs";
import { criarMenu } from "./menu-contexto.mjs";
import { criarAjuda } from "./ajuda.mjs";

export { lerNoDaUrl };

const MAC = /Mac|iPod|iPhone|iPad/.test(globalThis.navigator?.platform || "");
// teclas sem modificador não valem enquanto a pessoa digita (a busca do topo, um campo do painel, um formulário)
const digitando = (e) => !!e.target.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]") || !!e.target.isContentEditable;

/** host: { t, EU, slug, $, mapa(), AG(), visao(), selecionado(), marcaUnica(), focoNo(), noGrafo(), marcas(), nos(), glifo, rotuloTipo, irPrevia, G, fixos(), … } */
export function iniciarCamadas(host) {
  const app = {
    abrirPaleta: (texto) => paleta.abrir(texto), abrirAjuda: () => ajuda.abrir(),
    dialogoAberto: () => host.$("dlg").open || document.querySelector("dialog.camada[open]") !== null,
    trocarVisao: host.trocarVisao, setMarca: host.setMarca, mostrarTudo: host.mostrarTudo, irPrevia: host.irPrevia, irPara: host.irPara, toast: host.toast,
    alternarTema: () => host.$("btnTema")?.click(), // o botão de tema mora no dock do perfil (topo)
    alternarIdioma: () => host.$("btnIdioma")?.click(),
    alternarFoco: () => (host.focoNo() ? host.sairFoco() : host.selecionado() && host.focar(host.selecionado().id)),
    abrirNo: (no) => host.abrir(no), trocarIcone: (no) => host.trocarIcone(no),
    colab: (acao, no, arg) => host.colab(acao, no, arg), mencoes: () => host.mencoes?.() || [], ocultos: () => host.ocultos?.() || [],
    focarNo: (id) => { const n = host.mapa().nos.find((x) => x.id === id); if (n) { host.abrir(n); host.focar(id); } },
    noNoMapa: (id) => host.mapa().nos.some((n) => n.id === id),
    fixado: (id) => !!host.fixos()[id],
    temFixos: () => Object.keys(host.fixos()).length > 0,
    soltarTodos: () => { for (const id of Object.keys(host.fixos())) { const n = host.G.graphData().nodes.find((x) => x.id === id); if (n) host.liberar(n); } },
    soltar: (no) => host.liberar(host.G.graphData().nodes.find((x) => x.id === no.id) || no),
    abrirUrl: (url) => window.open(url, "_blank", "noopener"),
    novaNota: (d) => host.novaNota(d), desfazer: () => host.desfazer(), refazer: () => host.refazer(),
    espacar: (f) => host.espacar(f), reorganizar: () => host.reorganizar(), fisica: () => host.fisica(), lerImagens: () => host.lerImagensIA(),
    abrirMapa: (slug) => { location.search = `?mapa=${encodeURIComponent(slug)}`; },
    copiar: async (url) => { try { await navigator.clipboard.writeText(url); host.toast(host.t("acao.copiado")); } catch { host.toast(url); } },
    temZip: () => !!host.$("btnZip"), exportar: () => host.$("btnZip")?.click(), importar: () => host.$("btnImportar")?.click(),
  };
  const contexto = () => {
    const mapa = host.mapa(), EU = host.EU;
    return {
      t: host.t, mac: MAC, permite: EU.permite, eu: EU, agencia: !!mapa.agencia, slug: host.slug, visao: host.visao(), noGrafo: host.noGrafo(),
      selecionado: host.selecionado(), filtroMarca: host.marcaUnica(), filtrosApi: window.atlasFiltros, filtros: !!window.atlasFiltros?.aplicar,
      origem: location.origin + location.pathname, nos: host.nos(), marcas: host.marcas(), rotuloTipo: host.rotuloTipo, app,
    };
  };
  const paleta = criarPaleta({ contexto, glifo: host.glifo });
  const ajuda = criarAjuda({ contexto });
  const menu = criarMenu({
    contexto,
    resolver: (id, onde) => (onde === "marca" ? host.AG()?.nos.find((n) => n.id === id) : null) || host.mapa().nos.find((n) => n.id === id),
    posicaoDoSelecionado: () => {
      const s = host.selecionado(); if (!s || !host.noGrafo() || !Number.isFinite(s.x)) return null;
      const p = host.G.graph2ScreenCoords(s.x, s.y), r = host.$("grafo").getBoundingClientRect();
      return { no: s, x: r.left + p.x, y: r.top + p.y };
    },
  });
  host.$("grafo").addEventListener("contextmenu", (e) => e.preventDefault()); // o menu do navegador não tem nada pro canvas; nó e fundo ficam sem ele

  // tinykeys: um só ouvinte pro que o registro liga. `$mod+k` vale até dentro de um campo; as teclas soltas (/ ?) só fora dele.
  const porId = new Map(ACOES.map((a) => [a.id, a]));
  const mapaDeTeclas = {};
  for (const [atalho, id] of atalhosParaLigar()) {
    mapaDeTeclas[atalho] = (e) => {
      if (app.dialogoAberto() || ((!atalho.includes("$mod") || porId.get(id).campo === false) && digitando(e))) return; // dentro da paleta o próprio campo trata (Ctrl+K fecha)
      e.preventDefault(); porId.get(id).executar(contexto(), null);
    };
  }
  tinykeys(window, mapaDeTeclas, { ignore: (e) => e.repeat || e.isComposing });

  return { menuNo: (n, ev) => menu.abrirNoGrafo(n, ev), menuFundo: (ev) => menu.abrirNoFundo(ev), paleta, ajuda };
}

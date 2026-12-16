#!/usr/bin/env node
// MCP do Atlas: deixa um agente (Claude ou outro) ler o grafo de uma marca e operar nele.
// É uma camada fina sobre a API HTTP do próprio Atlas: as permissões, a poda por cargo e a escrita
// atômica continuam no servidor, num lugar só. Nada aqui lê o workspace direto.
//
//   ATLAS_URL   onde o Atlas roda (padrão http://127.0.0.1:5208; na máquina do dono = admin)
//   ATLAS_TOKEN token de convite de uma pessoa (vira o cookie atlas_t): o agente vê só o que ela vê
//   Nuvem: ATLAS_URL=https://atlas.visantlabs.com + `npm run mcp:entrar` uma vez (login da Visant, device flow).
//          O MCP manda o token da Visant (Bearer) e renova sozinho. ATLAS_WORKSPACE: id do workspace de um convite
//          aceito por esta conta (sem convite aceito lá, o Atlas ignora e abre o seu).
//
// Registrar no Claude Code:  claude mcp add atlas -- node <repo>/scripts/atlas-mcp.mjs
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { EIXOS, resumoArvore } from "../ui/direcao.mjs";
import { criarSessaoMcp } from "./mcp-sessao.mjs";

const BASE = (process.env.ATLAS_URL || "http://127.0.0.1:5208").replace(/\/$/, "");
const headers = { "content-type": "application/json", ...(process.env.ATLAS_TOKEN ? { cookie: `atlas_t=${process.env.ATLAS_TOKEN}` } : {}), ...(process.env.ATLAS_WORKSPACE ? { "x-atlas-workspace": process.env.ATLAS_WORKSPACE } : {}) };
const sessao = criarSessaoMcp(); // sem login guardado pra esta ATLAS_URL, é um fetch comum

async function api(caminho, metodo = "GET", corpo) {
  let r;
  try { r = await sessao.pedir(BASE + caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined }); }
  catch (e) { throw new Error(/mcp:entrar/.test(e.message) ? e.message : `O Atlas não está rodando em ${BASE} (npm start no repo do Atlas).`); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && ["semSessao", "tokenInvalido"].includes(j.codigo)) throw new Error(`O Atlas em ${BASE} pede login da Visant. Rode: ATLAS_URL=${BASE} npm run mcp:entrar`);
  if (j.codigo === "boardFora") throw new Error("O board (Linear) não respondeu; nada mudou. Tente de novo mais tarde.");
  if (!r.ok) throw new Error(j.erro || `Atlas respondeu ${r.status}`);
  return j;
}

const texto = (o) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o, null, 1) }] });
const falha = (e) => ({ content: [{ type: "text", text: e.message }], isError: true });
const seguro = (fn) => async (args) => { try { return await fn(args); } catch (e) { return falha(e); } };

// O grafo inteiro é grande e cheio de coordenada; o agente precisa do sentido: o que vale, o que é proibido, o que falta.
const decisao = (n) => ({ id: n.id, titulo: n.titulo, oque: n.oque || undefined, porque: n.porque || undefined, resposta: n.resposta || undefined, quem: n.quem || undefined, quando: n.quando || undefined });
function resumo(mapa) {
  const nos = mapa.nos, vig = nos.filter((n) => n.tipo === "decisao" && n.status === "vigente");
  const raiz = nos.find((n) => n.raiz) || {};
  return {
    marca: raiz.titulo, sobre: raiz.texto || undefined,
    vetos: vig.filter((n) => n.forca === "restricao" && n.classe !== "fonte").map(decisao),
    gosto: vig.filter((n) => n.forca !== "restricao" && n.classe !== "fonte").map(decisao),
    fontesDaVerdade: vig.filter((n) => n.classe === "fonte").map(decisao),
    emAberto: nos.filter((n) => n.status === "aberta").map(decisao),
    elementos: nos.filter((n) => n.tipo === "elemento").map((n) => ({ id: n.id, titulo: n.titulo, oque: n.oque || n.texto || undefined, cores: n.cores })),
    referencias: nos.filter((n) => n.tipo === "referencia").map((n) => ({ id: n.id, titulo: n.titulo, porque: n.porque || n.texto || undefined, url: n.url })),
    pecas: nos.filter((n) => n.tipo === "peca").map((n) => ({ id: n.id, titulo: n.titulo, status: n.status })),
    tarefas: nos.filter((n) => n.tipo === "tarefa").map((n) => ({ id: n.id, titulo: n.titulo, estado: n.estado, prazo: n.prazo, atrasada: n.atrasada || undefined, resp: n.respNome })),
  };
}

const server = new McpServer({ name: "visant-atlas", version: "0.1.0" });
const marca = z.string().describe('Slug da marca, como em atlas_marcas (ex.: "orla")');

server.registerTool("atlas_marcas", {
  description: "Lista as marcas que este acesso vê no Visant Atlas, com o slug pra usar nas outras ferramentas.",
  inputSchema: z.object({}),
}, seguro(async () => texto((await api("/api/indice")).map((m) => ({ slug: m.slug, marca: m.marca, sobre: m.raiz?.texto })))));

server.registerTool("atlas_marca", {
  description: "O cérebro de uma marca: vetos (o que é proibido), gosto, fontes da verdade, decisões em aberto, elementos, referências, peças e tarefas. Leia antes de propor naming, paleta, layout ou qualquer peça da marca.",
  inputSchema: z.object({ marca }),
}, seguro(async ({ marca: m }) => texto(resumo(await api(`/api/mapa/${encodeURIComponent(m)}`)))));

server.registerTool("atlas_buscar", {
  description: "Procura um termo em títulos, textos e respostas de todas as marcas visíveis (ex.: \"dourado\", \"tipografia\", \"Hermès\").",
  inputSchema: z.object({ termo: z.string().min(2) }),
}, seguro(async ({ termo }) => {
  const q = termo.toLowerCase(), achados = [];
  for (const { slug } of await api("/api/indice")) {
    if (slug === "agencia") continue;
    const mapa = await api(`/api/mapa/${slug}`).catch(() => null); if (!mapa) continue;
    for (const n of mapa.nos) if (`${n.titulo} ${n.oque || ""} ${n.porque || ""} ${n.texto || ""} ${n.resposta || ""}`.toLowerCase().includes(q))
      achados.push({ marca: slug, id: n.id, tipo: n.tipo, classe: n.classe, status: n.status, titulo: n.titulo });
  }
  return texto(achados.length ? achados.slice(0, 60) : `Nada com "${termo}".`);
}));

server.registerTool("atlas_em_aberto", {
  description: "Decisões esperando resposta (de uma marca, ou de todas): o que trava o trabalho agora.",
  inputSchema: z.object({ marca: marca.optional() }),
}, seguro(async ({ marca: m }) => {
  const slugs = m ? [m] : (await api("/api/indice")).map((x) => x.slug).filter((s) => s !== "agencia");
  const out = [];
  for (const s of slugs) { const mapa = await api(`/api/mapa/${s}`).catch(() => null); if (mapa) for (const n of mapa.nos) if (n.status === "aberta") out.push({ marca: s, ...decisao(n) }); }
  return texto(out.length ? out : "Nenhuma decisão em aberto.");
}));

server.registerTool("atlas_referencias_brief", {
  description: "Monta o briefing de busca de referências de uma marca a partir do gosto e dos vetos dela, e lista as referências que ela já tem. Use o resultado numa busca de referências (ex.: Visant reference-search) e mostre as candidatas pra pessoa: esta ferramenta não grava nada.",
  inputSchema: z.object({ marca, foco: z.string().optional().describe("O que está sendo procurado agora (ex.: \"tipografia do naming\")") }),
}, seguro(async ({ marca: m, foco }) => {
  const r = resumo(await api(`/api/mapa/${encodeURIComponent(m)}`));
  return texto({
    buscar: [foco, ...r.gosto.map((d) => d.titulo)].filter(Boolean),
    evitar: r.vetos.map((d) => d.titulo),
    jaTem: r.referencias.map((x) => x.titulo),
    regra: "Descartar candidata que bata num item de 'evitar' ou repita 'jaTem'. Só registrar o que a pessoa aceitar.",
  });
}));

server.registerTool("atlas_registrar_decisao", {
  description: "Registra uma decisão no grafo da marca (gosto ou fonte da verdade). Use só com a decisão dita pela pessoa ou tirada de um documento dela, nunca inventada. Status 'aberta' vira uma pergunta pro time.",
  inputSchema: z.object({
    marca, titulo: z.string().max(80), oque: z.string(), porque: z.string().optional(),
    classe: z.enum(["gosto", "fonte"]).default("gosto"), forca: z.enum(["preferencia", "restricao"]).default("preferencia"),
    status: z.enum(["vigente", "aberta"]).default("vigente"), quem: z.string().optional().describe("Quem decidiu"), fonte: z.string().optional().describe("De onde veio (reunião, e-mail, arquivo)"),
    alvos: z.array(z.string()).optional().describe("ids de nós que a decisão afeta"),
  }),
}, seguro(async ({ marca: m, ...d }) => { const r = await api(`/api/mapa/${encodeURIComponent(m)}/decisao`, "POST", { ...d, via: "agente" }); return texto({ registrada: decisao(r.no) }); }));

server.registerTool("atlas_responder", {
  description: "Responde uma decisão em aberto: ela passa a valer com a resposta. Use só com a resposta dada pela pessoa.",
  inputSchema: z.object({ marca, id: z.string(), resposta: z.string(), classe: z.enum(["gosto", "fonte"]).optional() }),
}, seguro(async ({ marca: m, id, resposta, classe }) => {
  const r = await api(`/api/mapa/${encodeURIComponent(m)}/no/${encodeURIComponent(id)}`, "PATCH", { status: "vigente", resposta, decididaEm: new Date().toISOString().slice(0, 10), ...(classe ? { classe } : {}) });
  return texto({ respondida: decisao(r.no) });
}));

server.registerTool("atlas_mover_tarefa", {
  description: "Muda o status de uma tarefa no board (Linear). review = em aprovação, doing = em progresso, scheduled = agendado, done = concluído.",
  inputSchema: z.object({ id: z.string().describe("Identificador da tarefa (ex.: ABC-123)"), para: z.enum(["review", "doing", "scheduled", "done"]) }),
}, seguro(async ({ id, para }) => texto(await api(`/api/board/tarefa/${encodeURIComponent(id)}/estado`, "POST", { para }))));

server.registerTool("atlas_trazer", {
  description: "Traz um link (página ou imagem direta) pro mapa da marca como referência: o Atlas lê título, descrição e imagem da página, tira a paleta e devolve onde ela parece morar (projetos, elementos, peças, conceitos, referências parecidas), com o motivo. Sem 'ligar' ela fica ligada só à marca. Mostre as relações à pessoa e chame de novo com 'ligar' (ids que ela aceitou) pra gravar; não ligue por conta própria.",
  inputSchema: z.object({
    marca, url: z.string().url().describe("http(s): página ou imagem"),
    ligar: z.array(z.string()).max(12).optional().describe("ids aceitos pela pessoa (das relações devolvidas na primeira chamada)"),
  }),
}, seguro(async ({ marca: m, url, ligar }) => {
  const r = await api(`/api/mapa/${encodeURIComponent(m)}/trazer`, "POST", { url });
  const ligadas = ligar?.length ? (await api(`/api/mapa/${encodeURIComponent(m)}/ligar`, "POST", { de: r.no.id, para: ligar })).ligadas : [];
  return texto({
    no: { id: r.no.id, titulo: r.no.titulo, url: r.no.url, img: r.no.img || undefined, cores: r.no.imgCores?.slice(0, 5) },
    jaEstava: r.duplicado || undefined,
    relacoes: r.relacoes.map((x) => ({ id: x.id, titulo: x.titulo, tipo: x.tipo, motivos: x.motivos, forte: x.forte || undefined })),
    ligadas,
  });
}));

server.registerTool("atlas_direcao", {
  description: "A árvore de direção de arte de uma marca: por eixo (conceito, cor, tipografia, logo, imagem, grafismo, matéria, voz), o que vale, as regras, o que está em aberto, o que foi trocado, as referências, e os eixos ainda sem direção. Cada item vem com o id. Leia antes de criar qualquer peça visual da marca ou de sugerir direção.",
  inputSchema: z.object({ marca }),
}, seguro(async ({ marca: m }) => texto(resumoArvore(await api(`/api/mapa/${encodeURIComponent(m)}`)))));

server.registerTool("atlas_sugerir", {
  description: "Propõe galhos novos na árvore de direção de arte. Entram como sugestão: a pessoa aceita (vira decisão ligada à base) ou descarta (fica lembrada pra não voltar) na visão Direção do Atlas. Leia atlas_direcao antes. Cada sugestão precisa de base: 1 a 3 ids de decisões ou referências que a justificam; sem base ela é recusada. Nunca contradiga uma regra.",
  inputSchema: z.object({
    marca,
    sugestoes: z.array(z.object({
      titulo: z.string().max(80), oque: z.string().describe("A direção, concreta e aplicável numa peça"),
      porque: z.string().describe("Como ela sai da base"), eixo: z.enum(EIXOS.map((e) => e.id)),
      base: z.array(z.string()).min(1).max(3).describe("ids de decisões ou referências da árvore"),
    })).min(1).max(6),
  }),
}, seguro(async ({ marca: m, sugestoes }) => { const r = await api(`/api/mapa/${encodeURIComponent(m)}/sugestao`, "POST", { sugestoes }); return texto({ sugeridas: r.novas.map((s) => ({ titulo: s.titulo, eixo: s.eixo, base: s.base })), onde: "Visão Direção do Atlas: a pessoa aceita ou descarta." }); }));

await server.connect(new StdioServerTransport());

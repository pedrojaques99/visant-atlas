// Atualiza dados/_board.json a partir do MCP do visant-board.
// Mantém o que é configuração à mão: clientes (busca, mapa, cor, logo), pessoas (casa) e a `liga` de cada tarefa.
// Uso: npm run board   (conector "board" no atlas.config.json; chave no .env)
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { chamar } from "./board-mcp.mjs";
import { conector } from "./mcp.mjs";
import { ws } from "./lugar.mjs";

const arqBoard = () => join(ws().dados, "_board.json");
const numero = (v) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const FECHADO = /^(done|feito|concluíd|cancel|arquiv)/i;
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/@.*/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Junta o retrato atual com o que veio do board. Pura: dá pra testar sem rede. */
/** Equipe de um cliente = os Responsáveis das tasks do projeto no board (client_context.membros). O board manda: o Atlas espelha.
 *  Campo ausente = leitura falhou ou cliente sem projeto: fica a equipe que havia. [] = projeto sem responsável: esvazia.
 *  A pessoa casa pelo e-mail (chave estável entre os apps); o nome é só exibição e reserva pra quem ainda não tem e-mail. */
export function equipeDoBoard(membros, pessoaId, atual) {
  if (!Array.isArray(membros)) return atual;
  const ids = membros.map((m) => (typeof m === "string" ? pessoaId(m) : pessoaId(m?.nome || m?.email, m?.email))).filter(Boolean);
  return [...new Set(ids)];
}

const semAcento = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[®™]/g, "").trim();
/** Junta os projetos ativos do board na lista de clientes: casa pelo id do board, depois pelo nome; cliente novo entra.
 *  A equipe de um cliente é a união dos Responsáveis dos projetos dele (`_membros`, usado e apagado no sincronizar). Pura. */
export function clientesDosProjetos(clientes, projetos) {
  const out = clientes.map((c) => ({ ...c }));
  for (const p of projetos) {
    if (!p?.client_id || !p.nome_cliente) continue;
    const n = semAcento(p.nome_cliente);
    let c = out.find((x) => x.boardId === p.client_id || x.ficha?.boardId === p.client_id)
      || out.find((x) => [x.nome, ...(x.busca || [])].some((b) => b && semAcento(b) === n));
    if (!c) { c = { id: slug(p.nome_cliente) || p.client_id.slice(0, 8), nome: p.nome_cliente, busca: [p.nome_cliente] }; out.push(c); }
    c.boardId = p.client_id;
    if (!Array.isArray(p.membros)) { if (c._membros === undefined) c._membros = undefined; continue; } // leitura falhou: não mexe
    c._membros = [...(c._membros || []), ...p.membros];
  }
  return out;
}

export function montar(atual, { agenda, porCliente, jobs }) {
  const pessoas = atual.pessoas.map((p) => ({ ...p }));
  const pessoa = (nome, email) => {
    if (!nome && !email) return null;
    if (!email && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(nome || "")) email = nome; // o Linear às vezes dá só o e-mail como nome
    const em = email?.trim().toLowerCase();
    const porEmail = em && pessoas.find((p) => (p.emails || []).includes(em));
    if (porEmail) return porEmail.id;
    // pelo nome, só quem ainda não tem e-mail: dois "Pedro" com e-mails diferentes são duas pessoas (o board decide quem é quem pelo e-mail)
    const p = nome && pessoas.find((p) => !(em && p.emails?.length) && (p.casa || [p.nome]).some((c) => nome.toLowerCase().includes(c.toLowerCase())));
    if (p) { if (em) p.emails = [em]; return p.id; } // aprende o e-mail na primeira vez; daí em diante casa só por ele
    nome ||= email;
    const novo = { id: slug(nome) || "sem-nome", nome: nome.replace(/@.*/, ""), papel: "freelancer", casa: [nome], ...(em ? { emails: [em] } : {}) };
    pessoas.push(novo); return novo.id;
  };
  const ligaAntiga = Object.fromEntries(atual.tarefas.filter((t) => t.liga).map((t) => [t.id, t.liga]));
  const tarefas = new Map();
  const add = (t, cliente) => {
    if (!t?.identifier || FECHADO.test(t.state || "")) return;
    if (tarefas.has(t.identifier) && !cliente) return; // a versão com cliente ganha
    tarefas.set(t.identifier, { id: t.identifier, uid: t.id, cliente, titulo: t.title, estado: t.state, resp: pessoa(t.assignee), prazo: t.dueDate || null, url: t.url, ...(ligaAntiga[t.identifier] ? { liga: ligaAntiga[t.identifier] } : {}) });
  };
  for (const [cliente, lista] of Object.entries(porCliente)) for (const t of lista) add(t, cliente);
  const nomes = atual.clientes.map((c) => ({ id: c.id, busca: (c.busca || [c.nome]).map((b) => b.toLowerCase()) }));
  const clienteDeJob = (nome) => (nome && nomes.find((c) => c.busca.some((b) => nome.toLowerCase().includes(b)))?.id) || null;
  // a agenda não diz o cliente: tenta pelo título ("Orla, vídeo de Natal")
  for (const t of [...(agenda.atrasadas || []), ...(agenda.vencem_hoje || []), ...(agenda.proximos_dias || [])]) add(t, clienteDeJob(t.title));
  const jobsOut = (jobs || []).filter((j) => ["Iniciar", "Doing"].includes(j.status) && (clienteDeJob(j.cliente_nome) || clienteDeJob(j.job)))
    .map((j) => ({ id: `job-${j.id.slice(0, 8)}`, cliente: clienteDeJob(j.cliente_nome) || clienteDeJob(j.job), titulo: j.job, status: j.status, data: j.data_job }));
  return { ...atual, sincronizado: new Date().toISOString().slice(0, 10), pessoas, jobs: jobsOut, tarefas: [...tarefas.values()], _pessoa: pessoa };
}

// Endereço do board pros links: a origem da URL do conector "board" (receita visant-board).
const BOARD = (() => { try { return new URL(conector("board").url).origin; } catch { return ""; } })();
const contato = (desc) => desc?.match(/^Contato:\s*(.+)$/m)?.[1]?.trim() || null;

/** Ficha do cliente com tudo que o board sabe dele: cadastro, comercial, contratos, peças, propostas e links. Pura. */
export function ficha(cliente, { ctx, deals = [], jobs = [], propostas = [] }) {
  const c = ctx?.cliente;
  const termos = [...(cliente.busca || []), cliente.nome.replace(/®/g, ""), c?.nome_cliente, ...(ctx?.aliases || [])].filter(Boolean).map((t) => t.toLowerCase());
  const casa = (s) => !!s && termos.some((t) => s.toLowerCase().includes(t));
  const meusDeals = deals.filter((d) => (c && d.client?.id === c.id) || casa(d.name));
  const idsDeal = new Set(meusDeals.map((d) => d.id));
  const links = [];
  if (c) links.push({ tipo: "board", rotulo: "Cliente no board", url: `${BOARD}/admin/clients/${c.id}` });
  for (const p of ctx?.linear_projects || []) links.push({ tipo: "linear", rotulo: p.project_name, url: `${BOARD}/linear/${p.project_id}` });
  for (const a of ctx?.arquivos || []) links.push({ tipo: a.kind === "figma" ? "figma" : "drive", rotulo: a.label || a.kind, url: a.url, principal: !!a.is_primary });
  const contratos = jobs.filter((j) => casa(j.cliente_nome) || casa(j.job)).sort((a, b) => (b.data_job || "").localeCompare(a.data_job || ""))
    .map((j) => ({ id: j.id, titulo: j.job, tipo: j.tipo, status: j.status, pgto: j.pgto, inicio: j.data_job, fim: j.end_date, horas: numero(j.horas_contratadas), contrato: j.contrato_status, figma: j.figma_file, link: j.link }));
  for (const j of contratos) { if (j.figma) links.push({ tipo: "figma", rotulo: j.titulo, url: j.figma }); if (j.link) links.push({ tipo: "drive", rotulo: j.titulo, url: j.link }); }
  const props = propostas.filter((p) => idsDeal.has(p.deal_id) || casa(p.cliente))
    .map((p) => ({ slug: p.slug, versao: p.versao, valida: p.valida_ate, link: p.crm?.link, valor: numero(p.crm?.amount), aberturas: numero(p.crm?.opened_count) || 0, respondeu: !!p.crm?.responded_at }));
  for (const p of props) if (p.link) links.push({ tipo: "proposta", rotulo: `Proposta v${p.versao}`, url: p.link });
  const vistos = new Set();
  return {
    boardId: c?.id || null, nome: c?.nome_cliente || cliente.nome, status: c?.status || null, area: c?.area || null, drive: c?.drive_path || null,
    aliases: ctx?.aliases || [],
    categorias: [...new Set([...meusDeals.map((d) => d.category), ...contratos.map((j) => j.tipo)].filter(Boolean))],
    deals: meusDeals.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || "")).map((d) => ({
      id: d.id, nome: d.name, etapa: d.stage?.name, tipoEtapa: d.stage?.type, origem: d.origem, categoria: d.category, chance: numero(d.probability), valor: numero(d.amount),
      contato: d.decisor_nome || contato(d.description), decisor: !!d.decisor_identificado, faixa: d.faixa_orcamento, proximo: d.proximo_passo, proximoEm: d.proximo_passo_em,
      criado: d.created_at?.slice(0, 10), mudouEtapa: d.stage_changed_at?.slice(0, 10),
    })),
    contratos, propostas: props,
    pecas: (ctx?.pecas_entregues || []).map((p) => ({ nome: p.peca, formato: p.formato, url: p.figma_url, em: p.entregue_em })),
    links: links.filter((l) => l.url && !vistos.has(l.url) && vistos.add(l.url)),
  };
}

/** Lê todas as páginas de uma listagem do board. */
async function todas(nome, args, chave) {
  const out = [];
  for (let offset = 0; ; ) { const r = await chamar(nome, { ...args, offset }); out.push(...(r[chave] || [])); if (!r.tem_mais) return out; offset = out.length; }
}

/** antesDeGravar: chamado logo antes de gravar (o servidor passa conferir(): se uma importação trocou o workspace
 *  enquanto o board respondia, lança e nada é gravado). */
export async function sincronizar({ antesDeGravar } = {}) {
  const ARQ = arqBoard(), atual = JSON.parse(readFileSync(ARQ, "utf8"));
  // quem entra: os clientes com projeto ativo e task aberta no board (os já cadastrados à mão ficam)
  const ativos = await chamar("projetos_ativos", { com_tasks_abertas: true }).catch(() => null);
  if (Array.isArray(ativos?.projetos)) atual.clientes = clientesDosProjetos(atual.clientes, ativos.projetos);
  const porCliente = {};
  for (const c of atual.clientes) {
    porCliente[c.id] = [];
    for (const termo of c.boardId ? [null] : c.busca || [c.nome]) {
      const r = await chamar("tasks_find", { ...(c.boardId ? { client_id: c.boardId } : { cliente: termo }), limit: 50 }).catch(() => ({}));
      porCliente[c.id].push(...(r.tasks || []));
    }
  }
  const agenda = await chamar("tasks_agenda", { dias: 30, limit: 100 });
  const jobs = (await chamar("jobs_find", { contrato: "aberto", limit: 150 })).jobs;
  const novo = montar(atual, { agenda, porCliente, jobs });
  // ficha de cada cliente: cadastro, deals, contratos (todos, não só os abertos), propostas e peças
  const deals = await todas("deals_find", { tipo_etapa: "todos", limit: 100 }, "deals");
  const todosJobs = await todas("jobs_find", { limit: 200 }, "jobs");
  const propostas = await chamar("proposta_list", { limite: 100 });
  for (const c of novo.clientes) {
    const ctx = await chamar("client_context", { ...(c.boardId ? { client_id: c.boardId, search: c.nome } : { search: c.busca?.[0] || c.nome.replace(/®/g, "") }), include_tasks: false }).catch(() => null);
    c.ficha = ficha(c, { ctx, deals, jobs: todosJobs, propostas: Array.isArray(propostas) ? propostas : [] });
    // equipe = os Responsáveis de todos os projetos ativos do cliente; sem projeto ativo, a do client_context; sem o campo, fica o que havia
    const membros = c._membros !== undefined ? c._membros : ctx?.membros; delete c._membros;
    const eq = equipeDoBoard(membros, novo._pessoa, c.equipe);
    if (eq?.length) c.equipe = eq; else delete c.equipe;
  }
  delete novo._pessoa;
  antesDeGravar?.();
  writeFileSync(ARQ + ".tmp", JSON.stringify(novo, null, 2)); renameSync(ARQ + ".tmp", ARQ);
  return { tarefas: novo.tarefas.length, jobs: novo.jobs.length, sincronizado: novo.sincronizado };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  sincronizar().then((r) => console.log(`board ok: ${r.tarefas} tarefas, ${r.jobs} jobs`)).catch((e) => { console.error(e.message); process.exit(1); });
}

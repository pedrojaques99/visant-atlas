// Ponte pro conector "board" (receita visant-board) do atlas.config.json. Mantém a assinatura antiga
// (chamar(ferramenta, args), temCredencial()) pro sync e pro servidor. A chave vem só do .env.
import { chamar as chamarMcp, pronto } from "./mcp.mjs";

export const temCredencial = () => pronto("board");
export const chamar = (nome, args = {}) => chamarMcp("board", nome, args);

/** Nome do campo de responsável no tasks_update do board (um membro só: o Linear aceita um por tarefa). */
export const CAMPO_RESP = "assigneeId";
const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/**
 * Membros do board ({ id, name }) com a pessoa do Atlas de cada um: nome igual, ou o apelido da casa
 * seguido de sobrenome quando só UM membro começa assim ("Flávia" → "Flávia Cruz"; "Pedro" com dois Pedros não casa).
 */
export function membrosComPessoa(membros, pessoas) {
  return membros.map((m) => {
    const nm = sem(m.name);
    const nomes = (p) => [p.nome, ...(p.casa || [])].map(sem).filter(Boolean);
    let p = pessoas.find((x) => nomes(x).includes(nm));
    if (!p) p = pessoas.find((x) => nomes(x).some((c) => nm.startsWith(c + " ") && membros.filter((o) => sem(o.name).startsWith(c + " ")).length === 1));
    return { id: m.id, nome: m.name, pessoa: p?.id || null };
  });
}

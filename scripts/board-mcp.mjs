// Ponte pro conector "board" (receita visant-board) do atlas.config.json. Mantém a assinatura antiga
// (chamar(ferramenta, args), temCredencial()) pro sync e pro servidor. A chave vem só do .env.
import { chamar as chamarMcp, pronto } from "./mcp.mjs";

export const temCredencial = () => pronto("board");
export const chamar = (nome, args = {}) => chamarMcp("board", nome, args);

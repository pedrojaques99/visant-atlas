# Uso e gasto: catalogar toda ação de IA e ingestão

Pedido: "saber tudo e catalogar tudo na database pra ver as análises por uso e gasto e membro e tipo".

## Hoje (16/12/26)

Nada fica registrado. A IA da Visant devolve `usage { inputTokens, outputTokens, credits, model }`, Gemini, OpenAI e Claude devolvem tokens, o `claude -p` local devolve `total_cost_usd`, e o Atlas joga tudo fora.

## Onde guardar (opções)

| Opção | Prós | Contras |
|---|---|---|
| **JSONL no workspace** (`dados/_uso.jsonl`, uma linha por ação) | zero infra e custo zero; cada workspace da nuvem tem o seu (isolamento de graça); vai junto no zip do workspace; append é atômico o bastante pra uma linha | consulta é ler e agregar em memória (milhares de linhas por mês: milissegundos) |
| SQLite (`node:sqlite`) | consulta SQL | experimental no Node 22; o Atlas inteiro é arquivo; mais uma coisa pra migrar e fazer backup |
| Postgres externo (Neon) | consulta pesada, cruzar workspaces | infra, custo, segredo novo, quebra o isolamento por workspace |

**Escolha: JSONL.** É o banco que combina com o resto do Atlas. Se um dia passar de ~100 mil linhas por workspace, a agregação vira SQLite sem mudar quem registra.

## Como registra (um ponto só)

- `scripts/uso.mjs`: `medir(meta, fn)` roda a ação num contexto (AsyncLocalStorage); cada provedor de IA chama `anotar({ provedor, modelo, creditos, tokensIn, tokensOut, usd })` com o que a API devolveu. Ao fim, grava **uma linha por ação**: quando, quem (pessoa e cargo), tipo, mapa, provedor/modelo, créditos, tokens, usd, itens, ms, ok/erro.
- Tipos: `trazer:link`, `trazer:arquivo`, `trazer:pdf`, `imagens:ler`, `soltar:imagem`, `soltar:pdf`, `extrair`, `sugerir`.
- Ingestão sem IA (link lido, palete local) também entra: é uso, com crédito 0.

## Onde vê

- `GET /api/uso?dias=30`: admin vê o workspace inteiro; quem não é admin vê só o próprio uso.
- Menu da conta → **Uso e gasto**: totais (ações, créditos, tokens, falhas), e as quebras por membro, tipo, mapa e dia, cada linha com a barra da fatia no total. Período 7/30/90 dias.

## Fora (por enquanto)

Cruzar workspaces da nuvem (cada conta é dona do seu), exportar CSV, orçamento/alerta por membro.

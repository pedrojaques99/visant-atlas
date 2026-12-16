# Visant Atlas

[English](README.md)

Um mapa das decisões por trás de cada marca que você desenha. O Atlas guarda o que o cliente aprovou, vetou ou deixou em aberto, qual arquivo manda e qual tarefa está esperando qual decisão. Mostra tudo num grafo por marca, e num mapa do estúdio inteiro.

Gosto é histórico de decisões. O Atlas guarda esse histórico num lugar onde um designer novo, um freelancer ou uma IA consegue ler antes de começar.

## Começar

```bash
git clone https://github.com/pedrojaques99/visant-atlas
cd visant-atlas
npm install
npm start
```

O `npm start` cria o que falta (seu `workspace/` a partir do exemplo e um `.env` a partir do `.env.example`), sobe o Atlas e abre http://localhost:5208 no navegador. Ele já vem com duas marcas de exemplo, que são fictícias: dá pra mexer à vontade e depois trocar pelas suas. Pra dar o nome do seu estúdio, edite `org.nome` em `workspace/atlas.config.json`, ou rode `npm run setup -- "Seu estúdio"` antes do primeiro start.

Precisa de Node 22 ou mais novo, no macOS, Linux ou Windows. Mais nada é obrigatório: IA, conectores e os scripts em Python (miniaturas, logos e fotos, que usam Pillow) são opcionais.

Algo estranho? Rode `npm run doctor`. Ele confere o Node, as dependências, o workspace, as chaves que seus conectores esperam e a porta, e diz o que fazer em cada item que falta.

### Quando algo dá errado

| Sintoma | O que fazer |
|---|---|
| `Port 5208 is already in use` | o Atlas talvez já esteja rodando: abra o endereço. Se não, use outra porta: `PORT=5209 npm start` (PowerShell: `$env:PORT=5209; npm start`) |
| `Dependencies are missing` | `npm install` |
| O mapa aparece vazio | o workspace não tem nenhum mapa de marca: apague `workspace/` e rode `npm start` de novo pra voltar ao exemplo |
| Um conector não traz nada | `npm run doctor` mostra a variável que ele espera; coloque no `.env` |
| O `git clone` pede senha | por enquanto o repositório é privado: peça ao dono pra te adicionar no GitHub |

## Seus dados continuam seus

O código é público. Seus dados não fazem parte dele.

| Onde | O quê | Vai pro git? |
|---|---|---|
| `workspace/` (ou `ATLAS_DIR`) | `atlas.config.json`, `dados/` (mapas, tarefas, lições, acessos), `midia/` | Não |
| `.env` | Chaves e tokens | Não |
| todo o resto | o motor, o exemplo, as receitas, os testes | Sim |

Se quiser histórico e backup do workspace, guarde ele num repositório privado separado.

Antes de cada push, rode `npm run check:secrets`. Ele lê do seu workspace os nomes das suas marcas, clientes e pessoas e falha se algum aparecer num arquivo que o git publicaria. Também roda o [gitleaks](https://github.com/gitleaks/gitleaks), se estiver instalado. O CI roda o gitleaks em todo pull request.

## Conectar suas ferramentas

Toda ferramenta entra por [MCP](https://modelcontextprotocol.io). Qualquer serviço com servidor MCP alimenta o Atlas, por HTTP ou por um comando local. Se a ferramenta não tem MCP, exporte um CSV.

```bash
npm run connect     # escolhe a receita, diz o nome da variável com a chave, mostra 5 tarefas, salva
npm run sync        # puxa as tarefas de todos os conectores
```

O conector fica no `workspace/atlas.config.json` e guarda só o nome da variável de ambiente, nunca a chave:

```json
{ "id": "linear", "receita": "linear", "tokenEnv": "LINEAR_API_KEY" }
```

As receitas em `receitas/` dizem como a saída de cada ferramenta vira tarefa no Atlas: qual ferramenta chamar, com quais argumentos, e qual campo é o título, o responsável, o prazo e assim por diante. Pra acrescentar uma ferramenta, copie uma receita e ajuste. Veja [receitas/README.md](receitas/README.md).

| Receita | Situação |
|---|---|
| Arquivo CSV | testada |
| Visant Board | testada |
| Linear | ainda não testada |
| GitHub Issues | ainda não testada |

## Captura por IA (opcional)

Cole uma conversa de WhatsApp, a transcrição de uma call ou um e-mail. A IA propõe as decisões que encontrar, e nada entra no mapa sem alguém confirmar. O provedor é escolhido no `atlas.config.json`:

```json
"ia": { "provedor": "anthropic" }                                   // Claude (ANTHROPIC_API_KEY ou `ant auth login`)
"ia": { "provedor": "gemini", "tokenEnv": "GEMINI_API_KEY" }
"ia": { "provedor": "openai", "baseUrl": "http://localhost:11434/v1" } // qualquer endpoint compatível, ex.: Ollama
```

Sem provedor, a captura continua funcionando à mão.

## Direção de arte

A visão **Direção** junta o gosto da marca numa árvore: o conceito no tronco e um galho por eixo (cor, tipografia, logo, imagem, grafismo, matéria, voz). Em cada galho aparecem o que vale, as regras, o que está em aberto, as referências, o que foi trocado e as peças que essas decisões moldaram. Os eixos sem nada aparecem também, pra ficar claro onde falta direção.

O eixo vem do próprio mapa: do elemento de marca a que a decisão se liga, da decisão que a referência inspira, ou do título. Quem precisar pode gravar `eixo` no nó.

**Sugerir direção** propõe galhos novos a partir do que já foi aprovado. Toda sugestão cita de uma a três decisões ou referências de onde ela sai; se não cita nenhuma, o Atlas descarta. Aceitar vira decisão ligada a essa base. Descartar fica lembrado, e a mesma sugestão não volta. Com IA configurada (veja acima), o botão chama o provedor. Sem IA, peça pro seu agente pelo MCP: ele lê a árvore com `atlas_direcao` e sugere com `atlas_sugerir`.

## Acesso

Na sua máquina, você é o admin. Com o Atlas num servidor, cada pessoa entra por um link pessoal com token (`npm run invite -- <pessoa>`). O cargo decide o que cada um vê: só admin e comercial veem negócios e valores, e o freelancer só vê as marcas onde tem tarefa. O que o cargo não pode ver é cortado no servidor, não só escondido na tela.

Os cargos ficam em `workspace/dados/_acessos.json`. Botão que o cargo não pode usar não aparece. Pra conferir o que um cargo vê, o admin abre **Ver como → Prévia de acesso** no mapa do estúdio. Uma faixa fica na tela até você sair da prévia, e enquanto ela está ligada o servidor responde exatamente como responderia praquele cargo.

Cada categoria do mapa tem um ícone. Quem tem um cargo que pode trocar ícones abre **Legenda → Trocar ícones** e escolhe entre os 1.500 ícones do Phosphor. A escolha vale pro estúdio todo.

## Agentes (MCP)

O Atlas também é um servidor MCP: um agente lê a marca antes de trabalhar nela e registra o que foi decidido. Ele conversa com o Atlas rodando pela própria API, então cargos e permissões são os mesmos da página, e o Atlas precisa estar rodando (`npm start`).

O repositório já traz um `.mcp.json`: na primeira vez que você abre esta pasta no Claude Code, ele oferece o servidor `atlas`. É só aprovar. Pra usar a partir de qualquer outra pasta, registre uma vez:

```
claude mcp add atlas -- node /caminho/do/visant-atlas/scripts/atlas-mcp.mjs
```

| Ferramenta | O que faz |
|---|---|
| `atlas_marcas` / `atlas_marca` | as marcas, e de uma marca: vetos, gosto, fontes da verdade, perguntas em aberto, referências, peças e tarefas |
| `atlas_buscar` / `atlas_em_aberto` | busca em todas as marcas visíveis; perguntas esperando resposta |
| `atlas_referencias_brief` | o briefing de busca de referências a partir do gosto e dos vetos (só lê) |
| `atlas_registrar_decisao` / `atlas_responder` | registra uma decisão ou responde uma em aberto (fica marcada como escrita por agente) |
| `atlas_direcao` / `atlas_sugerir` | a árvore de direção de arte por eixo, com os eixos sem direção; propõe galhos novos com base, que a pessoa aceita ou descarta na visão Direção |
| `atlas_trazer` | traz um link (página ou imagem direta) como referência: lê título, imagem e paleta e devolve onde ela parece morar, com o motivo; só liga os ids que a pessoa aceitou |
| `atlas_mover_tarefa` | muda o status da tarefa no board |

`ATLAS_URL` aponta para outro Atlas (padrão `http://127.0.0.1:5208`, onde você é o admin). Num servidor, `ATLAS_TOKEN` recebe o token do convite de uma pessoa, e o agente vê só o que ela vê.

**Com a nuvem.** Entre com a conta da Visant no MCP uma vez (device flow: ele mostra um link, você aprova):

```
ATLAS_URL=https://atlas.visantlabs.com npm run mcp:entrar
claude mcp add atlas -e ATLAS_URL=https://atlas.visantlabs.com -- node /caminho/do/visant-atlas/scripts/atlas-mcp.mjs
```

O device flow e cada refresh pedem `resource=<origem do ATLAS_URL>`, então o token leva a audiência do Atlas: só vale naquele Atlas, nunca na API nem na MCP da Visant. Os tokens ficam cifrados na pasta de config do usuário (`%LOCALAPPDATA%\visant-atlas` no Windows, `~/.config/visant-atlas` no resto), nunca no repo nem no `.env`, e só vão pro Atlas em que você entrou. O MCP renova sozinho; `npm run mcp:entrar -- --sair` esquece o login. Ele abre o seu workspace; pra trabalhar num workspace em que você foi convidado (e aceitou), use `ATLAS_WORKSPACE=<id do workspace>`.

## Rodar na nuvem

O mesmo Atlas pode rodar hospedado, com um workspace por conta da Visant e o "Entrar com Visant" como porta de entrada (`ATLAS_MODO=nuvem`). No modo local nada muda.

- Toda rota, menos a página, os arquivos da UI, `/api/saude` e `/api/auth/*`, pede a sessão Visant. A primeira entrada cria o workspace da conta a partir do `exemplo/`, e essa conta é a admin dele.
- O link de convite continua valendo dentro do workspace: o dono cria pelo botão de convite ao lado do **Ver como**, e ele fica `/?w=<workspace>&t=<token>`.
- A captura por IA passa sempre pela API da Visant e gasta os créditos da conta; o servidor não guarda chave de provedor. Conectores ficam desligados na nuvem.
- `GET /api/workspace/zip` baixa o workspace inteiro, pra rodar local quando quiser. `POST /api/workspace/importar` (só o dono; os botões de baixar e importar ficam no canto da conta) troca o workspace por um zip no mesmo formato: cada entrada é conferida antes (caminho, pastas e tipos de arquivo permitidos, tamanho descomprimido contra `ATLAS_COTA_MB`), a troca acontece de uma vez e o workspace anterior fica como um backup (`<workspace>.anterior`), que conta na cota. Campo que vira link, imagem ou cor (`img`, `logo`, `url`, `cores`…) tem que ser URL https/`/midia/` ou cor hex/oklch, senão a importação inteira é recusada; a página roda com CSP sem script inline. Convites e sessões ficam; eles nunca vão no zip. Pra subir o workspace local pra nuvem: `npm run exportar` e importe o arquivo.
- Agentes chamam a API com `Authorization: Bearer <access token da Visant>` com a audiência do Atlas (`npm run mcp:entrar`) no lugar do cookie: o Atlas confere em `POST /oauth/introspect`, autenticado como `visant-atlas` com `VISANT_ATLAS_CLIENT_SECRET`, e só aceita token ativo com `aud` = a origem pública dele (token da API da Visant ou do Board é recusado). Aceito fica 10 s no cache pelo hash, recusa 60 s, nunca além do vencimento do token. Abre o mesmo workspace que o login abriria. Na captura por IA, o pedido com Bearer troca o token em `/oauth/token` (token exchange RFC 8693, escopo `generate`) por um token da API da Visant de 10 min, só em memória; a sessão do navegador usa o token do próprio login. `X-Atlas-Workspace` escolhe um workspace só onde essa conta aceitou um convite. Pedido com Bearer não passa pela checagem de Origin (não há cookie), mas segue o limite de pedidos por conta.

| Variável | |
|---|---|
| `ATLAS_MODO` | `nuvem` (padrão `local`) |
| `NUVEM_DIR` | onde ficam os workspaces e as sessões (no Docker: `/data`, um volume) |
| `ATLAS_URL_PUBLICA` | endereço público; o login volta em `<ele>/api/auth/callback/visant` (obrigatória) |
| `ATLAS_SEGREDO` | chave que cifra os tokens da conta em repouso (obrigatória, pelo menos 32 caracteres aleatórios) |
| `VISANT_API` | padrão `https://api.visantlabs.com` |
| `VISANT_ATLAS_CLIENT_SECRET` | segredo do cliente `visant-atlas` (o mesmo valor do Visant Labs). Só vai como autenticação de cliente pro `/oauth/introspect` e o `/oauth/token`, nunca pro log. Vazio: Bearer (MCP) responde 503 e o login segue funcionando |
| `ATLAS_PROXY_CONFIAVEL` | quantos proxies confiáveis há na frente (padrão na nuvem 1, pro Coolify/Traefik; 0 = IP do socket); o IP de quem pede sai do X-Forwarded-For contando da direita |
| `ATLAS_COTA_MB` · `ATLAS_MAX_UPLOAD_MB` · `ATLAS_TAXA_MIN` | tamanho do workspace (50), tamanho do pedido (2), pedidos de API por conta por minuto (300) |

```sh
docker build -t visant-atlas .
docker run -p 5208:5208 -v atlas-data:/data -e ATLAS_URL_PUBLICA=https://atlas.example.com -e ATLAS_SEGREDO=... visant-atlas
```

## Nuvem ↔ local

Trabalha nos dois? O Atlas local avisa o que mudou na nuvem e traz com um clique. Ponha `ATLAS_URL=https://atlas.visantlabs.com` no `.env` e rode `npm run mcp:entrar` uma vez (o mesmo login do MCP). Aparece um chip quieto no canto superior direito: "↓ 3 atualizações da nuvem".

- **Ligue primeiro.** Na primeira vez o chip diz "Ligar à nuvem": a nuvem de hoje vira o ponto de partida (`workspace/.nuvem-base.json`, um retrato dos hashes dos arquivos). Ninguém adivinha qual lado é mais novo; as diferenças que existem nesse momento não contam como atualização.
- **Três tipos de mudança.** *Atualização*: mudou na nuvem, intocado aqui. *Edição local*: mudou só aqui (fica, não conta). *Conflito*: mudou nos dois lados com conteúdo diferente; é listado e nunca sobrescrito.
- **O clique** baixa o zip da nuvem, confere com as mesmas regras da importação (zip bomb, path traversal, nomes reservados, cota), troca só as atualizações e guarda a versão anterior de cada arquivo trocado em `<workspace>.nuvem-anterior/<data>/`. As telas abertas recarregam.
- **Segurança.** A URL da nuvem vem só do `ATLAS_URL`, nunca de um pedido. O Bearer só vai pra essa origem (https, ou localhost) e redirecionamento é recusado. O servidor local só pergunta à nuvem enquanto há uma tela aberta e visível (a cada ~30 s, com `If-None-Match`; recua quando dá erro).
- `GET /api/nuvem/estado` (só local; na nuvem é 404) devolve `{ configurada, atualizacoes, conflitos, locais, ultimaChecagem }`; do lado da nuvem entra `GET /api/workspace/versao` (`{ arquivos: { caminho: sha256 } }`, só o dono).

Local → nuvem ainda não é automático: exporte com `npm run exportar` e importe o zip.

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` | prepara o que falta, sobe o Atlas e abre o navegador (`--no-open` não abre) |
| `npm run setup -- "Estúdio"` | só o preparo: workspace do exemplo e `.env`; nunca sobrescreve |
| `npm run doctor` | confere tudo o que o Atlas precisa e diz como resolver o que falta |
| `npm run dev` | só o servidor, na porta 5208 (`PORT` muda) |
| `npm run connect` / `sync` | conecta uma ferramenta e puxa as tarefas |
| `npm run invite -- <pessoa>` | imprime o link pessoal uma vez; `--cargo <cargo>` pra pessoa nova, `--revogar` revoga. O dono também faz isso pelo botão de convite ao lado do **Ver como** |
| `npm run mcp` | sobe o servidor MCP por stdio (normalmente o agente sobe sozinho) |
| `npm run mcp:entrar` | entra com a conta da Visant no MCP, pra falar com um Atlas na nuvem (`ATLAS_URL`) |
| `npm run exportar -- [arquivo.zip]` | zip do workspace local no formato que a nuvem importa (sem sessões, convites nem temporários) |
| `npm run vendor:libs` | copia force-graph, d3-force e sortablejs (devDependencies fixas) pra `ui/vendor/`; a página não carrega script de CDN |
| `npm test` | roda os testes |
| `npm run check:secrets` | procura nomes privados e segredos antes do push |

## Licença

[Apache 2.0](LICENSE).

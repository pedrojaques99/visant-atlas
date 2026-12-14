# Atlas na nuvem da Visant

O Atlas roda na sua máquina. Este plano adiciona um segundo modo: o mesmo Atlas, hospedado na infra da Visant, com login pela conta da Visant. Quem quiser continua local; nada do modo local muda.

## O que a pessoa vê

1. Abre `atlas.visantlabs.com`, clica em **Entrar com Visant**.
2. Na primeira vez, ganha um mapa de exemplo pra explorar e um botão pra começar o dela.
3. A captura por IA funciona sem chave nenhuma: gasta créditos da conta da Visant, como o resto da plataforma.
4. Pode chamar gente do time pelo mesmo link de convite (`?t=`) que já existe.
5. Pode baixar o workspace inteiro (zip) e rodar local quando quiser. O dado é dela.

## Princípios

- **Um código, dois modos.** `ATLAS_MODO=local` (padrão) ou `nuvem`. Nenhum fork, nenhum `if` espalhado: a diferença mora em três lugares (onde ficam os dados, quem é o dono, quem paga a IA).
- **Workspace por conta, em pasta.** Na nuvem cada conta da Visant tem `NUVEM_DIR/<hash do sub>/`, o mesmo formato do `workspace/` local. Sem banco novo; exportar e importar é copiar a pasta.
- **Isolamento provado por teste**, não por convenção: uma conta nunca lê nem escreve a pasta de outra.
- **Toda chamada de IA paga passa pela API da Visant** e vira um `usage_record`. O servidor do Atlas na nuvem não guarda chave de provedor.
- **Segredo de usuário cifrado em repouso** (token do Linear/board, refresh token da Visant), com chave do servidor.

## Estado (branch feat/nuvem)

O que já existe:

- **Fase 1.** `ws()` em `scripts/lugar.mjs` (AsyncLocalStorage); servidor e CLIs leem o workspace por ele; cache por workspace. Local sem mudança.
- **Fase 2.** `ATLAS_MODO=nuvem` com `NUVEM_DIR`, `ATLAS_URL_PUBLICA` e `ATLAS_SEGREDO`. Workspace por conta em `NUVEM_DIR/<sha256 do sub>`, semeado do `exemplo/`. Mídia confinada ao workspace. Cota, limite de corpo e taxa por conta. Conectores desligados na nuvem (o config é da conta). `GET /api/saude`, `GET /api/workspace/zip` (fflate, só o dono). Tela de entrar quando não há sessão.
- **Convites.** Abrir o link só mostra a tela de aceite; aceitar (POST) prende o token à conta da Visant de quem aceitou, e nenhuma outra conta usa o mesmo link. Sair apaga os cookies de convite, e há o botão "voltar pro meu workspace". O dono cria, lista e revoga links pela tela (botão ao lado do "Ver como") ou por `POST/GET/DELETE /api/convites`; na nuvem o link é `/?w=<workspace>&t=<token>`. Mesma regra do `npm run invite`.
- **Fase 3.** Provedor `visant` (`POST /api/ai/json`, contrato confirmado pela plataforma), forçado na nuvem. Tokens cifrados (AES-256-GCM) e refresh que gira. Sem créditos: aviso com link de planos. Quem captura gasta os créditos da própria conta, mesmo no workspace de outra pessoa, e a tela diz isso.
- **Fase 4.** `Dockerfile` (node:22-slim, usuário sem root, HEALTHCHECK em `/api/saude`, volume `/data`) e `.dockerignore`. README com "Rodar na nuvem".
- Testes: isolamento entre duas contas (mapa, cache, mídia, zip), 401 sem sessão, semeadura, convites, limites e a IA com fetch falso.
- **Fase 5 (branch feat/ida-e-volta).** `POST /api/workspace/importar` (só o dono, Origin conferido): mesmo formato do zip exportado (`scripts/pacote-workspace.mjs`, uma regra pros dois lados). Antes de escrever: zip-slip (caminho absoluto, `..`, NUL, `\`, `:`), lista de pastas e tipos (`atlas.config.json`, `dados/*.json`, imagens em `midia/`, `.md`/`.txt` em `docs/`), soma do tamanho descomprimido declarado contra `ATLAS_COTA_MB` antes de inflar, JSON que abre. Sessões, `_acessos.json`, `.env*` e temporários nunca entram (ficam os do destino). Grava numa pasta ao lado e troca com dois renames no mesmo tique; o anterior vira `<workspace>.anterior` (um backup só). Botões de baixar e importar no canto da conta, com confirmação. `npm run exportar` zipa o workspace local com as mesmas regras. Mídia sai com CSP `sandbox` (um SVG aberto direto não roda script).
- **Revisão da fase 5.** O zip é lido pelo Atlas (diretório central + cabeçalho local): offset repetido/sobreposto, zip64 e cifrado recusados, guardado com tamanho = comprimido, cada entrada inflada com teto no tamanho declarado (zlib `maxOutputLength`) e CRC conferido; uma importação por vez (429). Nomes em minúsculas (`_ACESSOS.json` é pulado), `_` em `dados/` só `_board`, `_licoes`, `_icones`; nomes reservados do Windows e segmento terminando em ponto/espaço recusados; pasta × arquivo recusado. Campos `img/logo/foto/url/link/figma/cor/cores` e `mapaInicial` conferidos por `ui/seguro.mjs` (a mesma regra da tela). A página saiu pra `ui/boot.js` + `ui/app.mjs` e roda com CSP sem script inline; todo src/href/style de dado passa por `srcImg/hrefLink/corCss/esc`. O backup conta na cota. Geração por workspace: gravação que leu antes de uma importação dá 409. Bearer aceito fica 10 s no cache (recusado, 60 s). Login do MCP em `%LOCALAPPDATA%`.
- **Revisão 2.** `dinheiro()` só formata número; a importação exige número em valor/chance/horas/aberturas da ficha (e o sync converte). Todo `${…}` de template que vira HTML em `ui/` passa por `esc`/helper aprovado ou `cru()` (HTML de outro template conferido); o teste ui-seguro lê os template literals e falha em interpolação crua. force-graph, d3-force e sortablejs saem do esm.sh pra `ui/vendor/` (`npm run vendor:libs`): CSP `script-src 'self'`, `frame-src 'none'`. O corpo da importação é lido antes e fora da trava, com prazo de 30 s (conexão derrubada); a trava é por workspace e só cobre conferir + trocar. O sync do board confere a geração antes de gravar `_board.json`.
- **MCP na nuvem.** A API aceita `Authorization: Bearer <access token da Visant>` no lugar do cookie: o token tem que ser do cliente `visant-atlas` (claim `client_id` do JWT) e é conferido no `/oauth/userinfo`, com cache de 1 min pelo sha256 do token. Com Bearer, cookie nenhum conta e o Origin não é exigido; a taxa por conta continua. `X-Atlas-Workspace` só vale onde o sub aceitou um convite. `npm run mcp:entrar` faz o device flow (`identity generate`), guarda access + refresh cifrados na pasta de config do usuário e o MCP renova num 401. O device flow funciona com o cliente `visant-atlas` hoje (conferido no código e em produção).

- **Tokens por audiência (branch feat/aud-atlas, contrato do Labs em 648337ab).** `mcp:entrar` e o refresh do MCP pedem `resource=<origem do ATLAS_URL>`: o token sai com aud do Atlas e só vale nele (o refresh com resource não gira; o mesmo refresh fica guardado). A nuvem confere o Bearer em `POST /oauth/introspect` com Basic `visant-atlas:VISANT_ATLAS_CLIENT_SECRET` e só aceita `active` com `aud` = origem de `ATLAS_URL_PUBLICA` (saiu o claim `client_id` + `/oauth/userinfo`); cache 10 s aceito / 60 s recusado, nunca além do `exp`. Sem o segredo, Bearer = 503 (`bearerDesligado`) e um aviso no boot; cookie segue. IA: `entrar.tokenPara(req, recurso)`. Sessão do navegador usa o token do login (aud do Labs, o refresh comum devolve outro do Labs; o contrato não pede resource pro Labs). Bearer troca por RFC 8693 (`scope=generate`, sem resource = Labs), 10 min, só em memória pela chave sha256 do subject. `invalid_client` vira 503 `segredoAtlas` com a mensagem em português; `invalid_grant` vira 401 `semSessao`. `check:secrets` acusa `VISANT_*_CLIENT_SECRET` com valor em arquivo público.
- **Nuvem → local (branch feat/nuvem-avisa-local).** O Atlas local avisa "N atualizações da nuvem" e atualiza com um clique. `GET /api/workspace/versao` (nuvem e local, só o dono, ETag, `no-store`) dá `{ arquivos: { caminho: sha256 } }` do mesmo conjunto do zip (hash memoizado por mtime/tamanho). O local guarda a base em `.nuvem-base.json` (fora do zip), atualização = hash da nuvem ≠ base e local = base; conflito = mudou nos dois com conteúdo diferente (nunca sobrescrito); edição local só local. Sem base só oferece "ligar". `scripts/nuvem-local.mjs` consulta a nuvem só quando uma tela pergunta (`GET /api/nuvem/estado`, ~30 s, `If-None-Match`, recuo em erro), usa o login do MCP só pra origem do `ATLAS_URL` (https ou localhost, redirecionamento recusado) e aplica o zip via `lerZip` (mesmas regras da importação), com o anterior de cada arquivo em `<workspace>.nuvem-anterior/<data>/`. Na nuvem `/api/nuvem/*` é 404. Teste: `test/nuvem-avisa.test.mjs`. **Próximo passo:** a direção local → nuvem (empurrar as edições locais, com a mesma regra de conflito, usando a base já existente).

O que falta:

- **Board pelo Atlas:** chamar `entrar.tokenPara(req, "https://www.visant.co", "board")`. Bearer já faz a troca RFC 8693 com resource do Board; sessão do navegador faz refresh com resource (sem girar) e ainda não tem cache: ganha um em memória por sessão quando a integração entrar. O login do navegador precisa pedir `identity generate board` pra isso.

- **Deploy:** a imagem é montada pelo GitHub (`.github/workflows/imagem.yml`): no PR ela sobe e responde o `/api/saude`; na main vai pra `ghcr.io/<dono>/visant-atlas`. No Coolify o app usa a imagem pronta (nada de build na VPS, que tem 2 núcleos e disco apertado), com teto de 256 MB de memória e 0,5 CPU, volume em `/data`, domínio `atlas.visantlabs.com`, `ATLAS_SEGREDO` forte e o callback cadastrado na plataforma.
- **Backup** diário do volume.
- **Migração**: importar o workspace real da Visant na nuvem (`npm run exportar` → importar pela tela) e conferir.
- Revogação no Bearer vale em até 10 s (cache do introspect); na troca pro Labs, o token trocado vive até 10 min.
- Taxa por conta fica na memória: zera ao reiniciar e não vale entre várias instâncias.
- Tirar do event loop o zip do workspace e o `tamanho()` da cota (hoje são síncronos: um workspace grande trava os outros pedidos enquanto roda).
- Revalidar a sessão com a Visant (conta desativada ou login revogado na plataforma hoje só cai quando o refresh falha ou a sessão de 30 dias vence).

## Fases

### Fase 1: workspace por requisição (feito)

- `scripts/lugar.mjs` passa a expor `ws()`: o workspace da requisição atual (via `AsyncLocalStorage`), com `dados`, `midia`, `config`, `sessoes`. No modo local, `ws()` devolve sempre o `workspace/` de hoje.
- Os 48 usos de `DADOS`/`MIDIA`/`CONFIG_ARQ`/`ATLAS` viram `ws().…`. Os caches do servidor ganham o workspace na chave.
- Critério: `npm test` inteiro verde no modo local, sem mudar comportamento.

### Fase 2: modo nuvem (feito)

- `ATLAS_MODO=nuvem`: toda rota (menos `/`, estáticos e `/api/auth/*`) exige a sessão do Entrar com Visant. O loopback deixa de ser dono.
- A sessão resolve `sub` → pasta; a primeira entrada copia o `exemplo/`.
- Dono do workspace = a conta que o criou. Convites `?t=` continuam valendo dentro do workspace (cargo e lente como hoje).
- Limites: tamanho por workspace, upload, taxa de requisição.
- `GET /api/workspace/zip` exporta; importação é a fase 5.
- Testes: conta A não vê marca de B, nem por id, nem por mídia, nem por cache; sem sessão é 401.

### Fase 3: IA pela Visant (feito no Atlas)

- Provedor `visant` em `scripts/ia.mjs`: chama a API da Visant com o token da conta. A IA cobra créditos e a API grava o uso.
- O login passa a guardar o refresh token (cifrado) em vez de descartar.
- Sem créditos: a captura avisa com o link de planos, o mapa segue funcionando.
- **Depende da plataforma** (abaixo).

### Fase 4: deploy (Dockerfile feito; deploy pendente)

- `Dockerfile` (Node 22, `npm ci --omit=dev`, `HEALTHCHECK` em `/api/saude`), volume persistente em `NUVEM_DIR`.
- App no Coolify da VPS da Visant, domínio `atlas.visantlabs.com`.
- Backup diário do volume.

### Fase 5: ida e volta

- Importar um workspace local (zip) pra nuvem e exportar de volta.
- A LP passa a mostrar os dois modos: "na sua máquina" e "na nuvem da Visant".

## O que a plataforma (visantlabs-os) precisa

1. Callback `https://atlas.visantlabs.com/api/auth/callback/visant` no cliente `visant-atlas`.
2. Escopo pra IA no cliente de primeira mão (ex.: `identity generate`) e refresh token.
3. Um endpoint de texto estruturado medido: `POST /api/ai/json` `{ prompt, schema }` → JSON, cobrado em créditos e gravando `usage_record` (sucesso, erro e retry).

## Fora de escopo agora

- Edição simultânea em tempo real (o Atlas grava arquivo inteiro; na nuvem fica "o último ganha", como no local).
- Atlas dentro do app da Visant com dados no banco da API: destino possível quando a nuvem provar uso.

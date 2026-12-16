# Trazer mídia e links pro mapa: uma porta, pipeline inteligente, relações sugeridas

Pedido: "facilite a ui ux do user ingest media e links com categorizacao e analise completa em seguida pipeline inteligente e com rotas e relacionais".

## Hoje (levantado em 16/12/26)

- Só arquivo entra (soltar ou Ctrl+V de imagem). **Link nenhum**: colar URL ou texto no mapa não faz nada.
- Imagem solta vira sempre **nota/ideia**, nunca referência ou peça, e não dá pra reclassificar.
- Cai na **raiz** se não for solta em cima de um nó. Nada pergunta projeto ou conceito.
- **Um por vez**, com um toast por arquivo; um lote de PDFs trava por minutos.
- A IA lê a imagem num passo separado e manual (na nuvem).
- As tags **não viram relação**: nada sugere "parecida com", "do projeto X" ou "do conceito Y".
- O modo Design (o moodboard) não aceita soltar arquivo.

## Uma porta só: "Trazer"

Soltar ou colar (arquivo, vários arquivos, URL, várias URLs) em qualquer lugar: no grafo, no Design ou no botão **Trazer** do dock. Abre uma **fila** à direita, com um cartão por item:

```
[thumb]  Bontempo — loja BH            ● lendo…  ✓ paleta  ✓ tags
         Referência ▾  (Peça · Nota)
         Ligar a:  [✓ Projeto Loja]  [✓ Conceito Caleidoscópio]  [ Ref. "Madeira escura" ]
                                                     [Pronto]   [×]
```

1. **Receber**: o arquivo ou a URL entra e o cartão aparece na hora, com thumb.
2. **Classificar** (padrão inteligente, um clique pra trocar):
   - imagem: Referência;
   - PDF: Fonte (com as citações, como hoje);
   - link de página: Referência (com a imagem e o título da página);
   - link direto de imagem: Referência.
3. **Analisar**: paleta sempre (local, de graça), e descrição e tags pela IA, que lê sozinha logo em seguida, sem botão. Local: Claude Code. Nuvem: IA da Visant, no crédito de quem traz; sem crédito o item entra sem tags e o cartão diz isso.
4. **Relacionar**: o servidor sugere ligações a projeto, conceito, elemento e referências parecidas, com o motivo ("madeira · paleta próxima"). As mais fortes já vêm marcadas.
5. **Confirmar**: "Pronto" grava as ligações marcadas. Fechar a fila sem confirmar deixa o item ligado à raiz, como hoje.

## Rotas

| Rota | Faz |
|---|---|
| `POST /api/mapa/:slug/trazer` | `{ url }`, ou o arquivo no corpo (`x-arquivo`). Cria o nó já classificado, lê a paleta e devolve `{ no, relacoes }` |
| `POST /api/mapa/:slug/imagens/ler` + `GET /api/mapa/:slug/relacoes/:id` | A fila pede a leitura da IA pela rota de imagens que já existia (`{ img }`) e depois recalcula as relações com as tags |
| `POST /api/mapa/:slug/ligar` | `{ de, para: [...] }`: grava as ligações confirmadas (tipo pela dupla: referência→projeto/elemento/peça = `inspira`; referência↔referência = `compartilha`; conceito = o conceito passa a anotar a imagem) |
| `PATCH /api/mapa/:slug/no/:id/tipo` | `{ tipo }`: referência ↔ peça (`/no/:id` sem sufixo já é a rota do MCP que responde perguntas) |

## Inteligência (sem inventar roda)

- **Link**: `open-graph-scraper` (o mais usado; só faz o parse do HTML). Quem busca a página é o nosso `fetch`, com guarda contra SSRF: o host resolvido não pode ser privado, loopback ou link-local (`ipaddr.js`), cada redirecionamento é conferido, com timeout, teto de tamanho e só http(s).
- **Relações**: `scripts/relacoes.mjs`, puro, reaproveitando o motor das sugestões (`sugerir-refs.mjs`: idf das tags, distância de paleta e os termos em português da marca). Compara o item novo com cada projeto, conceito, elemento e referência do mapa (texto, tags e paleta dos vizinhos de cada um). Devolve as 6 melhores com o motivo.
- **Imagem do link**: fica como URL https no nó; a tela sempre pede pela `/api/mini` (a mini já só busca imagem que é de um nó do mapa).
- **Guarda única**: `scripts/link.mjs` (`lerLink`, `baixarImagem`) é o único lugar que busca coisa de terceiro. A leitura de paleta/tags (`bytesDe`) e a miniatura usam o mesmo leitor, porque o `og:image` vem de página alheia. IP escrito no link é conferido antes; nome é conferido no DNS, na hora de conectar. `ATLAS_LINK_LOCAL=1` libera 127.0.0.1 só fora da nuvem, pros testes.

## Fases

1. **Feito (16/12/26, branch `trazer`)**: rotas `trazer`, `ligar` e reclassificar; o motor de relações; a fila com cartões; colar e soltar URL e arquivo no grafo e no Design; botão Trazer; testes (SSRF, classificação, relações) e verificação ponta a ponta numa cópia do workspace.
2. Feito junto: ferramenta MCP `atlas_trazer` (traz, devolve relações, só liga o que a pessoa aceitou). Vídeo do YouTube/Vimeo já entram pelo Open Graph (título + thumb, conferido), e arquivo público do Figma também (conferido com um da Community). Link privado (401/403/404) vira aviso claro na fila, pedindo o link público.
3. Fechar a aba no meio: o navegador avisa antes, e link ainda não enviado fica guardado e volta pra fila na próxima vez (arquivo o navegador não deixa guardar; o aviso segura). O que já entrou está no mapa, ligado à marca. Fila no servidor só se isso não bastar.

## O que não muda

- O PDF continua virando fonte com citações (o caminho `soltar` atual, chamado pela fila).
- Ninguém sem a permissão `capturar` traz nada.
- Nada vai pra URL pública: a imagem local fica na mídia da marca.

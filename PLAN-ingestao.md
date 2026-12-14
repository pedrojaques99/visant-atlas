# Plano: segundo cérebro no Atlas (referências, citações, ideias, diário, imagens)

Pedido do dono (14/12/26): cada pessoa usa do jeito que quiser, como no Obsidian. Referências, citações, ideias, checklists, diários e imagens ficam relacionados entre si, no computador e na nuvem. Solta um livro ou PDF e o Atlas já lê, taggeia e preenche os metadados.

## Decisão: formato aberto, sem depender do Obsidian

- **O núcleo é do Atlas.** Editor, mapa, leitura de arquivos, busca, nuvem e permissões funcionam sem nenhum app de fora.
- **O formato é o mesmo que o Obsidian lê.** Cada item é um arquivo `.md` com cabeçalho YAML (frontmatter) e ligações `[[assim]]`, numa pasta por projeto. Quem já usa Obsidian aponta o app para a mesma pasta e pronto. Essa compatibilidade não custa código extra: é só o formato.
- **Não misturar.** O Atlas não tenta entender os plugins do Obsidian (Dataview, Canvas, Tasks). Ele lê o Markdown padrão, o cabeçalho e as ligações. O que for de plugin fica intocado no arquivo e é mostrado como texto.
- **Não ser intrusivo.** As chaves que o Atlas escreve no cabeçalho começam com `atlas_` (por exemplo `atlas_tags`, `atlas_fonte`). Ele nunca reescreve o corpo que a pessoa escreveu.

Por que arquivos e não só um banco de dados: a pessoa é dona dos dados, funciona sem internet, dá para versionar no git, nada se perde se o Atlas sumir, e a integração com o Obsidian vem de graça. O banco é um **índice** derivado dos arquivos (refeito a qualquer hora), nunca a fonte.

## Tipos de item (todos `.md`, o tipo vai no cabeçalho)

| Tipo | Exemplo | Liga com |
|---|---|---|
| fonte | livro, PDF, artigo, link | citações, imagens |
| citação | trecho com página | fonte, ideias, decisões |
| ideia | nota solta | qualquer item |
| diário | um dia | o que foi tocado no dia |
| checklist | `- [ ]` padrão do Markdown | projeto, tarefa do board |
| imagem | arquivo na pasta `midia/` com nota ao lado | fonte, decisão |

As decisões de marca que já existem no Atlas continuam como estão. Elas só ganham ligação com esses itens.

## Onde fica

- **No computador:** `workspace/notas/<projeto>/*.md` e `workspace/notas/<projeto>/midia/`. O índice local (SQLite ou o JSON de hoje) é refeito a partir dos arquivos.
- **Na nuvem:** a mesma pasta, por projeto, com visibilidade privada, do time ou pública (reaproveita `_acessos.json`).
- **Conflito:** o original de uma fonte (o PDF) nunca muda. Notas de projeto colaborativo são juntadas item por item, e se duas pessoas mexerem no mesmo arquivo, fica a última e guarda-se a anterior.

## Leitura de arquivos (o pedido do livro)

O que dá para reaproveitar:

| Peça | Onde | Serve para |
|---|---|---|
| `extract_pymupdf.py` | `vsn-agent/hermes-agent/skills/productivity/ocr-and-documents/scripts/` | texto, sumário e imagens no computador, leve |
| `extract_marker.py` | mesmo lugar | OCR de livro escaneado (~3–5 GB, opcional, oferecido uma vez) |
| `tokenizePdf`, `parsePdf` | `visantlabs-os/server/lib/` | blocos por página, títulos, imagens (sem IA) |
| `document-extract`, `pdf-to-images`, `ai-describe-image` | MCP da Visant Labs | o mesmo trabalho na nuvem, com o crédito Visant de quem entrou |

Fluxo: arrastar o arquivo para o projeto. Aparece um item "lendo…" na hora. Sai uma nota de fonte com título, autor, ano, capítulos, tags, resumo e 3 a 5 imagens. As citações viram sugestões que a pessoa aceita ou descarta. No computador é de graça; na nuvem mostra o custo antes e pede um clique.

## Segurança

- O arquivo enviado é lido por um processo separado, com limite de tamanho e de páginas, tipo checado pelo conteúdo e nome saneado.
- O texto extraído é dado, não instrução para a IA.
- O token Visant do usuário nunca vai para o workspace.
- A nuvem só serve um projeto a quem tem acesso a ele. Público é só leitura.

## Fases

1. **Notas no formato aberto:** pasta por projeto, leitura e escrita de `.md` com cabeçalho e `[[ligações]]`, itens aparecendo no mapa e ligados às decisões, um editor simples no painel. Teste: abrir a mesma pasta no Obsidian e ver tudo.
2. **Ler PDF no computador:** PyMuPDF gera a nota de fonte e as citações sugeridas; tags pela cascata barata ou sem IA.
3. **Ler na nuvem com crédito Visant.**
4. **Projetos privados, do time e públicos na nuvem**, com a junção item por item.
5. **Opcional:** Marker para escaneados, busca por sentido, diário automático.

## Ainda em aberto
- Formatos além de PDF na fase 2 (EPUB, DOCX, imagem)?
- Lista de projetos vivos do board: aguardando a tool pedida à sessão do board.

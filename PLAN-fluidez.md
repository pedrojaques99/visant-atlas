# Plano: fluidez + identidade do Atlas

Veredito do dono (11/12/26): "ficou bom, mas faltou mais fluidez". O que falta:
- troca de visões;
- painéis e cards;
- LP /atlas;
- visual/identidade.

## 1. Troca de visões (Constelação, Camadas, Quadro, Linha do tempo)
- Hoje a visão troca num corte seco. O certo é usar o View Transitions API nativo (`document.startViewTransition`), que já existe no Chrome e no Edge. Navegador sem suporte fica com o corte seco, como hoje.
- Os nós continuam os mesmos entre as visões. O grafo anima até as posições novas (tween de x/y em ~400ms, `EASE_IN_OUT`), em vez de remontar.
- O cabeçalho e o dock ficam parados. Só o conteúdo muda.

## 2. Painéis e cards
- O painel lateral entra e sai com `transform` + `opacity` (200ms, `EASE_OUT`). Nada de mexer em width.
- A prévia no hover espera ~120ms antes de aparecer, sem piscar, e cresce a partir do ponto de origem.
- O modo Foco esmaece os vizinhos com crossfade, e a câmera vai até o nó em vez de pular (`centerAt`/`zoom` com duração).
- Tokens únicos em `ui/motion.css`: `--ease-out`, `--ease-in-out`, `--dur-*`. Rodar `motion-lint` antes de considerar pronto.

## 3. LP /atlas (visantlabs-os)
- Constelação: ao focar, os nós deslizam até o lugar, sem só trocar a opacidade.
- O card de info sobe por baixo com crossfade.
- As abas das visões passam de crossfade de imagem para uma transição direcional curta.
- Vídeo curto (webm, 6–8s) do Atlas real trocando de visão, no lugar dos 3 prints estáticos.

## 4. Identidade: temas (decidido pelo dono em 11/12/26, vendo o artifact com as 3 direções)
O visual atual fica como tema **padrão**. As direções entram como temas, nesta ordem:
1. **Caderno** (B): pronto. Papel quadriculado, tinta escura, decisão trocada riscada a lápis. Seletor ao lado do idioma, `?tema=caderno`, guardado em `atlas.tema`.
2. **Constelação** (C): na gaveta, é o próximo.
3. **Carta náutica** (A): na gaveta, depois.

Tema novo = um bloco `:root[data-tema=…]` no CSS + uma entrada em `TEMAS` no boot. O canvas lê tudo pelos tokens (`--tinta`, `--rotulo`, `--grafo-bg`).

## Verificação
- `motion-lint` no Atlas e na LP; `npm test` no Atlas; CI verde na LP.
- 25% de velocidade no DevTools Animations; 390px e 1440px.
- Gravar antes/depois e mostrar ao dono antes de shipar.

# Escala: mapa com 1k+ nós

Dez/2026. Medido com 1.300 nós, todos com imagem (`npm run perf -- --gpu`, RX 6650 XT).

| | antes | agora |
|---|---|---|
| pan | ~15 qps | 60 qps |
| zoom | ~15 qps | 57 qps |
| física rodando | 30–35 qps | 60 qps |
| imagem remota ao abrir | todas (~100 MB) | nenhuma |
| imagem de nó | original (100 KB–3 MB) | webp ≤384 px (~10–30 KB) |

## Feito

1. **Desenho** (PR #35): recorte do que está fora da tela, bloco de cor abaixo de 10 px, miniaturas em folha única, grade espacial pros rótulos, ícone rasterizado uma vez, imagem remota sob demanda.
2. **Física**: com mais de 600 nós, a repulsão usa theta 1,5 e a colisão faz uma passada. Isso levou a física de 35 para 57–60 qps. Mapa pequeno mantém a precisão. Um Web Worker deixou de ser necessário: portar as 8 forças próprias (mola, âncora, arranjo, limite…) custaria caro e arriscaria o arrasto.
3. **Miniatura no servidor** (`scripts/miniatura.mjs`, `/api/mini`): sharp → webp de 96/192/384 px.
   - Cache em `.cache/mini`, fora do zip do workspace.
   - Mídia local segue a mesma regra de acesso de `/midia/`.
   - Remota só é buscada se for a imagem de um nó que a pessoa vê, então o servidor não vira proxy aberto.
   - O navegador para de reduzir imagem na thread do desenho.
4. **Portões**:
   - `npm run lint`: ESLint só com regras de correção. Pega nome não declarado, o bug do `filaMini` apagado.
   - `npm run perf`: mapa sintético de 1.300 nós. Falha com erro na página, imagem de fora ao abrir ou imagem de nó baixada inteira. Com `--gpu`, cobra também os qps.
   - Os dois rodam no CI (job `lint-perf`).

## Decidido não fazer agora

- **SQLite no lugar dos JSON:** não. O workspace em JSON é recurso, não limitação.
  - Ele vai inteiro num zip, dá para comparar com diff e é sincronizado com a nuvem.
  - Uns 20 scripts leem esses arquivos: MCP, sync, exportar, setup.
  - O maior mapa tem 1,8 MB: reescrever na gravação custa milissegundos.
  - **Gatilho para rever:** um mapa acima de ~20 MB, ou gravação concorrente perdendo edição.
- **PixiJS/sigma (WebGL):** não. O desenho não é o gargalo: com 3.000 nós, o pan fica em 59 qps e o zoom em 58. Trocar o motor reescreveria o desenho, o modo Design, a seleção e o arrasto.
  - **Gatilho para rever:** pan ou zoom abaixo de 45 qps em `npm run perf -- --gpu --nos <N>`.
- **Física num Web Worker:** só quando um mapa real passar de ~2.500 nós.
  - Com 3.000 nós a física cai para 31 qps. O `--perfil` mostra repulsão e colisão em ~50% da CPU.
  - O `distanceMax` na repulsão foi testado e não ajudou.
  - O caminho é rodar as forças da casa num Worker e mandar as posições ao canvas a cada quadro.
  - Hoje o maior mapa tem 1.290 nós, e nele a física roda a 60 qps.
- **Exportação paginada na API da Visant:** pedir ao time da API. Hoje a importação usa busca em bola de neve; a exportação deixaria a cobertura garantida.

# Regras da conversão

Referência: ler para explicar um resultado ou mudar o código.

## Glossário
- **Map**: o que o CSS não diz (títulos, spans, classes forçadas, `__remove__`). Sugestão = regras da casa + heurística; revista no modal; não é guardada (cada livro importa-se uma vez).
- **Intent**: o que o parágrafo quer — alinhamento, recuo, bloco, espaços, corpo, negrito/itálico, maiúsculas, filetes.
- **Translation**: Intent + Map + contexto → tag + classes + alinhamento.
- **Front matter**: páginas antes do Índice ou Sumário (não criam capítulos; Índice Remissivo, Onomástico e Analítico não contam).

## Opções e o porquê
- `--altura-imagens` (`height` em `vh`; 60 escolhido em teste no Adobe Digital Editions e no Apple Books): largura em % ficava pequena no Books, `max-width` em em ficava grande no Adobe. Capa e imagens no meio de texto não mudam.
- `--alvo` repetível; `--alvo=p.X=` volta a automático.

## EPUB já optimizado
- Deteção: CSS = o do editor e todas as classes do texto existem nele.
- `analyze` avisa; `convert` devolve-o tal e qual (optimizar de novo perdia `h1`/`h3`).
- Na app entra direto, sem modal.

## Tradução automática
CSS resolvido (estilo + overrides + `#id`, shorthands expandidos):

| Original | Editor |
|---|---|
| centrado / direita·esquerda / justificado | `p-center` / `style="text-align:…"` / nada |
| recuo 1.ª linha | `p-indent` |
| recuo pendente, margem ≥ 1.5em / mais curto | `alinea` / normal |
| margem esquerda ≥ 1em | `p-quote` (+ `p-indent` se recuo); na página do Índice/Sumário → `p-indice-sub` (salvo `p-quote` pedido no mapa) |
| acima ≥ 0.5em / ≥ 3em · abaixo ≥ 0.5em | `p-top` / `p-space` · `p-bottom` |
| parágrafo/título vazio | sai; `p-top` no seguinte |
| só ornamentos, centrado (`✻`, `* * *`) | `p-asterisk` (salvo classe pedida no mapa) |
| corpo < 95% do texto corrente | `p-small` |
| negrito / itálico / ambos | `p-bold` / `p-italic` / `p-bold-italic` |
| maiúsculas · filetes | `p-uppercase` · `p-border-top/bottom` |

- Exceções: notas e tabelas sem classes; `p-legendas` tira `p-small`/`p-bottom`/`p-indent`; títulos só alinhamento.

## Mapa
- Formato: `{ "classes": { "p.X": { "target", "origem", "count", "sample", "css" } } }`.
- `p.X`:
  - `h1` capítulo (`<h1>` seguidos → `A<br/>B`);
  - `h2` sub-capítulo (só se o TOC tiver);
  - `h3` subtítulo;
  - classe do editor (ex. `p-legendas`, `p-bold`) — alinea/quote/small/legendas substituem só a forma;
  - `""` automático;
  - título sem letras/números (`*`) → `p-asterisk`;
  - `__own__` (modal: "Estilo próprio"; CLI: `--estilo=`): estilo personalizado do livro com o mesmo nome e as propriedades do original (sem `font-family`; acentos saem do nome; notas/tabelas e nomes de classes do editor ficam automáticos). A importação leva-o para a folha de estilos do livro.
- `span.X`: `i b u sup sub small-caps drop-cap` (combináveis), só com efeito real no CSS; resto desembrulhado.
- `__remove__`: apaga elemento **e** conteúdo; só lixo comprovado e confirmado.
- Sugestões: corpo ≥ 1.6× → `h1`; ≥ 1.1× → `h3` (só pelo tamanho, nunca pelo nome do estilo); "legenda" → `p-legendas`; spans pelo CSS.

## Títulos dos capítulos
- Só do `<title>` de cada ficheiro, nunca do nav (no InDesign é o page-list: "1", "161"…).
- Sem título (junta ao anterior): vazio, sem letras/números ou = nome do ficheiro — regra única `chapterTitleOf`.
- Chamadas de nota saem do nome ("SOMBRA(143)" → "SOMBRA").
- `<title>` repetido em vários ficheiros → só o 1.º cria capítulo.
- `Ficha Técnica`:
  - parágrafo-rótulo (autor/autora/autores, revisão, capa, design da capa, ISBN; < 120 car.) em qualquer página;
  - ficha (©/ISBN/"Título original") com título falso ou antes do Índice.
- `Rosto`:
  - rótulo "Título"/"Título original" (com ou sem ":") noutra página ("Sun Tzu disse:" é título real);
  - antes do Índice com títulos/imagem (títulos viram parágrafos).
- Texto simples e dedicatórias mantêm o `<title>`.
- Resultado típico: **Capa · Rosto · Ficha Técnica · Índice · capítulos**.

## Estrutura e limpeza
- **Notas**: `a._idFootnoteLink` → `sup > a[noteref]`; `section._idFootnotes` → `div.footnotes-section > div.footnote` (`<div>`, não `<aside>`: leitores como o Apple Books escondem `<aside epub:type="footnote">`; o mesmo no export da app).
- **Nomes de imagens** com caracteres estranhos (parênteses, espaços, acentos) simplificam-se sempre (`ROSTO_(1).png` → `ROSTO_1.png`), no ficheiro, no OPF e nas referências.
- **Acessibilidade** (a capa conta na conversão do InDesign; não prova a conformidade WCAG; na Importação InDesign da app não há onde descrever as imagens): passa = imagens com texto alternativo (ou decorativas; "Imagem", "Imagem importada", "Imagem {nome do ficheiro}" e as descrições automáticas "… AI generated content" não contam), índice de navegação e língua. A mesma regra (`src/utils/accessibility.ts`) vale no export da app.
  - nos dois casos, havendo `schema:access*`: `accessMode` ganha `visual` com imagens; `accessibilityFeature` reflete o livro (`alternativeText` só com imagens todas descritas, `tableOfContents`, `printPageNumbers`+`pageNavigation` com lista de páginas; `none` sai);
  - passa e o `accessibilitySummary` diz "conforms to WCAG 2.x Level …" sem `dcterms:conformsTo` → acrescenta-o;
  - não passa → saem `conformsTo`, `a11y:certifi*` e as frases com WCAG; sai `accessModeSufficient: textual` se faltar alt; aviso com o motivo;
  - dizer ao utilizador o motivo.
- **Metadados**: `--isbn` substitui o identificador ISBN (ou acrescenta `isbn-id`; o `urn:uuid` fica); `pageBreakSource` sai sempre como `urn:isbn:978…`, sem espaço.
- **Quebras de página**: mantêm `id`/`aria-label`; `<div>` → `<span>` vazio no parágrafo seguinte; nº da nota lá dentro sai para a linha da nota.
- **Notas no fim do livro** (`endnotes.ts`, só com o "sim" do utilizador; na app: caixa no modal, desligada por omissão):
  - um ficheiro de parágrafos começados por nº elevado, a reiniciar em 1 por capítulo; um ficheiro por capítulo;
  - cada grupo vai para o fim do capítulo, ligado nos dois sentidos; saem o ficheiro, os títulos dos grupos, as suas quebras de página e as entradas no índice/nav/ncx;
  - chamada sem expoente (ex. "…na Terra76" em versaletes) passa a `<sup>` se for a única candidata, colada a palavra/pontuação e depois da chamada de uma nota anterior (legendas ficam mais à frente); avisada no `analyze` e no `convert`;
  - nota sem chamada fica na lista e é avisada;
  - em dúvida (grupos ≠ capítulos, salto na numeração, texto que não é nota) recusa e não altera nada.
- **`<br/>` do paginador** (parágrafos e notas; títulos nunca), só com o "sim" do utilizador:
  - a meio da frase / depois do fim da frase → espaço;
  - hífen ou barra repetidos (`não-⏎-instr.`, `a/⏎/b`) → um;
  - hífen no fim da linha → junta, mantém o hífen;
  - no início/fim do parágrafo → sai;
  - na app: caixa no modal, desligada por omissão.
- **Sai**: CSS/fontes do InDesign, `style=""`, classes de tabelas/imagens/listas/links, `<div>` contentores (id referenciado passa ao 1.º filho), hífenes discricionários (`U+00AD`), `nav` do spine.
- **Fica**: nomes dos ficheiros (salvo imagens com caracteres estranhos), imagens, capa, OPF/metadados, `toc.ncx`, `nav` (com page-list).

## Corrigir sem optimizar (`fix`, `apply-alt`)
- Editam o XHTML original: o resto do ficheiro fica igual.
- `fix`: tira o `href` de ligações internas partidas; `nav` e `ncx` ficam (lá a ligação é obrigatória).
- `apply-alt`: escreve `alt`/`role` nas `<img>` e declara conformidade se o livro passar; nunca a retira.

## Verificação — diferenças esperadas
- Separadores `*` → `p-asterisk` (itálico).
- Nº da nota dentro da quebra → linha da nota ("sem par").
- Valores do editor (recuo 2.15em, espaço 30px, `p-small` 0.85em) ≠ original.
- Texto comparado sem espaços e com `--`/`//` = `-`/`/` (junção dos `<br/>`).

## Dependências na app
- `src/utils/chapter-title.ts` — `chapterTitleOf`.
- `src/services/import/epub-importer.ts` — títulos do `<title>`, notas com vários parágrafos, espaço no `<sup>` da nota.
- `src/utils/html-cleaner.ts` — `flattenHeadingText` sem chamadas de nota.

## Onde está o código
- Vive na app: `src/services/indesign/` — o mesmo da **Importação InDesign** (menu do utilizador, debaixo de "Importação EPUB 2.0").
- Na app: analisa → modal (dúvidas em destaque, `<br/>`) → optimiza → verifica → importa.
- Esta pasta só tem a CLI (`optimize.ts`, `args.ts`, `alt.ts`, `validate.ts`), que importa direto de `src/services/indesign/`; `estilos-base.json` é um link para o da app.

| Ficheiro | Papel |
|---|---|
| `commands.ts` | `analyzeBook(bytes, {baseStyles})` → `map`, `bodySize`, `lineBreaks`, `endnotes`, `alreadyOptimized` · `optimizeBook(bytes, map, editorCss, {joinLineBreaks, moveEndnotes, imageHeight})` = convert + verify + política (`problems` bloqueiam, `warnings` avisam) |
| `commands.ts` (clean) | `cleanAndVerify(bytes, {joinLineBreaks, moveEndnotes, alts, title…})` = ação **Optimizar**: só limpa (fontes, `style`/`type` vazios, `<div>` contentores, âncoras vazias, nav do spine, nomes de imagens, metadados e acessibilidade); classes e CSS do InDesign ficam; mesma política de `problems`/`warnings` |
| `book.ts` | `openBook(bytes)`: OPF, cascata do CSS (`resolve`), documentos, `bodySize`, `referencedIds`, `frontMatter`; DOM nativo (bun: `happy-dom.ts`) |
| `translate.ts` | `intentOf`, `translateParagraph`, `translateSpan`, `preservedOf` — toda a regra e limiares |
| `endnotes.ts` | `moveEndnotes(bytes)`: notas do fim do livro → fim de cada capítulo, antes do convert |
| `alt-texts.ts` | `listImages(bytes)` (capa e conteúdo), `applyAlts` (opção `alts` do `optimizeBook`; `title`/`author`/`publisher`/`isbn` substituem os do OPF (o título também no ncx)) |
| `alt.ts` (aqui) | Só CLI: página local de aprovação (127.0.0.1, endereço secreto) |
| `titles.ts` | `indesignTitle` (Ficha Técnica, Rosto); usa `chapterTitleOf` |
| `editor.ts` | `editorVocabulary(css)`, `editorExportCss(DEFAULT_CSS)` (CSS de saída, sem editor-only, `@font-face` nem cores só de ecrã: notas vermelhas no editor saem `#1a1a1a`; `NOTE_LINK_CSS` no fim: nº da nota sem sublinhado, URLs das notas sublinhados) |
| `estilos-base.json` | Regras da casa por `tag.classe` (sem maiúsculas), antes da heurística |
| `tests/` | `bun test src/services/indesign`; caso novo = teste novo |
| `optimize.ts` (aqui) | Só CLI: lê o EPUB, escreve `optimizados/`, imprime |
| `args.ts` (aqui) | Só CLI: `parseArgs`, `applyTargets` (`--alvo`/`--estilo`); testes em `tests/cli-args.test.ts` |
| `validate.ts` (aqui) | Só CLI: notas, EPUBCheck e ACE sobre o EPUB convertido |

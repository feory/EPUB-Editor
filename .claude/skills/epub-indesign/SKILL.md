---
name: epub-indesign
description: Trabalha EPUBs exportados do Adobe InDesign — optimizar (só limpar o lixo do InDesign), adaptar aos estilos do editor desta app, validar (notas, EPUBCheck, ACE), analisar, ou descrever as imagens (texto alternativo). Usar quando pedirem para optimizar, limpar, converter, adaptar ou validar um EPUB do InDesign, prepará-lo para importar no editor, ou descrever as suas imagens. Usar também para corrigir erros do EPUBCheck ou do ACE (ligações partidas, imagens sem alt) sem mais alterações.
---

# EPUB do InDesign

Correr da raiz do projeto (cada comando com o caminho completo: o shell não guarda variáveis entre chamadas). O `.epub` original fica sempre intocado.

## Ações

O utilizador escolhe o que fazer. Se o pedido não o diz, perguntar (AskUserQuestion), com a recomendação. Seguir só a secção da ação escolhida; o que é comum a várias está no fim.

| Ação | O que faz | Comando | Saída |
|---|---|---|---|
| [Analisar](#analisar) | mostra metadados, mapa sugerido, `<br/>`, notas e imagens sem alt | `analyze` | — |
| [Optimizar](#optimizar) | só limpa o lixo do InDesign; classes e aspeto ficam | `clean` | `<dir>/limpos/` |
| [Adaptar ao editor](#adaptar-ao-editor) | classes e valores do editor, para importar | `convert` | `<dir>/optimizados/` |
| [Validar](#validar) | notas, EPUBCheck e ACE sobre o EPUB tal como está | `validate` | — |
| Só mover as notas | move as notas do fim do livro, nada mais muda (sem verificação: reordenar muda a ordem do texto) | `notes` | `<dir>/notas/` |
| [Corrigir erros](#corrigir-erros) | só retira ligações partidas | `fix` | `<dir>/corrigidos/` |
| [Texto alternativo](#texto-alternativo) | descreve as imagens | `images`, `alt`, `apply-alt` | `<dir>/corrigidos/` |

## Analisar

`bun .claude/skills/epub-indesign/optimize.ts analyze <livro.epub>` → título, autor, editora, ISBN, mapa sugerido, `<br/>` do paginador, notas no fim do livro, imagens sem texto alternativo (capa incluída), "já optimizado". Não grava.

"Já optimizado" → o `convert` devolve-o igual: pedir o EPUB original.

Feito quando cada linha do mapa foi revista contra a checklist (a mesma da modal e do Bruno: vem de `shared/indesign-rules.js`; não editar à mão, `bun test server/indesign-rules.test.js` mostra o texto certo):
<!-- regras:início -->
- h1 só nos títulos de capítulo do índice original; aforismos, rosto, nome do autor, "FIM" → "" (automático) ou h3
- h2 só se o índice do livro tiver sub-capítulos; subtítulos → h3; legendas → p-legendas; citações → p-quote
- h1/h2 em 40 ou mais parágrafos de uma classe: perguntar se são mesmo capítulos ou subtítulos (h3)
- __remove__ apaga o texto: só lixo comprovado e sempre com o "sim" do utilizador
<!-- regras:fim -->

## Optimizar

Tira fontes embutidas (`@font-face`, `font-family`), `style=""`/`type=""` vazios, `<div>` contentores, âncoras vazias, `<li></li>` e o nav do spine; simplifica nomes de imagens; acerta metadados e acessibilidade. **Nunca sem aprovação**:

1. [Analisar](#analisar): mostra a "Optimização prevista".
2. [Perguntar](#perguntar) só o que se aplica ao `clean`: `<br/>` do paginador, notas no fim do livro, imagens sem alt e metadados. `--alvo` e `--estilo` são do Adaptar.
3. Se aceitou o texto alternativo: [Texto alternativo](#texto-alternativo).
4. Pedir aprovação (AskUserQuestion: Aprovar / mudar) com a "Optimização prevista" e as escolhas. Não correr o `clean` antes do "sim"; se pedir mudanças, voltar ao 2.
5. `bun .claude/skills/epub-indesign/optimize.ts clean <livro.epub> [--juntar-br] [--mover-notas] [--substituir=<de>=<para>] [--alt=…] [--titulo=…] [--autor=…] [--editora=…] [--isbn=…]` com só as opções aprovadas.
6. [Relatar](#relatar); acaba em descarregar, não em importar.

## Adaptar ao editor

Usa as classes e os valores **do editor**, mantendo a **intenção** do original (alinhamento, recuo, espaços, negrito/itálico); notas e quebras no modelo da app.

1. [Analisar](#analisar).
2. [Perguntar](#perguntar).
3. Se aceitou o texto alternativo: [Texto alternativo](#texto-alternativo).
4. `bun .claude/skills/epub-indesign/optimize.ts convert <livro.epub> [opções]`
   - Alvos: `h1`–`h6`, classes do editor (`"p-center p-bold"`), vazio (automático), `__remove__`; em `span.X`: `i b u sup sub small-caps drop-cap`.
   - Opção, classe ou alvo desconhecido → erro, nada gravado.
   - Resultado inesperado numa classe, título, nota, imagem ou metadado → ler [`REGRAS.md`](REGRAS.md) antes de explicar ou corrigir.
   - Mudou `src/services/indesign/` → `bun test` e reconverter.
5. [Relatar](#relatar); falta importar na HomePage e confirmar a Estrutura.

## Validar

`bun .claude/skills/epub-indesign/optimize.ts validate <livro.epub>`, depois [Relatar](#relatar).

## Corrigir erros

`bun .claude/skills/epub-indesign/optimize.ts fix <livro.epub>` (já valida), depois [Relatar](#relatar). O que o `fix` resolve está em [`ERROS.md`](ERROS.md).

## Texto alternativo

Seguir [`ALT-TEXTO.md`](ALT-TEXTO.md). Feito quando a página de aprovação gravou `<dir>/<livro>.alt.json`.

- Dentro de Optimizar ou Adaptar: passar o ficheiro em `--alt=`.
- Pedido sozinho: `bun .claude/skills/epub-indesign/optimize.ts apply-alt <livro.epub> <dir>/<livro>.alt.json` (já valida). Não correr `clean` nem `convert`: o utilizador quer o ficheiro dele, só com as descrições.

## Perguntar

AskUserQuestion, tudo junto, com amostras e recomendação. Se o livro já foi convertido nesta conversa, propor as escolhas anteriores.

| Quando | Perguntar | Opção do `convert` |
|---|---|---|
| notas no fim do livro | mover? dizer o total, as sem chamada e as chamadas sem expoente que passam a chamada; as sem chamada dão `✗` na validação das notas: corrigir no InDesign ou apagá-las | `--mover-notas`, `--apagar-notas-sem-chamada` |
| erro de texto do original (ex. ISBN da Ficha Técnica) | corrigir? o texto certo | `--substituir=<de>=<para>` (repetível; só texto, não atributos; sem ocorrência é erro; a verificação compara com o livro já corrigido) |
| `<br/>` do paginador | juntar? total, contagem e 1 exemplo de cada tipo | `--juntar-br` |
| imagens sem `alt` | preencher? | `--alt=` ([Texto alternativo](#texto-alternativo)) |
| título, autor, editora ou ISBN marcados "PERGUNTAR" | quais? sugerir pelo Rosto/Ficha Técnica (o `analyze` mostra o e-ISBN encontrado). O ISBN do EPUB é o que o utilizador der ou o do nome do ficheiro; um ISBN sem "e-" na ficha é o impresso, engano: trocá-lo por `--substituir=<de>=<para>` e pôr o mesmo em `--isbn=` (metadado e ficha ficam iguais) | `--titulo=`, `--autor=`, `--editora=`, `--isbn=` |
| h1/h2 em 40 ou mais parágrafos de uma classe, `<title>` estranhos, dúvida entre citação/alínea/legenda | que alvo? | `--alvo=<tag.classe>=<alvo>` |
| `__remove__` | apagar? | `--alvo=…=__remove__` |

Só quando o utilizador pedir:
- `--estilo=<classe>`: estilo próprio, com o nome e as propriedades do original;
- `--altura-imagens=<1-100>` (queixa do tamanho das imagens; sugerir 60): altura em % do ecrã.

Resposta só deste livro → opção do `convert`. Regra para todos os livros → `estilos-base.json`.

## Relatar

Erros (`✗`) e avisos (`⚠`): seguir [`ERROS.md`](ERROS.md): nunca anunciar sucesso, nem entregar um ficheiro com `✗` por resolver.

O `convert` e o `clean` verificam (texto, imagens, notas, quebras) e, como o `fix` e o `apply-alt`, correm as três validações no fim.

Feito quando o utilizador recebeu:
- o caminho do ficheiro, se algum foi gravado, e o que mudou em palavras simples (metadados, notas apagadas, texto alternativo); nunca os nomes das opções (`--…`) nem os caminhos passados nelas;
- uma linha por validação (notas, EPUBCheck, ACE), com o detalhe de cada `✗`; validação que não correu conta como `✗`; um livro sem notas passa (`✓ 0 notas` é `✓`);
- cada `⚠` com o motivo;
- o que falta fazer por ele.

"imagens" na linha de verificação conta as do texto, sem a capa (a capa não entra nessa contagem).

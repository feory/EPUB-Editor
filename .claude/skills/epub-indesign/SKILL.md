---
name: epub-indesign
description: Trabalha EPUBs exportados do Adobe InDesign — optimizar (só limpar o lixo do InDesign), adaptar aos estilos do editor desta app, validar (notas, EPUBCheck, ACE), analisar, ou descrever as imagens (texto alternativo). Usar quando pedirem para optimizar, limpar, converter, adaptar ou validar um EPUB do InDesign, prepará-lo para importar no editor, ou descrever as suas imagens.
---

# EPUB do InDesign

Correr da raiz do projeto, com `S=.claude/skills/epub-indesign/optimize.ts`. O `.epub` original fica sempre intocado.

## 0. Ação

O utilizador escolhe o que fazer. Se o pedido não o diz, perguntar (AskUserQuestion), com a recomendação:

| Ação | O que faz | Comando | Saída |
|---|---|---|---|
| **Analisar** | mostra metadados, mapa sugerido, `<br/>`, notas e imagens sem alt; não grava | `analyze` | — |
| **Optimizar** | só limpa: tira fontes embutidas (`@font-face`, `font-family`), `style=""`/`type=""` vazios, `<div>` contentores, âncoras vazias, `<li></li>` e o nav do spine; simplifica nomes de imagens; metadados e acessibilidade. Classes e aspeto do InDesign ficam | `clean` | `<dir>/limpos/` |
| **Adaptar ao editor** | classes e valores **do editor**, mantendo a **intenção** do original (alinhamento, recuo, espaços, negrito/itálico); notas e quebras no modelo da app — para importar | `convert` | `<dir>/optimizados/` |
| **Validar** | notas, EPUBCheck e ACE sobre o EPUB dado, tal como está | `validate` | — |
| **Texto alternativo** | passo 3; entra no `clean` ou no `convert` seguinte (`--alt=`) | `images` + `alt` | `<livro>.alt.json` |

Optimizar e Adaptar correm a verificação (texto, imagens, notas e quebras perdidos = `✗`) e as três validações no fim. Seguir só os passos da ação escolhida:
- Analisar: 1.
- Optimizar — **nunca sem aprovação**: ver «Receita do Optimizar» a seguir.
- Adaptar ao editor: 1 → 5.
- Validar: `bun $S validate <livro.epub>` e relatar como no passo 5.

### Receita do Optimizar

1. `analyze` (passo 1): mostra a "Optimização prevista".
2. Perguntar só o que se aplica ao `clean` (passo 2): `<br/>` do paginador, imagens sem alt e metadados. Notas no fim do livro, `--alvo` e `--estilo` são do Adaptar.
3. Se aceitou o texto alternativo: passo 3.
4. **Pedir aprovação** (AskUserQuestion: Aprovar / mudar) com a "Optimização prevista" e as escolhas do passo 2. Não correr o `clean` antes do "sim"; se pedir mudanças, voltar ao 2.
5. `bun $S clean <livro.epub> [--juntar-br] [--alt=…] [--titulo=…] [--autor=…] [--editora=…] [--isbn=…]` com só as opções aprovadas.
6. Relatar (passo 5): acaba em descarregar, não em importar.

## 1. Analisar

- `bun $S analyze <livro.epub>` → título, autor, editora, ISBN, mapa sugerido, `<br/>` do paginador, notas no fim do livro, imagens sem texto alternativo (capa incluída), "já optimizado". Não grava.
- "Já optimizado" → o `convert` devolve-o igual: pedir o EPUB original.

Feito quando cada linha do mapa foi revista contra a checklist (a mesma da modal e do Bruno: vem de `shared/indesign-rules.js`; não editar à mão, `bun test server/indesign-rules.test.js` mostra o texto certo):
<!-- regras:início -->
- h1 só nos títulos de capítulo do índice original; aforismos, rosto, nome do autor, "FIM" → "" (automático) ou h3
- h2 só se o índice do livro tiver sub-capítulos; subtítulos → h3; legendas → p-legendas; citações → p-quote
- h1/h2 em 40 ou mais parágrafos de uma classe: perguntar se são mesmo capítulos ou subtítulos (h3)
- __remove__ apaga o texto: só lixo comprovado e sempre com o "sim" do utilizador
<!-- regras:fim -->

## 2. Perguntar

AskUserQuestion, tudo junto, com amostras e recomendação. Se o livro já foi convertido nesta conversa, propor as escolhas anteriores.

| Quando | Perguntar | Opção do `convert` |
|---|---|---|
| notas no fim do livro | mover? dizer o total, as sem chamada e as chamadas sem expoente que passam a chamada | `--mover-notas` |
| `<br/>` do paginador | juntar? total, contagem e 1 exemplo de cada tipo | `--juntar-br` |
| imagens sem `alt` | preencher? | `--alt=` (passo 3) |
| título, autor, editora ou ISBN marcados "PERGUNTAR" | quais? sugerir pelo Rosto/Ficha Técnica (o `analyze` mostra o e-ISBN encontrado) | `--titulo=`, `--autor=`, `--editora=`, `--isbn=` |
| h1/h2 em 40 ou mais parágrafos de uma classe, `<title>` estranhos, dúvida entre citação/alínea/legenda | que alvo? | `--alvo=<tag.classe>=<alvo>` |
| `__remove__` | apagar? | `--alvo=…=__remove__` |

Só quando o utilizador pedir:
- `--estilo=<classe>`: estilo próprio, com o nome e as propriedades do original;
- `--altura-imagens=<1-100>` (queixa do tamanho das imagens; sugerir 60): altura em % do ecrã.

Resposta só deste livro → opção do `convert`. Regra para todos os livros → `estilos-base.json`.

## 3. Texto alternativo (se aceite)

Seguir [`ALT-TEXTO.md`](ALT-TEXTO.md). Feito quando a página de aprovação gravou `<dir>/optimizados/<livro>.alt.json`.

## 4. Converter (Adaptar ao editor)

`bun $S convert <livro.epub> [opções]`

- Alvos: `h1`–`h6`, classes do editor (`"p-center p-bold"`), vazio (automático), `__remove__`; em `span.X`: `i b u sup sub small-caps drop-cap`.
- Opção, classe ou alvo desconhecido → erro, nada gravado.
- `✗` = texto, imagens, notas ou quebras de página perdidos (saída ≠ 0); `⚠` = aviso a transmitir.
- Resultado inesperado numa classe, título, nota, imagem ou metadado → ler [`REGRAS.md`](REGRAS.md) antes de explicar ou corrigir.

Feito quando não há `✗` na conversão. Com `✗` o ficheiro não é gravado (`--forcar` grava mesmo assim, só se o utilizador o pedir): dizer o que se perdeu e propor outra opção, nunca anunciar sucesso. Mudou `src/services/indesign/` → `bun test` e reconverter.

## 5. Relatar

O `convert` e o `clean` correm as três validações (só elas: `bun $S validate <livro.epub>`).

Feito quando o utilizador recebeu:
- o caminho do ficheiro e as opções aplicadas;
- uma linha por validação (notas, EPUBCheck, ACE), com o detalhe de cada `✗`; validação que não correu conta como `✗`;
- cada `⚠` com o motivo;
- o que falta fazer por ele: no Adaptar, importar na HomePage e confirmar a Estrutura; no Optimizar, só descarregar (`<dir>/limpos/`; não é para importar).

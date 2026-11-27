---
name: epub-indesign
description: Converte um EPUB exportado do Adobe InDesign para os estilos do editor desta app e valida-o. Usar quando pedirem para optimizar, limpar ou converter um EPUB do InDesign, prepará-lo para importar no editor, ou descrever (texto alternativo) as suas imagens.
---

# EPUB do InDesign → estilos do editor

Meta: classes e valores **do editor**, mantendo a **intenção** do original (alinhamento, recuo, espaços, negrito/itálico).

Correr da raiz do projeto, com `S=.claude/skills/epub-indesign/optimize.ts`. O `.epub` original fica intocado; a saída vai para `<dir>/optimizados/`.

## 1. Analisar

- `bun $S analyze <livro.epub>` → título, autor, editora, ISBN, mapa sugerido, `<br/>` do paginador, notas no fim do livro, imagens sem texto alternativo (capa incluída), "já optimizado". Não grava.
- "Já optimizado" → o `convert` devolve-o igual: pedir o EPUB original.

Feito quando cada linha do mapa foi revista contra a checklist:
- `h1` só nos títulos do índice original (aforismos, rosto, autor, "FIM" → `""` ou `h3`);
- subtítulos `h3`, legendas `p-legendas`, citações `p-quote`;
- `__remove__` apaga o texto: só lixo comprovado.

## 2. Perguntar

AskUserQuestion, tudo junto, com amostras e recomendação. Se o livro já foi convertido nesta conversa, propor as escolhas anteriores.

| Quando | Perguntar | Opção do `convert` |
|---|---|---|
| notas no fim do livro | mover? dizer o total, as sem chamada e as chamadas sem expoente que passam a chamada | `--mover-notas` |
| `<br/>` do paginador | juntar? total, contagem e 1 exemplo de cada tipo | `--juntar-br` |
| imagens sem `alt` | preencher? | `--alt=` (passo 3) |
| título, autor, editora ou ISBN marcados "PERGUNTAR" | quais? sugerir pelo Rosto/Ficha Técnica (o `analyze` mostra o e-ISBN encontrado) | `--titulo=`, `--autor=`, `--editora=`, `--isbn=` |
| `h1` em muitas linhas, `<title>` estranhos, dúvida entre citação/alínea/legenda | que alvo? | `--alvo=<tag.classe>=<alvo>` |
| `__remove__` | apagar? | `--alvo=…=__remove__` |

Só quando o utilizador pedir:
- `--estilo=<classe>`: estilo próprio, com o nome e as propriedades do original;
- `--altura-imagens=<1-100>` (queixa do tamanho das imagens; sugerir 60): altura em % do ecrã.

Resposta só deste livro → opção do `convert`. Regra para todos os livros → `estilos-base.json`.

## 3. Texto alternativo (se aceite)

Seguir [`ALT-TEXTO.md`](ALT-TEXTO.md). Feito quando a página de aprovação gravou `<dir>/optimizados/<livro>.alt.json`.

## 4. Converter

`bun $S convert <livro.epub> [opções]`

- Alvos: `h1`–`h6`, classes do editor (`"p-center p-bold"`), vazio (automático), `__remove__`; em `span.X`: `i b u sup sub small-caps drop-cap`.
- Opção, classe ou alvo desconhecido → erro, nada gravado.
- `✗` = texto, imagens, notas ou quebras de página perdidos (saída ≠ 0); `⚠` = aviso a transmitir.
- Resultado inesperado numa classe, título, nota, imagem ou metadado → ler [`REGRAS.md`](REGRAS.md) antes de explicar ou corrigir.

Feito quando não há `✗` na conversão. Mudou `src/services/indesign/` → `bun test` e reconverter.

## 5. Relatar

O `convert` corre as três validações (só elas: `bun $S validate <livro.epub>`).

Feito quando o utilizador recebeu:
- o caminho do ficheiro e as opções aplicadas;
- uma linha por validação (notas, EPUBCheck, ACE), com o detalhe de cada `✗`; validação que não correu conta como `✗`;
- cada `⚠` com o motivo;
- o que falta fazer por ele: importar na HomePage e confirmar a Estrutura.

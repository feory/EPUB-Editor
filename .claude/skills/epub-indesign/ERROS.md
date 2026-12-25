# Erros do EPUB do InDesign

Nunca anunciar sucesso, nem entregar um ficheiro com `✗` por resolver.

## Na conversão (`convert`, `clean`)

`✗` = texto, imagens, notas ou quebras de página perdidos (saída ≠ 0): o ficheiro **não** é gravado. `⚠` = aviso a transmitir. `--forcar` grava mesmo assim, só se o utilizador o pedir. Dizer o que se perdeu (a contagem `antes → depois`, ou o excerto do texto) e propor outra opção:

| Perdeu | Causa mais provável | Propor |
|---|---|---|
| texto | um `__remove__` no mapa | rever os alvos; repor com `--alvo=<tag.classe>=` (volta a automático) |
| texto, com `--mover-notas` | o movimento das notas | reconverter sem `--mover-notas` |
| imagens, quebras de página, notas | não se sabe | mostrar a contagem; não corrigir à mão nem adivinhar |

## Na validação (notas, EPUBCheck, ACE)

O ficheiro **foi** gravado e o `✗` fica no relatório. Propor a correção em vez de só relatar; nunca editar o XHTML à mão.

| Erro | Correção |
|---|---|
| EPUBCheck `RSC-012`/`RSC-007` (destino ou ficheiro que não existe), ACE `link-name` numa dessas ligações | `fix` (sai só o `href`; texto e imagens ficam) |
| ACE: imagem sem texto alternativo | [Texto alternativo](SKILL.md#texto-alternativo) |
| outro | dizer que a skill não o corrige, onde está (ficheiro e linha) e o que mudar no InDesign |

`⚠ dcterms:conformsTo`: não é erro. É o campo onde o livro declara a norma que cumpre (lojas e Lei Europeia da Acessibilidade). Entra sozinho no `clean`, `convert` e `apply-alt` quando todas as imagens têm texto (ou são decorativas), há índice de navegação e língua, e o livro já declara WCAG em texto.

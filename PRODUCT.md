# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Equipa interna da Almedina (editores e produção), que transforma ficheiros de impressão (PDF, InDesign/IDML, Word, EPUB antigo) em EPUB3 acessível. Há dois papéis na aplicação: utilizador e administrador.

## Product Purpose

Importar um livro, revê-lo e corrigi-lo num editor, validá-lo e exportá-lo em EPUB3. Um livro está bem feito quando:

- passa o ACE e o EPUBCheck e cumpre os requisitos de acessibilidade;
- é fiel à edição impressa (texto, estilos, notas, números de página);
- exigiu pouca limpeza manual.

## Positioning

Um só sítio para todo o percurso, do ficheiro de impressão ao EPUB3 validado: importadores que reconstroem a estrutura do livro (capítulos, notas, figuras, índices, lista de páginas), editor próprio para a corrigir e validação integrada.

## Operating Context

- Origens: PDF, DOCX, IDML, EPUB exportado do InDesign, EPUB 2.0.
- Fluxo: importar (com mapeamento de estilos) → editar por capítulos → galeria e texto alternativo → índice e lista de páginas → validar → exportar. O PDF impresso serve de referência.
- Os livros podem ser partilhados entre utilizadores; há estados em curso e concluído, reciclagem, e um painel de administração.

## Capabilities and Constraints

- Importação, editor rich-text (TinyMCE), notas de rodapé, galeria de imagens, ligações do índice, page-list, revisão gramatical (LanguageTool), validação (ACE, EPUBCheck, ligações, notas) e exportação EPUB3.
- Assistente de IA "Bruno", no editor e na página inicial.
- Stack: Bun, SQLite, React, TinyMCE, Vite.
- Os livros têm milhares de blocos: o editor tem de se manter rápido.
- Terminologia: ver `GLOSSARY.md` e `CLAUDE.md` (ex.: «Ligação do Índice», «Estilo de parágrafo»).

## Brand Commitments

- Interface em português europeu (PT-PT).
- O assistente chama-se Bruno.
- Manter o aspeto atual: o trabalho de design estende a interface existente, não a redesenha.

## Product Principles

1. O livro exportado é acessível: a acessibilidade é requisito, não acabamento.
2. A edição impressa é a referência; nada se perde sem aviso.
3. Poupar trabalho manual por título, sem decidir pelo utilizador quando há dúvida.
4. O que altera o livro é proposto, visível e reversível.
5. Estender os padrões que a equipa já conhece antes de criar outros.

## Accessibility & Inclusion

A própria interface da aplicação deve cumprir WCAG 2.2 AA. É o objetivo; ainda não foi auditada contra ele.

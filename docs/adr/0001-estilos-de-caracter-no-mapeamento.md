# 1. Estilos de carácter do IDML vivem no mapeamento dos estilos de parágrafo

Data: 2026-12-10 · Estado: aceite

## Contexto

A importação IDML deixa o utilizador escolher o destino de cada estilo de carácter (itálico, versaletes, estilo novo `c-…`).
O mapeamento dos estilos de parágrafo (`DocxStyleMapping`) já viaja da janela de importação até `extractIdml` por seis
passagens (janela → WorkPage → useEbookWork → useEbookImport → import-file → extract).

## Decisão

Os estilos de carácter entram no mesmo `DocxStyleMapping`, com a chave completa `CharacterStyle/…` (a dos parágrafos é o
nome sem prefixo, por isso nunca colidem), `target: 'auto'` e o destino em `char` (ou `custom` para um estilo novo).
`src/services/import/idml/char-styles.ts` é o dono da convenção (`isCharKey`, `charOverride`).

## Consequências

- Nenhuma passagem de argumento nova; `withCustomStyles` cria as classes `c-` sem mudar.
- Quem percorre o mapeamento tem de saber que pode haver chaves de carácter. Hoje nenhum consumidor tropeça nelas:
  `importEstimate` percorre a lista de estilos de parágrafo, `resolveStyle`/`hasUserMappedStyle` procuram pelo nome do
  parágrafo, `changedBySuggestion` compara entradas que a IA não toca.
- Rever esta decisão (mapeamento próprio dos estilos de carácter) só quando a IA passar a sugerir estilos de carácter ou
  quando aparecerem livros reais que os usem: nenhum dos IDML de teste (HANDBOOK, Escritos políticos, Humano demasiado
  humano II, Novo-HAMLET) tem estilos de carácter aplicados.

# Glossário

**Estilo de parágrafo**: classe de um bloco de texto que lhe dá aspeto. Dois tipos: **Base** (fixos, `BLOCK_CLASS_STYLES`) e **do livro** (criados pelo utilizador no CSS do livro, `paragraphStyles`). Quem precisa de saber se uma classe é estilo de parágrafo, ou o nome dela, pergunta a `paragraphStyleVocabulary(css)` (`src/pages/work/editor/blockStyles.ts`). _Evitar_: "managed", "known".

**Sessão de sugestão**: o mapeamento de estilos de uma importação IDML enquanto o utilizador o revê com a IA ("Sugerir com IA"): sugestão completa ou de uma linha, edições à mão, "Repor", e o que a janela mostra (o que mudou, dúvidas, motivos, erros, estilos novos propostos). Dono: `sessionReducer` (`src/services/import/idml/suggestion-session.ts`); a janela só despacha e desenha. _Evitar_: "estado ai".

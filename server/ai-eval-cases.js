// Pedidos típicos ao assistente do editor e a PRIMEIRA ferramenta que o modelo deve pedir (scripts/ai-eval.js corre-os contra o modelo
// a sério). `tools: []` = responde em texto, sem ferramentas. Serve para apanhar regressões quando se mexe no prompt ou nas descrições.
export const CASES = [
  { ask: 'O livro está pronto para exportar?', tools: ['check_publication'] },
  { ask: 'Valida tudo.', tools: ['run_validation'] },
  { ask: 'Há erros de acessibilidade?', tools: ['run_validation'] },
  { ask: 'Falta indentação nalgum parágrafo? Compara com o PDF.', tools: ['check_styles'] },
  { ask: 'Falta texto no livro em relação ao PDF?', tools: ['check_text'] },
  { ask: 'As figuras estão no sítio certo?', tools: ['check_figures'] },
  { ask: 'O que falta na lista de páginas?', tools: ['check_page_list'] },
  { ask: 'Onde aparece "Senhora Luísa" no livro?', tools: ['find_text'] },
  { ask: 'Como crio um estilo?', tools: ['search_docs'] },
  { ask: 'Prepara um relatório com todas as falhas.', tools: ['build_report'] },
  { ask: 'Comprime as imagens.', tools: ['compress_images'] },
  { ask: 'Põe sem avanço os parágrafos que vêm logo a seguir a um título.', tools: ['preview_rules'] },
  { ask: 'Reverte a última alteração.', tools: ['revert_change'] },
  { ask: 'O ebook está muito pesado.', tools: ['compress_images'] }, // vago: a ferramenta só mostra o botão Confirmar
  { ask: 'O que está inconsistente na formatação?', tools: [] }, // explica primeiro: com uma proposta, a interface não mostra o texto
  { ask: 'Olá, o que consegues fazer?', tools: [] },
];

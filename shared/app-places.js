// Os SÍTIOS da app que o assistente indica ("resolve em Galeria → separador Texto alternativo") e que viram botões nas respostas.
// Único dono dos caminhos de menu: leem daqui o prompt (server/routes/ai.js), o reconhecimento no chat (ai/aiLinks.ts), a lista de
// verificação, o aviso do ACE, os rótulos dos menus e o que o modo leitura deixa abrir. Sem imports (o Dockerfile copia a pasta).

/** @param {string[]} path @param {{ bare?: boolean, inReadOnly?: boolean }} [flags] `bare`: nome inconfundível, reconhece-se sem o caminho. */
const place = (path, { bare = false, inReadOnly = false } = {}) => ({ path, bare, inReadOnly });

export const APP_PLACES = {
  alt: place(['Galeria', 'separador Texto alternativo']),
  metadata: place(['Home', 'Edição da Informação'], { inReadOnly: true }),
  notes: place(['Validações', 'Validação de Notas']),
  links: place(['Validações', 'Validação de Links']),
  epub: place(['Validações', 'Validação Ebook']),
  ace: place(['Validações', 'Validação Ace']),
  grammar: place(['Validações', 'Revisão Gramatical']),
  indice: place(['Ferramentas', 'Livro e índice', 'Ligações do Índice']),
  pagelist: place(['Ferramentas', 'Livro e índice', 'Numeração de Páginas']),
  compress: place(['Ferramentas', 'Livro e índice', 'Compressão de Imagens']),
  conversions: place(['Ferramentas', 'Livro e índice', 'Conversões']),
  stats: place(['Ferramentas', 'Livro e índice', 'Estatísticas']),
  toc: place(['Ferramentas', 'Editor do Índice'], { bare: true }),
  css: place(['Ferramentas', 'Estilos', 'Editor CSS'], { bare: true }),
  fonts: place(['Ferramentas', 'Estilos', 'Fontes']),
  comments: place(['barra lateral', 'Comentários']),
  compare: place(['Ferramentas', 'Comparação']),
  history: place(['Ferramentas', 'Histórico']),
  shortcuts: place(['Ferramentas', 'Atalhos de Teclado']),
  preview: place(['barra lateral', 'Pré-visualizar'], { inReadOnly: true }),
  export: place(['barra lateral', 'Descarregar EPUB'], { inReadOnly: true }),
  pdfPanel: place(['painel do PDF'], { inReadOnly: true }),
};

/** @typedef {keyof typeof APP_PLACES} AppPlace */

/** O caminho como se escreve. @param {AppPlace} id */
export const placePath = (id) => APP_PLACES[id].path.join(' → ');

/** O nome do último passo: o rótulo do menu. @param {AppPlace} id */
export const placeLabel = (id) => APP_PLACES[id].path[APP_PLACES[id].path.length - 1];

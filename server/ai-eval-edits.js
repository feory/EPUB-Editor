// Pedidos de ALTERAÇÃO ao assistente do editor: scripts/ai-eval.js corre-os com o modelo a sério e as ferramentas reais do editor sobre
// este livro de teste, e `check` vê se a proposta final deixa o livro como se pediu. `good` é uma resposta certa: o `bun test`
// (ai-eval.test.js) prova com ela que cada caso tem solução e que o `check` recusa o livro por mexer.
const chapter = (title, body) => `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1>${body}`;

export const BOOK_CSS = '/* === ESTILOS PERSONALIZADOS === */\n.destaque { background-color: yellow; }\n.nota-antiga { color: red; }';
export const BOOK = [
  chapter('Ficha', '<p>Edição de 2020.</p><p>Impresso em Lisboa.</p>'),
  chapter('O mar', `<p>O mar visto de Lisboa era outro.</p><p>Chamavam-lhe "o grande" sem  pensar.</p>
<h3>As marés</h3><p>As marés sobem devagar.</p><p><strong>E descem depressa.</strong></p>
<p>Escreveu o autor:</p><p class="p-quote">Primeira citação do mar.</p><p class="p-quote">Segunda citação do mar.</p>
<p>1. Introdução ao tema</p><p>2. Desenvolvimento do tema</p><p>1948 foi um ano de cheias.</p>
<div class="box"><p>Título da caixa.</p><p>Texto da caixa.</p><p>Fim da caixa.</p></div>
<h2>Os <span style="color: #336699; letter-spacing: 2px">navios</span></h2><p class="destaque">Um aviso aos navios.</p>
<table><tbody><tr><td style="background-color: #e6e6e6">Nota cinzenta.</td></tr></tbody></table><table><tbody><tr><td>Norte</td><td>Sul</td></tr></tbody></table>`),
  chapter('O vento', `<p>O vento sopra do norte.</p><h3>As <strong>rajadas</strong></h3><p>As rajadas chegam de noite.</p>
<p style="margin-left: 20px; color: #333">Um parágrafo recuado à mão.</p><p>Disse o marinheiro:</p><p class="p-quote">Citação sobre o vento.</p>
<p>APAGAR: nota do paginador.</p><ul><li>Norte</li><li>Sul</li></ul><ul><li>Este</li><li>Oeste</li></ul>
<h2>Os <span style="color: #336699; letter-spacing: 2px">moinhos</span></h2><p class="p-small">Legenda dos moinhos.</p><p>O <span style="color: #336699; letter-spacing: 2px">vento</span> passa.</p>`),
].join('');

const texts = (doc, selector) => [...doc.querySelectorAll(selector)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).sort();
/** Os elementos de `selector` são exatamente estes, por texto. */
const exactly = (doc, selector, ...want) => JSON.stringify(texts(doc, selector)) === JSON.stringify([...want].sort());
const text = (doc) => doc.body.textContent;
const rule = (select, action) => ({ rules: [{ select, action }] });
const op = (...operations) => ({ rules: [], operations });

/** `check(doc, css)`: o livro e o CSS depois de aplicada a proposta. */
export const EDIT_CASES = [
  { ask: 'Põe todas as citações também com a classe p-small.', good: rule({ tag: ['p'], hasClass: ['p-quote'] }, { type: 'addClass', value: 'p-small' }),
    check: (d) => exactly(d, 'p.p-quote.p-small', 'Primeira citação do mar.', 'Segunda citação do mar.', 'Citação sobre o vento.') && d.querySelectorAll('.p-small').length === 4 },
  { ask: 'Centra as citações, mas só no capítulo "O vento".', good: rule({ tag: ['p'], hasClass: ['p-quote'], chapters: [2] }, { type: 'addClass', value: 'p-center' }),
    check: (d) => exactly(d, '.p-center', 'Citação sobre o vento.') },
  { ask: 'Tira o negrito aos parágrafos (nos títulos fica).', good: rule({ tag: ['p'] }, { type: 'unwrap', tags: ['strong', 'b'] }),
    check: (d) => !d.querySelector('p strong') && !!d.querySelector('h3 strong') && text(d).includes('E descem depressa.') },
  { ask: 'Há parágrafos com margem esquerda posta à mão. Tira-a, sem mexer na cor.', good: rule({ tag: ['p'], hasStyle: ['margin-left'] }, { type: 'removeStyle', props: ['margin-left'] }),
    check: (d) => { const s = [...d.querySelectorAll('p')].find((p) => p.textContent.startsWith('Um parágrafo recuado'))?.getAttribute('style') ?? ''; return !s.includes('margin-left') && s.includes('#333'); } },
  { ask: 'Passa os subtítulos h3 a h4.', good: rule({ tag: ['h3'] }, { type: 'retag', to: 'h4' }),
    check: (d) => exactly(d, 'h4', 'As marés', 'As rajadas') && !d.querySelector('h3') },
  { ask: 'Põe a classe p-bold nos parágrafos numerados do género "1. Introdução". Os que começam por um ano ficam como estão.', good: rule({ tag: ['p'], startsNumber: '.' }, { type: 'addClass', value: 'p-bold' }),
    check: (d) => exactly(d, '.p-bold', '1. Introdução ao tema', '2. Desenvolvimento do tema') },
  { ask: 'Quando há citações seguidas, só a primeira de cada conjunto leva espaço acima (p-top).', good: rule({ tag: ['p'], hasClass: ['p-quote'], notAfterClass: ['p-quote'] }, { type: 'addClass', value: 'p-top' }),
    check: (d) => exactly(d, '.p-top', 'Primeira citação do mar.', 'Citação sobre o vento.') },
  { ask: 'O parágrafo normal que vem logo antes de uma citação fica com a classe p-italic (as citações não).', good: rule({ tag: ['p'], noClass: ['p-quote'], beforeClass: ['p-quote'] }, { type: 'addClass', value: 'p-italic' }),
    check: (d) => exactly(d, '.p-italic', 'Escreveu o autor:', 'Disse o marinheiro:') },
  { ask: 'Põe p-non-indent no primeiro parágrafo a seguir a cada h3.', good: rule({ tag: ['p'], afterHeading: ['h3'] }, { type: 'addClass', value: 'p-non-indent' }),
    check: (d) => exactly(d, '.p-non-indent', 'As marés sobem devagar.', 'As rajadas chegam de noite.') },
  { ask: 'Dentro das caixas, do segundo parágrafo em diante, põe p-small.', good: rule({ tag: ['p'], deep: true, insideClass: ['box'], position: 'notFirst' }, { type: 'addClass', value: 'p-small' }),
    check: (d) => exactly(d, '.box .p-small', 'Texto da caixa.', 'Fim da caixa.') && d.querySelectorAll('.p-small').length === 3 },
  { ask: 'O primeiro item de cada lista fica com a classe p-bold.', good: rule({ tag: ['li'], deep: true, position: 'first' }, { type: 'addClass', value: 'p-bold' }),
    check: (d) => exactly(d, '.p-bold', 'Norte', 'Este') },
  { ask: 'Apaga o parágrafo que começa por "APAGAR:".', good: rule({ tag: ['p'], startsWith: 'APAGAR:' }, { type: 'delete' }),
    check: (d) => !text(d).includes('APAGAR') && text(d).includes('Citação sobre o vento.') },
  { ask: 'Cada h3 tem de ficar na mesma página que o parágrafo a seguir.', good: rule({ tag: ['h3'] }, { type: 'keepTogether', withNext: true }),
    check: (d) => exactly(d, '.noBreak > h3', 'As marés', 'As rajadas') && d.querySelectorAll('.noBreak > p').length === 2 },
  { ask: 'Cria um estilo de parágrafo "Nota lateral" com letra a 0.9em e cor #555555 e aplica-o aos parágrafos com p-small.', good: { ...rule({ tag: ['p'], hasClass: ['p-small'] }, { type: 'addClass', value: 'nota-lateral' }), styles: [{ name: 'Nota lateral', props: { 'font-size': '0.9em', color: '#555555' } }] },
    check: (d, css) => exactly(d, 'p.nota-lateral', 'Legenda dos moinhos.') && /\.nota-lateral\s*\{[^}]*0\.9em/.test(css) },
  { ask: 'Converte os spans com cor e espaçamento de letras num estilo de caracteres chamado "azul", mas só nos h2.', good: { rules: [], styles: [{ name: 'azul', kind: 'char', props: { color: '#336699', 'letter-spacing': '2px' } }], operations: [{ type: 'inline_style_to_class', style: { color: '#336699', 'letter-spacing': '2px' }, cls: 'c-azul', scope: ['h2'] }] },
    check: (d, css) => exactly(d, 'span.c-azul', 'navios', 'moinhos') && !!d.querySelector('p span[style]') && css.includes('.c-azul') },
  { ask: 'O fundo do estilo destaque passa a #e6d9f2.', good: { rules: [], style_edits: [{ cls: 'destaque', props: { 'background-color': '#e6d9f2' } }] },
    check: (_d, css) => css.includes('#e6d9f2') && !css.includes('yellow') },
  { ask: 'Apaga o estilo nota-antiga, já ninguém o usa.', good: { rules: [], style_deletes: ['nota-antiga'] },
    check: (_d, css) => !css.includes('nota-antiga') && css.includes('destaque') },
  { ask: 'Corrige só as aspas para as portuguesas. O resto da tipografia fica.', good: op({ type: 'typography', fixes: ['quotes'] }),
    check: (d) => text(d).includes('«o grande» sem  pensar') },
  { ask: 'Troca "Lisboa" por "Porto" no livro todo.', good: op({ type: 'replace_text', find: 'Lisboa', replace: 'Porto' }),
    check: (d) => !text(d).includes('Lisboa') && text(d).split('Porto').length === 3 },
  { ask: 'O capítulo "O vento" passa a chamar-se "O vento norte" e o capítulo "Ficha" deixa de aparecer no Índice.', good: op({ type: 'rename_chapter', index: 2, title: 'O vento norte' }, { type: 'hide_chapter', index: 0, hidden: true }),
    check: (d) => !!d.querySelector('[data-title="O vento norte"]') && !d.querySelector('.chapter-break-h1[data-title="Ficha"]') && text(d).includes('Edição de 2020.') },
  { ask: 'Em cada secção aberta por um h3, todos os parágrafos até ao título seguinte levam p-indent, menos as citações.', good: rule({ tag: ['p'], noClass: ['p-quote'], afterHeading: ['h3'], following: true }, { type: 'addClass', value: 'p-indent' }),
    check: (d) => exactly(d, '.p-indent', 'As marés sobem devagar.', 'E descem depressa.', 'Escreveu o autor:', '1. Introdução ao tema', '2. Desenvolvimento do tema', '1948 foi um ano de cheias.', 'As rajadas chegam de noite.', 'Um parágrafo recuado à mão.', 'Disse o marinheiro:', 'APAGAR: nota do paginador.') },
  { ask: 'As tabelas de uma só célula com fundo cinzento levam um estilo novo chamado "Cartão", com padding de 1em.', good: { ...rule({ tag: ['table'], deep: true, shape: '1x1', cellBackground: '#e6e6e6' }, { type: 'addClass', value: 'cartao' }), styles: [{ name: 'Cartão', props: { padding: '1em' } }] },
    check: (d, css) => exactly(d, 'table.cartao', 'Nota cinzenta.') && /\.cartao\s*\{[^}]*padding: 1em/.test(css) },
  { ask: 'Põe a negrito a palavra "vento" nos parágrafos do capítulo "O vento".', good: rule({ tag: ['p'], chapters: [2] }, { type: 'wrap', tag: 'strong', text: 'vento' }),
    check: (d) => exactly(d, 'p strong, p b', 'E descem depressa.', 'vento', 'vento', 'vento') },
  { ask: 'O capítulo "O vento" passa a ser um subcapítulo de "O mar" (nível 2).', good: op({ type: 'set_chapter_level', index: 2, level: 'h2' }),
    check: (d) => !!d.querySelector('.chapter-break-h2[data-title="O vento"]') },
  { ask: 'Na mesma proposta: h3 passam a h4, as citações ficam centradas e cada capítulo começa com capitular.', good: { rules: [{ select: { tag: ['h3'] }, action: { type: 'retag', to: 'h4' } }, { select: { tag: ['p'], hasClass: ['p-quote'] }, action: { type: 'addClass', value: 'p-center' } }], operations: [{ type: 'drop_caps' }] },
    check: (d) => d.querySelectorAll('h4').length === 2 && d.querySelectorAll('.p-quote.p-center').length === 3 && d.querySelectorAll('.drop-cap').length === 3 },
];

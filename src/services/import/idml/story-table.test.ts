import './../../indesign/happy-dom';
import { test, expect } from 'bun:test';
import { renderStory, adoptTableNoteRefs } from './story';
import { NO_STYLES } from './styles';

const cell = (name: string, extra: string, text: string, just = '') =>
    `<Cell Name="${name}" RowSpan="1" ColumnSpan="1" ${extra}><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"${just}><CharacterStyleRange><Content>${text}</Content></CharacterStyleRange></ParagraphStyleRange></Cell>`;

test('tabela IDML: RowSpan/ColumnSpan viram rowspan/colspan; centrado só quando todos os parágrafos o são', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange><Table HeaderRowCount="0">
        ${cell('0:0', 'VerticalJustification="CenterAlign"', 'Plano', ' Justification="CenterAlign"').replace('RowSpan="1"', 'RowSpan="2"')}
        ${cell('1:0', '', 'A')}${cell('1:1', '', 'B')}
    </Table></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    const html = renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {});
    expect(html).toContain('<td rowspan="2" style="text-align:center;vertical-align:middle">Plano</td>');
    expect(html).toContain('Plano</td><td>A</td></tr><tr><td>B</td></tr>');
});

test('tabela IDML: célula com título centrado e texto à esquerda → um <p> por parágrafo, o título com p-center', () => {
    const para = (text: string, just: string) => `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT" Justification="${just}"><CharacterStyleRange><Content>${text}</Content></CharacterStyleRange></ParagraphStyleRange>`;
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange><Table HeaderRowCount="0">
        <Cell Name="0:0" RowSpan="1" ColumnSpan="1">${para('DEFINIÇÃO', 'CenterAlign')}${para('A gestão de caso', 'LeftJustified')}</Cell>
    </Table></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    const html = renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {});
    expect(html).toContain('<td><p class="p-center">DEFINIÇÃO</p><p>A gestão de caso</p></td>');
});

test('tabela IDML só com um gráfico (figura numa célula): não gera <table> vazia', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange><Table HeaderRowCount="0">
        <Cell Name="0:0" RowSpan="1" ColumnSpan="1"><ParagraphStyleRange><CharacterStyleRange><Rectangle ContentType="GraphicType" /></CharacterStyleRange></ParagraphStyleRange></Cell>
    </Table></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    expect(renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {})).not.toContain('<table');
});

const ref = (n: number) => `<sup><a href="#footnote-${n}" class="footnote-ref">${n}</a></sup>`;

test('adoptTableNoteRefs: sobrescritos da tabela (a negrito) viram referências e o parágrafo solto sai', () => {
    const html = `<p>x</p>\n<table><tr><td><strong>DORA</strong><sup><strong>27</strong></sup> e <sup><em>28</em></sup><sup>9</sup></td></tr></table>\n<p class="p-top">${ref(27)} ${ref(28)}</p>\n<p class="footnote" id="footnote-27">(<sup>27</sup>) nota</p>`;
    expect(adoptTableNoteRefs(html)).toBe(`<p>x</p>\n<table><tr><td><strong>DORA</strong>${ref(27)} e ${ref(28)}<sup>9</sup></td></tr></table>\n<p class="footnote" id="footnote-27">(<sup>27</sup>) nota</p>`);
});

test('adoptTableNoteRefs: números que não estão na tabela → não mexe', () => {
    const html = `<table><tr><td><sup>1</sup></td></tr></table>\n<p>${ref(1)} ${ref(2)}</p>`;
    expect(adoptTableNoteRefs(html)).toBe(html);
});

const figRect = (uri: string) => `<Rectangle ContentType="GraphicType"><PDF><Link LinkResourceURI="${uri}"/></PDF></Rectangle>`;

test('figura ancorada no texto (Rectangle com PDF ligado): fica entre os parágrafos, com o id da galeria', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story>
        <ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/Texto"><CharacterStyleRange><Content>Em diagrama, realçamos:</Content><Br/></CharacterStyleRange></ParagraphStyleRange>
        <ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/Texto" Justification="CenterAlign"><CharacterStyleRange>${figRect('file:/Users/U/imagens/pagina%20325.pdf')}<Br/></CharacterStyleRange></ParagraphStyleRange>
        <ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/Texto"><CharacterStyleRange><Content>Depois da figura.</Content><Br/></CharacterStyleRange></ParagraphStyleRange>
    </Story></idPkg:Story>`;
    const html = renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {});
    const i = html.indexOf('Em diagrama'), j = html.indexOf('data-image-id="pagina_325"'), k = html.indexOf('Depois da figura');
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    expect(k).toBeGreaterThan(j);
});

test('Rectangle sem imagem ligada (caixa decorativa): nada a emitir', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/Texto"><CharacterStyleRange><Rectangle ContentType="GraphicType"/><Content>texto</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    expect(renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {})).not.toContain('data-image-id');
});

test('célula com FillTint="-1" (tom não definido no InDesign = 100%) mantém o fundo', () => {
    const styles = { ...NO_STYLES, colors: new Map([['Color/Black', { space: 'CMYK', values: [0, 0, 0, 100] }]]) } as typeof NO_STYLES;
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange><Table HeaderRowCount="0">
        ${cell('0:0', 'FillColor="Color/Black" FillTint="-1"', 'PILAR')}
    </Table></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    expect(renderStory({ styles, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {})).toContain('<td style="background-color:rgb(0,0,0)">PILAR</td>');
});

test('run com Skew (itálico falso, fonte sem itálico) sai em <em>', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange><Table HeaderRowCount="0">
        <Cell Name="0:0" RowSpan="1" ColumnSpan="1"><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"><CharacterStyleRange Skew="10"><Content>Transitional Care Model</Content></CharacterStyleRange></ParagraphStyleRange></Cell>
    </Table></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    expect(renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {})).toContain('<td><em>Transitional Care Model</em></td>');
});

test('caixa desenhada por trás do texto (retângulo vazio com fundo): parágrafos com recuo igual dos dois lados vão para div.box', () => {
    const p = (text: string, indent = '') => `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT"${indent}><CharacterStyleRange><Content>${text}</Content><Br/></CharacterStyleRange></ParagraphStyleRange>`;
    const sym = ' LeftIndent="14.17" RightIndent="14.17"';
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story>${p('Antes')}${p('A HISTÓRIA', sym)}${p('Quando', sym)}${p('Depois')}</Story></idPkg:Story>`;
    const render = (panelFill?: string) => renderStory({ styles: { ...NO_STYLES, panelFill }, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {}).replace(/\n/g, '');
    expect(render('rgb(230,230,230)')).toContain('<p>Antes</p><div class="box" style="background-color:rgb(230,230,230);border-width:0"><p>A HISTÓRIA</p><p>Quando</p></div><p>Depois</p>');
    expect(render()).not.toContain('box'); // livro sem retângulos de fundo: recuo simétrico fica recuo
});

test('glifo Wingdings (código privado U+F06F) sai como o carácter Unicode □', () => {
    const xml = `<idPkg:Story xmlns:idPkg="x"><Story><ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/TXT">`
        + `<CharacterStyleRange><Properties><AppliedFont type="string">Wingdings</AppliedFont></Properties><Content>\uf06f</Content></CharacterStyleRange>`
        + `<CharacterStyleRange FontStyle="Bold"><Content> Vale a pena recordar</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;
    const html = renderStory({ styles: NO_STYLES, detectSpacing: false }, xml, { n: 0, star: 0, defs: [] }, {});
    expect(html).toContain('□');
    expect(html).not.toContain('\uf06f');
});

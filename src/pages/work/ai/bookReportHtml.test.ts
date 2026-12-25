import { describe, expect, test } from 'bun:test';
import { reportToHtml } from './bookReportHtml';

const TEXT = ['RELATÓRIO DE FALHAS — Livro <A>', 'Total: 2 falhas (estilos 2)', '', 'ESTILOS (comparados com o PDF)', '=======', 'Falhas: 2', 'Indentação (1)', '- [Cap 1 · PDF p. 3] "olá"', '    acrescentar .p-indent (porque)', '',
    'Negrito dentro do texto (1; corrige-se à mão)', '- [PDF p. 8] "stock": falta itálico', '', 'LINKS', '=====', 'Falhas: 0', 'Sem falhas.', '', 'PUBLICAÇÃO', '=====', '- [falta] Capa', '- [aviso] Autor'].join('\n');

describe('reportToHtml', () => {
    const html = reportToHtml(TEXT);
    test('estrutura', () => {
        expect(html).toContain('<p class="eyebrow">Relatório de falhas</p><h1>Livro &lt;A&gt;</h1>');
        expect(html).toContain('<p class="meta total">2 falhas</p>');
        expect(html).toContain('<h2>Estilos (comparados com o PDF)</h2>');
        expect(html).toContain('<h3>Indentação (1)</h3>');
        expect(html).toContain('<h3>Negrito dentro do texto (1; corrige-se à mão)</h3>');
        expect(html).toContain('<li class="at"><span class="tag">Cap 1 · PDF p. 3</span><div><strong>"olá"</strong></div>');
        expect(html).toContain('<div><strong>"stock"</strong>: falta itálico</div>');
        expect(html).toContain('<span class="sub">acrescentar .p-indent (porque)</span>');
        expect(html).toContain('<p class="ok">Sem falhas.</p>');
    });
    test('um separador por secção com o número de falhas, o primeiro aberto', () => {
        expect(html).toContain('<input type="radio" name="tab" id="tab0" checked><label for="tab0">Estilos<span class="n">2</span></label><section>');
        expect(html).toContain('</section>\n<input type="radio" name="tab" id="tab1"><label for="tab1">Links<span class="n zero">0</span></label><section>');
        expect(html).toContain('Publicação<span class="n none" title="Não foi feito">–</span>');
        expect(html).not.toContain('Falhas: ');
        expect(html).toContain('</section></div></main></body>');
    });
    test('a gravidade tem cor; a localização não', () => {
        expect(html).toContain('<b class="bad">falta</b>');
        expect(html).toContain('<b>aviso</b>');
    });
    test('escapa HTML', () => expect(html).not.toContain('<A>'));
});

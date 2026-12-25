import { test, expect } from 'bun:test';
import { validateLinks } from './link-validator';

test('validateLinks: URL a terminar em "/" antes de quebra de parágrafo não é falso positivo', () => {
    // Nota de rodapé cujo URL acaba em "/" mesmo antes do </p><p> seguinte — achatar a
    // fronteira de bloco para 1 espaço só fazia o URL "engolir" a 1ª palavra do parágrafo a
    // seguir (scanUrl trata "/" como estrutural, logo espaço-a-seguir = quebra interna).
    const html = '<p class="footnote">Disponível em: https://exemplo.com/artigo/</p><p>Não deveria entrar aqui.</p>';
    const report = validateLinks(html);
    expect(report.issues).toEqual([]);
});

test('validateLinks: URL genuinamente partido por espaço (extração de PDF) continua detetado', () => {
    const html = '<p>Ver https://www.exemplo .com/pagina para mais.</p>';
    const report = validateLinks(html);
    expect(report.issues.length).toBe(1);
    expect(report.issues[0].type).toBe('broken-url');
});

test('validateLinks: href com espaços continua detetado', () => {
    const html = '<p><a href="https://exemplo.com/ pagina">link</a></p>';
    const report = validateLinks(html);
    expect(report.issues.some(i => i.type === 'spaced-href')).toBe(true);
});

const issuesIn = (text: string) => validateLinks(`<p>${text}</p>`).issues.map(i => i.url);

test('validateLinks: palavra normal, data ou outro endereço a seguir a um URL não são parte dele', () => {
    for (const text of [
        'http://a.pt/pokemon/ e http://b.pt/x', 'https://a.pt/goliath/ [ligação consultada a 2 de maio]', 'http://a.pt/cifras/ (consultado em 2019)',
        'http://a.pt/x/ consultado em maio', 'http://a.pt/x/ 12-03-2015', 'http://a.pt/x/ refere-se a isto', 'http://a.pt/x? Acesso em maio',
        'www.dgsi.pt: de 3 de maio', 'www.dgsi.pt: “Para efeitos”', 'http://a.pt/x.pdf. consultado em maio', 'http://a.pt/x - consultado', 'http://a.pt/ www.b.pt',
    ]) expect([text, issuesIn(text)]).toEqual([text, []]);
});

test('validateLinks: URL partido em qualquer ponto continua detetado, e só até ao fim dele', () => {
    const cases: [string, string][] = [
        ['http:// www.a.pt/x', 'http:// www.a.pt/x'], ['https: //www.a.pt', 'https: //www.a.pt'], ['https://www. a.com.br/noticias', 'https://www. a.com.br/noticias'],
        ['http://a. com/x', 'http://a. com/x'], ['http://a.pt/docs/ wpdocs/2005/wp112.pdf', 'http://a.pt/docs/ wpdocs/2005/wp112.pdf'], ['http://a.pt/x.pdf ?path=61', 'http://a.pt/x.pdf ?path=61'],
        ['http://a.pt/?id= 2627717', 'http://a.pt/?id= 2627717'], ['http://a.pt/de-entidade- familiar', 'http://a.pt/de-entidade- familiar'], ['http://a.pt/?uri=COM: 2007:0780:FIN', 'http://a.pt/?uri=COM: 2007:0780:FIN'],
        ['http:// www. a.com.br/x', 'http:// www. a.com.br/x'], ['http://ec. europa. eu/x', 'http://ec. europa. eu/x'],
        ['http://a.pt/doc_ final.pdf e mais', 'http://a.pt/doc_ final.pdf'],
    ];
    for (const [text, url] of cases) expect(issuesIn(text)).toEqual([url]);
});

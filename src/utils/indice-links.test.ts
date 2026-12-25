import { test, expect } from 'bun:test';
import '../services/indesign/happy-dom'; // DOMParser no bun
import { linkIndiceEntries, linkOneIndiceEntry, listParagraphStyles, listSubtitles, unlinkOneIndiceEntry, entryIndexOf } from './indice-links';
import { chapterOfTarget, chapterTargetId, subTargetId, pickedSubTargetId, newManualAnchorId, manualAnchorHtml, unwrapTrailingIdxLink, idxLinkHtml } from './indice-marker';

const toc = (body: string) => `<p class="chapter-break-h1" data-title="Índice"></p><h1>Índice</h1>${body}`;
const chapter = (_n: string, title: string, body = '<p>corpo</p>') =>
    `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1>${body}`;

test('linkIndiceEntries: match direto liga entrada ao capítulo', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . . . 358</p>'),
        chapter('1', 'Um fantasma assombra o mundo'),
    ];
    const { parts: out, linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(1);
    expect(anchored).toBe(1);
    expect(out[0]).toContain('<span class="idx-link" data-target="idx-anchor-1">');
    expect(out[1]).toContain('<p class="chapter-anchor" id="idx-anchor-1"></p>');
});

test('linkIndiceEntries: containment ignora prefixo "Capítulo N." e sufixo de pontos+página', () => {
    const parts = [
        toc('<p>Capítulo 9. Um fantasma assombra o mundo . . . . . 358</p>'),
        chapter('1', 'Um fantasma assombra o mundo'),
    ];
    const { linked } = linkIndiceEntries(parts);
    expect(linked).toBe(1);
});

test('linkIndiceEntries: título com menos de 3 chars nunca casa', () => {
    const parts = [
        toc('<p>Um capítulo qualquer com a letra A no meio . . . 5</p>'),
        chapter('1', 'A'),
    ];
    const { linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(0);
    expect(anchored).toBe(0);
});

test('linkIndiceEntries: sem capítulo Índice devolve tudo inalterado', () => {
    const parts = [chapter('1', 'Prefácio'), chapter('2', 'Um fantasma assombra o mundo')];
    const result = linkIndiceEntries(parts);
    expect(result.parts).toEqual(parts);
    expect(result.linked).toBe(0);
});

test('linkIndiceEntries: reexecução é idempotente (output byte-a-byte igual)', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . . . 358</p><p>Prefácio . . . 5</p>'),
        chapter('1', 'Um fantasma assombra o mundo'),
        chapter('2', 'Prefácio'),
    ];
    const first = linkIndiceEntries(parts);
    const second = linkIndiceEntries(first.parts);
    expect(second.parts).toEqual(first.parts);
    expect(second.linked).toBe(first.linked);
});

test('linkIndiceEntries: reordenar capítulos entre execuções continua a resolver por título', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . . . 358</p>'),
        chapter('1', 'Prefácio'),
        chapter('2', 'Um fantasma assombra o mundo'),
    ];
    const first = linkIndiceEntries(parts);
    expect(first.linked).toBe(1);

    // reordena: capítulo-alvo passa a vir antes do Prefácio, entre execuções
    const reordered = [first.parts[0], first.parts[2], first.parts[1]];
    const second = linkIndiceEntries(reordered);
    expect(second.linked).toBe(1);
    // a âncora deve estar agora na part que contém o título certo (índice 1 do array reordenado)
    expect(second.parts[1]).toContain('data-title="Um fantasma assombra o mundo"');
    expect(second.parts[1]).toMatch(/<p class="chapter-anchor" id="idx-anchor-1">/);
});

test('linkIndiceEntries: duas entradas para o mesmo capítulo só inserem uma âncora', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . . . 358</p><p>ver também Um fantasma assombra o mundo . . . 12</p>'),
        chapter('1', 'Um fantasma assombra o mundo'),
    ];
    const { parts: out, anchored } = linkIndiceEntries(parts);
    expect(anchored).toBe(1);
    const matches = out[1].match(/id="idx-anchor-1"/g) || [];
    expect(matches.length).toBe(1);
});

test('linkIndiceEntries: parts nível break nunca são alvo', () => {
    const parts = [
        toc('<p>Ficha Técnica . . . 2</p>'),
        '<p class="chapter-break" data-title="Ficha Técnica"></p><p>copyright</p>',
    ];
    const { linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(0);
    expect(anchored).toBe(0);
});

test('linkIndiceEntries: sub-entrada liga ao parágrafo p-bold dentro do capítulo corrente', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . 358</p><p>Introdução . . . 359</p><p>Conclusão . . . 365</p>'),
        chapter('1', 'Um fantasma assombra o mundo',
            '<p class="p-bold">Introdução</p><p>texto</p><p class="p-bold">Conclusão</p>'),
    ];
    const { parts: out, linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(3); // capítulo + 2 sub-entradas
    expect(anchored).toBe(1); // só 1 capítulo recebeu marcador de nível
    expect(out[1]).toMatch(/<p class="p-bold">Introdução<\/p><p class="chapter-anchor" id="idx-anchor-1-1">/);
    expect(out[1]).toMatch(/<p class="p-bold">Conclusão<\/p><p class="chapter-anchor" id="idx-anchor-1-2">/);
});

test('linkIndiceEntries: sub-entrada liga ao parágrafo p-uppercase dentro do capítulo corrente', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . 358</p><p>INTRODUÇÃO . . . 359</p>'),
        chapter('1', 'Um fantasma assombra o mundo',
            '<p class="p-uppercase">INTRODUÇÃO</p><p>texto</p>'),
    ];
    const { parts: out, linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(2); // capítulo + sub-entrada
    expect(anchored).toBe(1);
    expect(out[1]).toMatch(/<p class="p-uppercase">INTRODUÇÃO<\/p><p class="chapter-anchor" id="idx-anchor-1-1">/);
});

test('linkIndiceEntries: mesmo texto de sub-entrada ("Introdução") não cruza capítulos', () => {
    const parts = [
        toc('<p>Capítulo Um . . . 1</p><p>Introdução . . . 2</p><p>Capítulo Dois . . . 10</p><p>Introdução . . . 11</p>'),
        chapter('1', 'Capítulo Um', '<p class="p-bold">Introdução</p>'),
        chapter('2', 'Capítulo Dois', '<p class="p-bold">Introdução</p>'),
    ];
    const { parts: out, linked } = linkIndiceEntries(parts);
    expect(linked).toBe(4);
    // cada "Introdução" liga ao p-bold do SEU PRÓPRIO capítulo — âncoras com ids distintos,
    // cada uma dentro do capítulo certo (nunca cruza para o outro)
    const anchor1 = out[1].match(/idx-anchor-1-\d+/)?.[0];
    const anchor2 = out[2].match(/idx-anchor-2-\d+/)?.[0];
    expect(anchor1).toBeTruthy();
    expect(anchor2).toBeTruthy();
    expect(anchor1).not.toBe(anchor2);
    expect(out[0]).toContain(`data-target="${anchor1}"`);
    expect(out[0]).toContain(`data-target="${anchor2}"`);
});

test('linkIndiceEntries: título dividido em duas linhas do Índice ("PARTE III" + resto) casa por conteúdo', () => {
    const parts = [
        toc('<p>PARTE III</p><p>ECOLOGIAS DE SABERES JURÍDICOS</p>'),
        chapter('1', 'PARTE III  ECOLOGIAS DE SABERES JURÍDICOS'),
    ];
    const { linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(2);
    expect(anchored).toBe(1); // as duas linhas apontam ao mesmo capítulo, só 1 âncora de nível
});

test('linkIndiceEntries: reexecução não come o nº que faz parte do título ("Cena 1")', () => {
    const parts = [
        toc('<p>Cena 1 23</p><p>Cena 2 45</p>'),
        chapter('1', 'Cena 1'),
        chapter('2', 'Cena 2'),
    ];
    const first = linkIndiceEntries(parts);
    expect(first.linked).toBe(2);
    expect(first.parts[0]).toContain('>Cena 1</span>'); // nº de página (23) saiu, "1" do título ficou
    expect(first.parts[0]).toContain('>Cena 2</span>');

    const second = linkIndiceEntries(first.parts);
    expect(second.parts).toEqual(first.parts); // reexecução: byte-a-byte igual, "1"/"2" sobrevivem
    expect(second.linked).toBe(first.linked);
});

test('linkIndiceEntries: reexecução não corrompe entrada com <span> aninhado (pagebreak antes do título)', () => {
    const parts = [
        toc('<p><span class="pagebreak" data-page="7"></span>Dramatis Personae 19</p>'),
        chapter('1', 'Dramatis Personae'),
    ];
    const first = linkIndiceEntries(parts);
    expect(first.linked).toBe(1);
    expect(first.parts[0]).toContain('<span class="pagebreak" data-page="7"></span>Dramatis Personae</span>');

    const second = linkIndiceEntries(first.parts);
    expect(second.parts).toEqual(first.parts); // reexecução não parte a marcação nem duplica texto
    expect(second.linked).toBe(1);
});

test('linkIndiceEntries: reexecução com sub-entradas continua idempotente', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . 358</p><p>Introdução . . . 359</p>'),
        chapter('1', 'Um fantasma assombra o mundo', '<p class="p-bold">Introdução</p>'),
    ];
    const first = linkIndiceEntries(parts);
    const second = linkIndiceEntries(first.parts);
    expect(second.parts).toEqual(first.parts);
    expect(second.linked).toBe(first.linked);
});

test('linkIndiceEntries: variantes de título do Índice são detetadas, "Índice Remissivo" não', () => {
    for (const title of ['Índice', 'Sumário', 'Conteúdo', 'índice']) {
        const parts = [toc('')];
        parts[0] = `<p class="chapter-break-h1" data-title="${title}"></p><h1>${title}</h1><p>Prefácio . . . 5</p>`;
        parts.push(chapter('1', 'Prefácio'));
        const { linked } = linkIndiceEntries(parts);
        expect(linked).toBe(1);
    }

    const partsRemissivo = [
        chapter('1', 'Índice Remissivo', '<p>Democracia, 34, 56-58</p>'),
        chapter('2', 'Prefácio'),
    ];
    const result = linkIndiceEntries(partsRemissivo);
    expect(result.linked).toBe(0); // "Índice Remissivo" não é detetado como capítulo de TOC
});

test('linkIndiceEntries: título repetido em atos diferentes liga cada entrada ao capítulo certo (não sempre ao 1º)', () => {
    const parts = [
        toc('<p>Ato I</p><p>Cena 1 . . . 5</p><p>Ato II</p><p>Cena 1 . . . 40</p>'),
        chapter('1', 'Ato I'),
        chapter('2', 'Cena 1'),
        chapter('3', 'Ato II'),
        chapter('4', 'Cena 1'),
    ];
    const { parts: out, linked, anchored } = linkIndiceEntries(parts);
    expect(linked).toBe(4);
    expect(anchored).toBe(4);
    expect(out[0]).toContain('data-target="idx-anchor-2"'); // 1ª "Cena 1" → capítulo do Ato I
    expect(out[0]).toContain('data-target="idx-anchor-4"'); // 2ª "Cena 1" → capítulo do Ato II, não repete idx-anchor-2
});

test('linkOneIndiceEntry: liga o p-ésimo parágrafo do Índice ao capítulo escolhido', () => {
    const parts = [
        toc('<p>Introdução Qualquer Coisa</p><p>Um Capítulo Sem Nada A Ver</p>'),
        chapter('1', 'Prefácio'),
        chapter('2', 'Desenvolvimento'),
    ];
    // pIndex conta TODOS os <p>, incluindo o marcador chapter-break-h1 (pIndex 0) — mesma
    // contagem que o mini-menu faz sobre editor.getBody() (ver idxlinktarget em setup.ts).
    const { parts: out, ok } = linkOneIndiceEntry(parts, 0, 2, 2); // pIndex 2 = "Um Capítulo..." → capítulo 2
    expect(ok).toBe(true);
    expect(out[0]).toContain('<p><span class="idx-link" data-target="idx-anchor-2">Um Capítulo Sem Nada A Ver</span></p>');
    expect(out[0]).not.toContain('idx-anchor-1'); // 1ª entrada não tocada
    expect(out[2]).toContain('<p class="chapter-anchor" id="idx-anchor-2"></p>');
});

test('linkOneIndiceEntry: religar troca o alvo sem duplicar a âncora antiga', () => {
    const parts = [
        toc('<p>Entrada</p>'),
        chapter('1', 'Capítulo A'),
        chapter('2', 'Capítulo B'),
    ];
    const first = linkOneIndiceEntry(parts, 0, 1, 1); // pIndex 1 = "Entrada" (0 é o marcador chapter-break-h1)
    expect(first.ok).toBe(true);
    const second = linkOneIndiceEntry(first.parts, 0, 1, 2);
    expect(second.ok).toBe(true);
    expect(second.parts[0]).toContain('data-target="idx-anchor-2"');
    expect(second.parts[0]).not.toContain('idx-anchor-1');
});

test('linkOneIndiceEntry: liga a um capítulo cujo heading não vem logo a seguir ao marcador (ex. imagem antes do título)', () => {
    const parts = [
        toc('<p>Introdução</p>'),
        `<p class="chapter-break-h1" data-title="Introdução"></p><p><img src="capa.jpg"></p><h1>Introdução</h1><p>corpo</p>`,
    ];
    const { parts: out, ok } = linkOneIndiceEntry(parts, 0, 1, 1); // pIndex 1 = "Introdução" (0 é o marcador)
    expect(ok).toBe(true);
    expect(out[0]).toContain('data-target="idx-anchor-1"');
    expect(out[1]).toStartWith('<p class="chapter-break-h1" data-title="Introdução"></p><p class="chapter-anchor" id="idx-anchor-1"></p>');
});

test('linkOneIndiceEntry: pIndex ou capítulos fora de alcance devolve ok:false sem mexer nas parts', () => {
    const parts = [toc('<p>Entrada</p>'), chapter('1', 'Capítulo A')];
    const r1 = linkOneIndiceEntry(parts, 0, 5, 1); // pIndex inexistente
    expect(r1.ok).toBe(false);
    expect(r1.parts).toBe(parts);
    const r2 = linkOneIndiceEntry(parts, 0, 0, 9); // capítulo alvo inexistente
    expect(r2.ok).toBe(false);
});

test('linkIndiceEntries: sub-secção com o mesmo título de um capítulo posterior não salta o ponteiro', () => {
    const parts = [
        toc('<p>Capítulo Um</p><p>Conclusão 20</p><p>Capítulo Dois</p><p>Conclusão 90</p>'),
        chapter('1', 'Capítulo Um', '<p class="p-bold">Conclusão</p>'),
        chapter('2', 'Capítulo Dois'),
        chapter('3', 'Conclusão'),
    ];
    const { parts: out, linked } = linkIndiceEntries(parts);
    expect(linked).toBe(4);
    expect(out[0]).toContain('data-target="idx-anchor-2"'); // Capítulo Dois ainda ligado
    expect(out[0]).toContain('data-target="idx-anchor-3"'); // Conclusão final → capítulo
});

test('linkIndiceEntries: título partido em 2 linhas não rouba o pseudo-heading da sub-secção homónima', () => {
    const parts = [
        toc('<p>Capítulo 2</p><p>O fim do reformismo 51</p><p>O fim do reformismo 69</p>'),
        chapter('2', 'Capítulo 2 O fim do reformismo', '<p class="p-bold">O fim do reformismo</p>'),
    ];
    const { parts: out, linked } = linkIndiceEntries(parts);
    expect(linked).toBe(3);
    expect(out[0]).toContain('data-target="idx-anchor-1-1"');
});

test('linkIndiceEntries: nº de página separado por &nbsp; também sai do texto', () => {
    const parts = [
        toc('<p>Capítulo Um</p><p class="x">Direitos da natureza 544&nbsp;</p>'),
        chapter('1', 'Capítulo Um', '<p class="p-bold-italic">Direitos da natureza</p>'),
    ];
    const { parts: out } = linkIndiceEntries(parts);
    expect(out[0]).toContain('>Direitos da natureza</span>');
});

test('linkIndiceEntries: nº de página depois de uma tag que fecha ("</strong>317") sai e a tag fica', () => {
    const parts = [
        toc('<p>Capítulo Um</p><p><strong>Direitos da natureza </strong>317</p>'),
        chapter('1', 'Capítulo Um', '<p class="p-bold-italic">Direitos da natureza</p>'),
    ];
    const { parts: out } = linkIndiceEntries(parts);
    expect(out[0]).toContain('<strong>Direitos da natureza</strong></span>');
});

test('linkOneIndiceEntry: liga a um subtítulo (h2) e reaproveita a âncora ao religar', () => {
    const parts = [
        toc('<p>Entrada</p>'),
        chapter('1', 'Capítulo A') + '<h2>Subtítulo Um</h2><p>texto</p><h2>Subtítulo Dois</h2><p>fim</p>',
    ];
    expect(listSubtitles(parts).map(s => s.text)).toEqual(['Subtítulo Um', 'Subtítulo Dois']); // sem o heading do capítulo
    const first = linkOneIndiceEntry(parts, 0, 1, 1, 1);
    expect(first.ok).toBe(true);
    expect(first.parts[0]).toContain('data-target="idx-anchor-1-m1"');
    expect(first.parts[1]).toContain('<h2>Subtítulo Dois</h2><p class="chapter-anchor" id="idx-anchor-1-m1"></p>');
    const again = linkOneIndiceEntry(first.parts, 0, 1, 1, 1);
    expect(again.parts[1].match(/chapter-anchor/g)).toHaveLength(1); // sem duplicar
    expect(linkOneIndiceEntry(parts, 0, 1, 1, 9).reason).toBe('target-subtitle-missing');
});

test('âncora manual: aparece em listSubtitles e é o destino (mesmo dentro de um h2)', () => {
    const manual = '<span class="manual-anchor" id="idx-anchor-mabc" data-label="Tabela 3"></span>';
    const parts = [
        toc('<p>Prefácio</p><p>Ver Tabela</p>'),
        chapter('1', 'Prefácio') + '<p>texto ' + manual + ' mais</p>',
    ];
    const subs = listSubtitles(parts);
    expect(subs).toEqual([{ chapterIndex: 1, index: 0, text: 'Tabela 3', anchor: true, id: 'idx-anchor-mabc' }]);
    const one = linkOneIndiceEntry(parts, 0, 2, 1, 0);
    expect(one.ok).toBe(true);
    expect(one.parts[0]).toContain('data-target="idx-anchor-mabc"');
    expect(one.parts[1]).not.toContain('chapter-anchor'); // o span já é o destino, não cria outra
    const inH2 = [parts[0], chapter('1', 'Prefácio') + '<h2>Subtítulo ' + manual + 'Um</h2>'];
    expect(listSubtitles(inH2).map(s => s.text)).toEqual(['Subtítulo Um', 'Tabela 3']); // ambos, o span não é engolido pelo h2
});

test('listSubtitles: devolve texto decodificado (ç, ã), não entidades HTML', () => {
    const parts = [toc('<p>Entrada</p>'), chapter('1', 'Capítulo A') + '<h2>Introdu&ccedil;&atilde;o &amp; Conclus&atilde;o</h2>'];
    expect(listSubtitles(parts).map(s => s.text)).toEqual(['Introdução & Conclusão']);
});

test('unlinkOneIndiceEntry: volta a texto simples e não toca nas outras entradas', () => {
    const parts = [toc('<p>Um</p><p>Dois</p>'), chapter('1', 'Capítulo A'), chapter('2', 'Capítulo B')];
    const a = linkOneIndiceEntry(parts, 0, 1, 1);
    const b = linkOneIndiceEntry(a.parts, 0, 2, 2);
    const out = unlinkOneIndiceEntry(b.parts, 0, 1);
    expect(out.ok).toBe(true);
    expect(out.parts[0]).toContain('<p>Um</p>');
    expect(out.parts[0]).toContain('data-target="idx-anchor-2"'); // a outra mantém-se
    expect(unlinkOneIndiceEntry(out.parts, 0, 1).reason).toBe('entry-not-linked');
});

test('indice-marker: ids e construtores batem com o que o lote e o export esperam', () => {
    expect(chapterOfTarget(chapterTargetId(7))).toBe(7);
    expect(chapterOfTarget(subTargetId(7, 3))).toBe(7);
    expect(chapterOfTarget(pickedSubTargetId(7, 2))).toBe(7);
    expect(chapterOfTarget(newManualAnchorId())).toBe(-1); // manual: o id não diz o capítulo
    expect(manualAnchorHtml('x', 'A "B" <c>')).toBe('<span class="manual-anchor" id="x" data-label="A &quot;B&quot; &lt;c>"></span>');
    expect(unwrapTrailingIdxLink(idxLinkHtml('t', 'texto'))).toBe('texto');
});

test('listSubtitles: âncora manual expõe o id (o painel marca o destino atual)', () => {
    const manual = manualAnchorHtml('idx-anchor-mabc', 'Tabela 3');
    const subs = listSubtitles([toc('<p>x</p>'), chapter('1', 'Capítulo A') + '<p>t ' + manual + '</p>']);
    expect(subs[0]).toMatchObject({ anchor: true, id: 'idx-anchor-mabc' });
});

test('entryIndexOf (DOM) e findEntryParagraph (string) apontam para o mesmo <p>, mesmo com <p> aninhados e <pre>', () => {
    const html = toc('<p>A</p><div><p>B dentro de caixa</p></div><pre>código</pre><table><tr><td><p>C na célula</p></td></tr></table><p>D</p>');
    const root = new DOMParser().parseFromString(html, 'text/html').body;
    const ps = Array.from(root.querySelectorAll('p')).filter(p => (p.textContent ?? '').trim() && !p.className);
    expect(ps.map(p => p.textContent)).toEqual(['A', 'B dentro de caixa', 'C na célula', 'D']);
    for (const p of ps) {
        const out = linkOneIndiceEntry([html, chapter('1', 'Capítulo A')], 0, entryIndexOf(root, p), 1);
        expect(out.ok).toBe(true);
        expect(out.parts[0]).toContain(`<span class="idx-link" data-target="idx-anchor-1">${p.textContent}</span>`); // ligou ESTA entrada
        expect(out.parts[0].match(/idx-link/g)).toHaveLength(1);
    }
});

test('linkIndiceEntries: os estilos de subtítulo são os que o utilizador escolhe (p-subtitulo), não só os 4 de origem', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . 358</p><p>Introdução . . . 359</p>'),
        chapter('1', 'Um fantasma assombra o mundo', '<p class="p-top p-subtitulo">Introdução</p><p>texto</p>'),
    ];
    expect(linkIndiceEntries(parts).linked).toBe(1);                       // por omissão p-subtitulo não conta
    const r = linkIndiceEntries(parts, ['p-subtitulo']);
    expect(r.linked).toBe(2);
    expect(r.parts[1]).toMatch(/<p class="p-top p-subtitulo">Introdução<\/p><p class="chapter-anchor" id="idx-anchor-1-1">/);
    expect(linkIndiceEntries(parts, []).linked).toBe(1);                   // nenhum estilo escolhido
});

test('linkIndiceEntries: um estilo escolhido não apanha outro que só comece igual (p-sub vs p-sub-2)', () => {
    const parts = [
        toc('<p>Um fantasma assombra o mundo . . . 358</p><p>Introdução . . . 359</p>'),
        chapter('1', 'Um fantasma assombra o mundo', '<p class="p-sub-2">Introdução</p>'),
    ];
    expect(linkIndiceEntries(parts, ['p-sub']).linked).toBe(1);
    expect(linkIndiceEntries(parts, ['p-sub-2']).linked).toBe(2);
});

test('listParagraphStyles: classes dos parágrafos por uso, sem quebras, âncoras nem notas', () => {
    const parts = ['<p class="chapter-break-h1" data-title="x"></p><p class="p-bold">a</p><p class="p-top p-subtitulo">b</p><p class="p-subtitulo">c</p><p class="footnote" id="f1">n</p><p class="chapter-anchor" id="i"></p><p>sem</p>'];
    expect(listParagraphStyles(parts)).toEqual([{ cls: 'p-subtitulo', count: 2 }, { cls: 'p-bold', count: 1 }, { cls: 'p-top', count: 1 }]);
});

test('linkIndiceEntries: capítulo com o marcador de página antes do título, ou com o título em dois (<h2>I</h2><h1>CÉU</h1>), também recebe as ligações', () => {
    const parts = [
        toc('<p>I — CÉU 67</p><p>Contexto 67</p><p>Mitos 76</p>'),
        '<p class="chapter-break-h2" data-title="I CÉU">&nbsp;</p>\n<div><span class="pagebreak" data-page="67"></span>&nbsp;</div>\n<h2>I</h2>\n<h1>CÉU</h1>\n<p class="p-subtitulo">Contexto</p><p>texto</p><p class="p-subtitulo">Mitos</p>',
    ];
    const r = linkIndiceEntries(parts, ['p-subtitulo']);
    expect(r.linked).toBe(3);
    expect(r.parts[1]).toContain('</h1><p class="chapter-anchor" id="idx-anchor-1"></p>'); // âncora depois do último título
});

test('subtítulos em h1/h2/h3: ligam no lote (sem estilos escolhidos) e aparecem no "Ligar a…"; o título do próprio capítulo não', () => {
    const parts = [
        toc('<p>Capítulo A . . . 1</p><p>Primeira secção . . . 2</p><p>Segunda secção . . . 3</p>'),
        chapter('1', 'Capítulo A', '<p>texto</p><h1>Primeira secção</h1><p>texto</p><h2>Segunda secção</h2>'),
    ];
    const { parts: out, linked } = linkIndiceEntries(parts, []);
    expect(linked).toBe(3);
    expect(out[1]).toContain('<h1>Primeira secção</h1><p class="chapter-anchor"');
    expect(out[1]).toContain('<h2>Segunda secção</h2><p class="chapter-anchor"');
    expect(listSubtitles(parts).filter(s => s.chapterIndex === 1).map(s => s.text)).toEqual(['Primeira secção', 'Segunda secção']);
});

test('"Ligar a…": usa os estilos escolhidos, por classe inteira', () => {
    const parts = [chapter('1', 'Capítulo A', '<p class="p-sub">Meu subtítulo</p><p class="p-bold-red">Não é negrito</p>')];
    expect(listSubtitles(parts, ['p-sub', 'p-bold']).map(s => s.text)).toEqual(['Meu subtítulo']);
});

test('linkIndiceEntries: blocos vazios antes do heading não excluem o capítulo (parte não perde para o capítulo de título igual)', () => {
    const opening = '<div>&nbsp;</div>\n<div><span class="pagebreak" data-page="73"></span>&nbsp;</div>\n';
    const parts = [
        toc('<p>PARTE II — CONTRA A ECONOMIA</p>'),
        `<p class="chapter-break-h1" data-title="PARTE II Contra a economia">&nbsp;</p>\n${opening}<h1>PARTE II<br><br>Contra a economia</h1>`,
        chapter('2', 'Contra a economia'),
    ];
    const { parts: out } = linkIndiceEntries(parts);
    expect(out[0]).toContain(`data-target="${chapterTargetId(1)}"`);
});

// O lote só pode mexer no que ele próprio criou: antes limpava o livro inteiro e apagava as páginas do Índice Remissivo.
test('linkIndiceEntries: não toca no Índice Remissivo (várias páginas por entrada)', () => {
    const remissivo = `<p class="chapter-break-h1" data-title="Índice Remissivo"></p><h1>Índice Remissivo</h1><p class="p-indice">Alma, ${idxLinkHtml('page-5', '5')}, ${idxLinkHtml('page-9', '9')}</p>`;
    const { parts, linked } = linkIndiceEntries([toc('<p>Prefácio . . . 5</p>'), chapter('1', 'Prefácio'), remissivo]);
    expect(linked).toBe(1);
    expect(parts[2]).toBe(remissivo);
});

test('linkIndiceEntries: destinos importados do EPUB e subtítulos ligados à mão ficam como estão', () => {
    const ep = '<p class="chapter-anchor" id="idx-anchor-ep3"></p>';
    const picked = '<p class="chapter-anchor" id="idx-anchor-1-m1"></p>';
    const entries = `<p>${idxLinkHtml('idx-anchor-ep3', 'Prefácio 5')}</p><p>${idxLinkHtml('idx-anchor-1-m1', 'Outra coisa')}</p>`;
    const { parts } = linkIndiceEntries([toc(`${entries}<p>Lua 9</p>`), chapter('1', 'Prefácio', `${ep}<p>corpo</p>${picked}`), chapter('2', 'Lua')]);
    expect(parts[0]).toContain(entries);
    expect(parts[1]).toContain(ep);
    expect(parts[1]).toContain(picked);
    expect(parts[0]).toContain('data-target="idx-anchor-2"');
});

test('linkIndiceEntries: destino importado que já não existe volta a ser ligado', () => {
    const { parts } = linkIndiceEntries([toc(`<p>${idxLinkHtml('idx-anchor-ep3', 'Prefácio')}</p>`), chapter('1', 'Prefácio')]);
    expect(parts[0]).toContain(`<p>${idxLinkHtml('idx-anchor-1', 'Prefácio')}</p>`);
});

test('linkIndiceEntries: capítulo escolhido à mão que o lote não reconhece mantém-se, também depois de reordenar', () => {
    const manual = linkOneIndiceEntry([toc('<p>Nota inicial</p><p>Lua 9</p>'), chapter('1', 'Prefácio'), chapter('2', 'Lua')], 0, 1, 1).parts; // <p> nº 0 = o marcador
    const { parts, linked } = linkIndiceEntries([manual[0], manual[2], manual[1]]); // o Prefácio passou a capítulo 2
    expect(linked).toBe(2);
    expect(parts[0]).toContain(idxLinkHtml('idx-anchor-2', 'Nota inicial'));
    expect(parts[2]).toContain('data-title="Prefácio"');
    expect(parts.join('').match(/id="idx-anchor-2"/g)).toHaveLength(1);
    expect(parts[2]).toContain('id="idx-anchor-2"');
    expect(linkIndiceEntries(parts).parts).toEqual(parts);
});

test('linkIndiceEntries: ligações de fora do Índice a destinos automáticos seguem o capítulo', () => {
    const outside = `<p>ver ${idxLinkHtml('idx-anchor-1', 'o prefácio')} e ${idxLinkHtml('idx-anchor-1-1', 'a parte')}</p>`;
    const book = [toc('<p>Prefácio</p><p>Parte</p><p>Lua</p>'), chapter('1', 'Prefácio', '<p class="p-bold">Parte</p>'), chapter('2', 'Lua', outside)];
    const once = linkIndiceEntries(book).parts;
    expect(once[2]).toContain(outside);
    const moved = linkIndiceEntries([once[0], chapter('9', 'Dedicatória'), once[1], once[2]]).parts;
    expect(moved[3]).toContain(idxLinkHtml('idx-anchor-2', 'o prefácio'));
    const target = moved[3].match(/data-target="([^"]+)">a parte/)![1];
    expect(moved[2]).toContain(`id="${target}"`);
    expect(new Set(moved.join('').match(/\bid="[^"]+"/g)).size).toBe(moved.join('').match(/\bid="[^"]+"/g)!.length);
});

test('linkIndiceEntries: repetir sem o estilo de subtítulo escolhido (outro computador) não apaga as ligações já feitas', () => {
    const book = [toc('<p>Lua</p><p>O vale do rio 9</p>'), chapter('1', 'Lua', '<p class="p-subtitulo">O vale do rio</p><p>texto</p>')];
    const first = linkIndiceEntries(book, ['p-subtitulo']);
    expect(first.linked).toBe(2);
    const again = linkIndiceEntries(first.parts); // estilos por omissão
    expect(again.linked).toBe(2);
    expect(again.parts).toEqual(first.parts);
});

test('linkIndiceEntries: a âncora de subtítulo a que já nada liga sai', () => {
    const { parts } = linkIndiceEntries([toc('<p>Lua</p>'), chapter('1', 'Lua', '<p class="p-bold">Vale</p><p class="chapter-anchor" id="idx-anchor-1-4"></p>')]);
    expect(parts[1]).not.toContain('idx-anchor-1-4');
});

test('linkOneIndiceEntry: depois de entrar um capítulo no meio, ligar à mão não repete o id de outro capítulo', () => {
    const linked = linkIndiceEntries([toc('<p>Introdução</p><p>Desenvolvimento</p><p>Entrada</p>'), chapter('1', 'Introdução'), chapter('2', 'Desenvolvimento')]).parts;
    const moved = [linked[0], chapter('0', 'Prefácio'), linked[1], linked[2]];
    const { parts: out, ok } = linkOneIndiceEntry(moved, 0, 3, 1); // "Entrada" → Prefácio, agora na posição da Introdução
    expect(ok).toBe(true);
    const ids = [...out.join('').matchAll(/ id="([^"]*)"/g)].map(m => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const target = out[0].match(/data-target="([^"]*)">Entrada/)![1];
    expect(out[1]).toContain(`id="${target}"`);
    // o capítulo que já tem âncora usa-a, mesmo com o número da posição antiga
    const again = linkOneIndiceEntry(moved, 0, 3, 3).parts;
    expect(again[0]).toContain('data-target="idx-anchor-2">Entrada');
    expect(again[3]).toBe(moved[3]);
});

test('linkOneIndiceEntry: a âncora de um subtítulo é única no livro inteiro', () => {
    const sub = '<p>corpo</p><h2>Parte</h2><p>x</p>';
    const first = linkOneIndiceEntry([toc('<p>A</p><p>B</p>'), chapter('1', 'Um', sub)], 0, 1, 1, 0).parts;
    const moved = [first[0], chapter('0', 'Novo', sub), first[1]];
    const out = linkOneIndiceEntry(moved, 0, 2, 1, 0).parts;
    const ids = [...out.join('').matchAll(/ id="([^"]*)"/g)].map(m => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
});

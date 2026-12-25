// Assistente da Importação InDesign: as ferramentas pela sua interface (`run`) sobre um EPUB mínimo "à InDesign" e o ciclo
// da conversa com um modelo falso. O servidor e o canvas entram pelo IndesignApi falso.
import { test, expect, mock } from 'bun:test';
import '../../services/indesign/happy-dom'; // DOMParser no bun
import JSZip from 'jszip';
import { INDESIGN_TOOLS, type AltSuggestion, type IndesignApi, type IndesignSession, type IndesignToolContext, type CleanProposal } from './tools';
import { createIndesignAssistant, attachNote, ATTACH_ACTIONS } from './assistant';
import type { AgentMessage, ChatResponse } from '../work/ai/aiAgent';
import { INDESIGN_TOOL_SPECS } from '../../../shared/ai-contract.js';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function makeEpub(): Promise<Uint8Array<ArrayBuffer>> {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('OEBPS/css/idGeneratedStyles.css', 'p.TXT { text-align: justify; text-indent: 1.2em; font-size: 1em; }\np.ABERTURA { text-align: center; font-size: 3em; }');
    zip.file('OEBPS/image/fig.png', PNG);
    zip.file('OEBPS/c1.xhtml', `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-PT"><head><title>Um</title><link href="css/idGeneratedStyles.css" rel="stylesheet" type="text/css"/></head><body>
<p class="ABERTURA">Capítulo um</p><p class="TXT">Era uma vez um texto.</p><p class="TXT"><img src="image/fig.png" alt=""/></p><p class="TXT">Fim.</p></body></html>`);
    zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>livro_final.indd</dc:title><dc:language>pt-PT</dc:language></metadata><manifest>
<item id="d0" href="c1.xhtml" media-type="application/xhtml+xml"/>
<item id="img" href="image/fig.png" media-type="image/png"/>
<item id="css" href="css/idGeneratedStyles.css" media-type="text/css"/>
</manifest><spine><itemref idref="d0"/></spine></package>`);
    return zip.generateAsync({ type: 'uint8array' }) as Promise<Uint8Array<ArrayBuffer>>;
}

const api = (over: Partial<IndesignApi> = {}): IndesignApi => ({
    prepareImage: async () => ({ media_type: 'image/png', data: 'QQ==' }),
    describe: async (images) => images.map((i) => ({ id: i.id, alt: `descrição ${i.id}`, decorative: false })),
    readCover: async () => ({ title: 'Os Poemas', author: 'Ana' }),
    reencode: async () => new Uint8Array([9, 9, 9]),
    validateEpub: async () => ({ valid: true, errors: [], warnings: [] }),
    validateAccessibility: async () => ({ valid: false, errors: [{ message: 'contraste', rule: 'color-contrast' }], warnings: [] }),
    ...over,
});
const sessionOf = async (): Promise<IndesignSession> => { const bytes = await makeEpub(); return { file: new File([bytes], 'livro.epub'), bytes, alts: {} }; };
const ctxOf = (session: IndesignSession, over: Partial<IndesignToolContext> = {}): IndesignToolContext => ({ session, api: api(), offerAlts: () => {}, offerClean: () => {}, ...over });
const tool = (name: string) => INDESIGN_TOOLS.find((t) => t.name === name)!;
const run = async (name: string, input: Record<string, unknown>, ctx: IndesignToolContext) => {
    const r = await tool(name).run(input, ctx);
    return { ...r, json: r.is_error ? null : JSON.parse(r.content) };
};

test('as ferramentas do cliente são exatamente as do contrato', () => {
    expect(INDESIGN_TOOLS.map((t) => t.name).sort()).toEqual(Object.keys(INDESIGN_TOOL_SPECS).sort());
});

test('analyze_indesign: mapa sugerido, metadados e imagens sem texto alternativo', async () => {
    const { json } = await run('analyze_indesign', {}, ctxOf(await sessionOf()));
    expect(json.mapa['p.ABERTURA'].target).toBe('h1'); // corpo 3× → capítulo
    expect(json.mapa['p.TXT'].count).toBe(3);
    expect(json.metadata.title).toBe('livro_final.indd');
    expect(json.imagens.semTextoAlternativo).toEqual(['image/fig.png']);
});

test('convert_indesign: alvo desconhecido e ISBN inválido são erro e nada fica convertido', async () => {
    const session = await sessionOf();
    const ctx = ctxOf(session);
    expect((await run('convert_indesign', { targets: { 'p.ABERTURA': 'inventado' } }, ctx)).is_error).toBe(true);
    expect((await run('convert_indesign', { targets: { 'p.NAOEXISTE': 'h3' } }, ctx)).is_error).toBe(true);
    expect((await run('convert_indesign', { isbn: '9789720000000' }, ctx)).is_error).toBe(true);
    expect(session.result).toBeUndefined();
});

test('convert_indesign: converte com as escolhas, verifica e guarda o resultado; validate_indesign corre as três', async () => {
    const session = await sessionOf();
    const ctx = ctxOf(session);
    expect((await run('validate_indesign', { of: 'result' }, ctx)).is_error).toBe(true); // ainda sem resultado
    expect((await run('validate_indesign', { type: 'notes' }, ctx)).json).toMatchObject({ validado: 'original', notes: { ok: true } }); // sem resultado: o anexo tal como está
    const { json } = await run('convert_indesign', { targets: { 'p.ABERTURA': 'h3' }, title: 'O Livro', isbn: '978-972-40-0000-8' }, ctx);
    expect(json.problemas).toEqual([]);
    const zip = await JSZip.loadAsync(session.result!.bytes);
    expect(await zip.file('OEBPS/c1.xhtml')!.async('text')).toContain('<h3');
    expect(await zip.file('OEBPS/content.opf')!.async('text')).toContain('O Livro');

    const v = (await run('validate_indesign', { type: 'all' }, ctx)).json;
    expect(v.validado).toBe('adaptado ao editor');
    expect(v.notes.ok).toBe(true);
    expect(v.epub.ok).toBe(true);
    expect(v.accessibility).toMatchObject({ ok: false, erros: 1 });
    expect((await run('validate_indesign', { type: 'outra' }, ctx)).is_error).toBe(true);
});

test('validate_indesign: ferramenta ausente no servidor ("ignorada") ou pedido que falha contam como não corrida', async () => {
    const session = await sessionOf();
    const ctx = ctxOf(session, { api: api({
        validateEpub: async () => ({ valid: true, errors: [], warnings: [{ message: 'EPUBCheck não encontrado.' }], summary: 'Validação ignorada (ferramenta ausente).' }),
        validateAccessibility: async () => { throw new Error('rede'); },
    }) });
    await run('convert_indesign', {}, ctx);
    const v = (await run('validate_indesign', {}, ctx)).json;
    expect(v.epub).toEqual({ ok: false, naoCorreu: 'EPUBCheck não encontrado.' });
    expect(v.accessibility).toEqual({ ok: false, naoCorreu: 'rede' });
});

test('describe_images: descreve as imagens sem alt e oferece-as ao painel; o aprovado entra na conversão', async () => {
    const session = await sessionOf();
    let offered: AltSuggestion[] = [];
    const { json } = await run('describe_images', {}, ctxOf(session, { offerAlts: (s) => { offered = s; } }));
    expect(json.sugeridas).toBe(1);
    expect(offered).toMatchObject([{ path: 'image/fig.png', alt: 'descrição 0', decorative: false }]);

    session.alts['image/fig.png'] = { alt: 'Um quadrado' };
    await run('convert_indesign', {}, ctxOf(session));
    const zip = await JSZip.loadAsync(session.result!.bytes);
    expect(await zip.file('OEBPS/c1.xhtml')!.async('text')).toContain('alt="Um quadrado"');
});

test('clean_indesign: sem aprovação só propõe o plano; aprovado, optimiza sem as classes do editor; o resultado é o que se valida', async () => {
    const session = await sessionOf();
    const offered: { p: CleanProposal | null } = { p: null };
    const ctx = ctxOf(session, { offerClean: (p) => { offered.p = p; } });
    expect((await run('clean_indesign', { isbn: '123' }, ctx)).is_error).toBe(true);
    const pending = await run('clean_indesign', { title: 'O Livro' }, ctx);
    expect(pending.json.pendente).toBeString();
    expect(session.result).toBeUndefined();
    expect(offered.p!.plan).toContain('título → O Livro');
    session.cleanApproved = offered.p!.key;
    // opções diferentes das aprovadas: volta a propor, não corre
    expect((await run('clean_indesign', { title: 'Outro' }, ctx)).json.pendente).toBeString();
    expect(session.result).toBeUndefined();
    const { json } = await run('clean_indesign', { title: 'O Livro' }, ctx);
    expect(json.problemas).toEqual([]);
    expect(session.result!.kind).toBe('clean');
    const zip = await JSZip.loadAsync(session.result!.bytes);
    expect(await zip.file('OEBPS/c1.xhtml')!.async('text')).toContain('class="ABERTURA"');
    expect((await run('validate_indesign', { type: 'notes' }, ctx)).json.validado).toBe('optimizado');
    expect((await run('validate_indesign', { type: 'notes', of: 'original' }, ctx)).json.validado).toBe('original');
});

test('clean_indesign: texto a substituir que não existe falha na proposta, sem pedir aprovação', async () => {
    let offered = false;
    const r = await run('clean_indesign', { replacements: [{ from: 'texto que não existe', to: 'x' }] }, ctxOf(await sessionOf(), { offerClean: () => { offered = true; } }));
    expect(r.is_error).toBe(true);
    expect(r.content).toContain('não encontrado');
    expect(r.content).not.toContain('--');
    expect(offered).toBe(false);
});

test('replace_image: troca a capa pela imagem anexada (re-codificada se o tipo difere) e o resultado já a leva', async () => {
    const session = await sessionOf();
    expect((await run('replace_image', {}, ctxOf(session))).is_error).toBe(true); // sem imagem anexada
    session.attachments = [{ name: 'nova.png', type: 'image/png', bytes: new Uint8Array([1, 2, 3]) }];
    const r = await run('replace_image', {}, ctxOf(session));
    expect(r.json.trocada).toBe('image/fig.png');
    expect(await (await JSZip.loadAsync(session.result!.bytes)).file('OEBPS/image/fig.png')!.async('uint8array')).toEqual(new Uint8Array([1, 2, 3]));
    expect(session.bytes).toBe(session.result!.bytes);
    session.attachments = [{ name: 'nova.webp', type: 'image/webp', bytes: new Uint8Array([7]) }];
    await run('replace_image', { target: 'image/fig.png' }, ctxOf(session));
    expect(await (await JSZip.loadAsync(session.result!.bytes)).file('OEBPS/image/fig.png')!.async('uint8array')).toEqual(new Uint8Array([9, 9, 9]));
    expect((await run('replace_image', { target: 'image/outra.png' }, ctxOf(session))).is_error).toBe(true);
});

test('read_cover: devolve título e autor lidos da 1.ª imagem; formato ilegível não chama o modelo', async () => {
    const { json } = await run('read_cover', {}, ctxOf(await sessionOf()));
    expect(json).toMatchObject({ title: 'Os Poemas', author: 'Ana' });
    const called = mock(async () => ({ title: '', author: '' }));
    const r = await run('read_cover', {}, ctxOf(await sessionOf(), { api: api({ prepareImage: async () => null, readCover: called }) }));
    expect(r.json.resultado).toContain('formato');
    expect(called).not.toHaveBeenCalled();
});

test('describe_images: imagem que o browser não lê fica sem sugestão, com o motivo', async () => {
    const { json } = await run('describe_images', {}, ctxOf(await sessionOf(), { api: api({ prepareImage: async () => null }) }));
    expect(json.sugeridas).toBe(0);
    expect(json.semSugestao[0]).toContain('image/fig.png');
});

test('sem anexo: as ferramentas do EPUB recusam-se e pedem o anexo; search_docs responde pelos guias', async () => {
    for (const name of ['analyze_indesign', 'clean_indesign', 'convert_indesign', 'validate_indesign', 'describe_images', 'read_cover', 'replace_image']) {
        const r = await tool(name).run({}, { session: null, api: api(), offerAlts: () => {}, offerClean: () => {} });
        expect(r).toMatchObject({ is_error: true, content: expect.stringContaining('anexe') });
    }
    const docs = await run('search_docs', { query: 'importar EPUB' }, { session: null, api: api(), offerAlts: () => {}, offerClean: () => {} });
    expect(docs.json.secoes.length).toBeGreaterThan(0);
});

test('conversa: sem anexo responde a qualquer pergunta; anexar não chama o modelo, mostra o nome e as ações; o botão leva a nota do anexo', async () => {
    const calls: unknown[][] = [];
    const ai = createIndesignAssistant({ api: api(), chat: async (messages) => { calls.push(messages); return { content: [{ type: 'text', text: calls.length === 1 ? 'Olá!' : 'Analisado.' }], stop_reason: 'end_turn' }; } });
    expect(await ai.send('olá')).toBe(true);
    const bytes = await makeEpub();
    expect(ai.attach(new File([bytes], 'livro.epub'), bytes)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(ai.state().fileName).toBe('livro.epub');
    expect(ai.state().choices.map((c) => c.label)).toEqual(ATTACH_ACTIONS.map((c) => c.label));
    expect(ai.state().lines.map((l) => l.text)).toEqual(['olá', 'Olá!', '📎 livro.epub']);

    await ai.choose(ATTACH_ACTIONS[0]);
    expect(ai.state().choices).toEqual([]);
    expect(ai.state().lines.map((l) => l.text).slice(-2)).toEqual(['Analisar', 'Analisado.']);
    expect((calls[1].at(-1) as { content: string }).content).toBe(`${attachNote('livro.epub')}\n${ATTACH_ACTIONS[0].prompt}`);
    await ai.send('e agora?'); // a nota só vai uma vez
    expect((calls[2].at(-1) as { content: string }).content).toBe('e agora?');
});

test('conversa: com o anexo, a conversão fica disponível para importar; aprovar alts continua a conversa', async () => {
    const calls: unknown[][] = [];
    const replies: ChatResponse[] = [
        { content: [{ type: 'tool_use', id: 't1', name: 'analyze_indesign', input: {} }], stop_reason: 'tool_use' },
        { content: [{ type: 'tool_use', id: 't2', name: 'describe_images', input: {} }], stop_reason: 'tool_use' },
        { content: [{ type: 'text', text: 'Revê os textos alternativos.' }], stop_reason: 'end_turn' },
        { content: [{ type: 'tool_use', id: 't3', name: 'convert_indesign', input: {} }], stop_reason: 'tool_use' },
        { content: [{ type: 'text', text: 'Convertido.' }], stop_reason: 'end_turn' },
    ];
    const ai = createIndesignAssistant({ api: api(), chat: async (messages) => { calls.push(messages); return replies.shift()!; } });
    const bytes = await makeEpub();
    ai.attach(new File([bytes], 'livro.epub'), bytes);
    await ai.send('Prepara-o para importar.');
    expect(ai.state().lines.at(-1)!.text).toBe('Revê os textos alternativos.');
    expect(ai.state().alts).toHaveLength(1);
    expect(ai.convertedFile()).toBeNull();

    ai.approveAlts([{ ...ai.state().alts![0], alt: 'Editado' }]);
    await new Promise((r) => setTimeout(r, 0));
    while (ai.state().busy) await new Promise((r) => setTimeout(r, 5));
    expect(ai.state().alts).toBeNull();
    expect(ai.state().lines.at(-1)!.text).toBe('Convertido.');
    expect(ai.state().converted).toEqual({ kind: 'adapt', problems: [], warnings: expect.any(Array) });
    const zip = await JSZip.loadAsync(new Uint8Array(await ai.convertedFile()!.arrayBuffer()));
    expect(await zip.file('OEBPS/c1.xhtml')!.async('text')).toContain('alt="Editado"');
    // o histórico vai inteiro: o pedido depois da aprovação ainda leva o resultado do analyze_indesign
    expect(JSON.stringify(calls.at(-2))).toContain('analyze_indesign');

    // um anexo novo tira a conversão do anterior (o botão Importar deixa de o oferecer)
    ai.attach(new File([bytes], 'outro.epub'), bytes);
    expect(ai.state().converted).toBeNull();
    expect(ai.convertedFile()).toBeNull();
});

test('texto alternativo para optimizar/adaptar (for_conversion): aprovar não oferece um EPUB só com os textos', async () => {
    const replies: ChatResponse[] = [
        { content: [{ type: 'tool_use', id: 't1', name: 'describe_images', input: { for_conversion: true } }], stop_reason: 'tool_use' },
        { content: [{ type: 'text', text: 'Revê.' }], stop_reason: 'end_turn' },
        { content: [{ type: 'text', text: 'Continuo.' }], stop_reason: 'end_turn' },
    ];
    const ai = createIndesignAssistant({ api: api(), chat: async () => replies.shift()! });
    const bytes = await makeEpub();
    ai.attach(new File([bytes], 'livro.epub'), bytes);
    await ai.send('Optimiza.');
    await ai.approveAlts([{ ...ai.state().alts![0], alt: 'Editado' }]);
    expect(ai.state().converted).toBeNull();
    expect(ai.convertedFile()).toBeNull();
});

test('conversa: a optimização fica no painel até o utilizador aprovar; o "Aprovar" leva-a a correr', async () => {
    const replies: ChatResponse[] = [
        { content: [{ type: 'tool_use', id: 'c1', name: 'clean_indesign', input: {} }], stop_reason: 'tool_use' },
        { content: [{ type: 'text', text: 'Revê o plano e aprova.' }], stop_reason: 'end_turn' },
        { content: [{ type: 'tool_use', id: 'c2', name: 'clean_indesign', input: {} }], stop_reason: 'tool_use' },
        { content: [{ type: 'text', text: 'Optimizado.' }], stop_reason: 'end_turn' },
    ];
    const ai = createIndesignAssistant({ api: api(), chat: async () => replies.shift()! });
    const bytes = await makeEpub();
    ai.attach(new File([bytes], 'livro.epub'), bytes);
    await ai.choose(ATTACH_ACTIONS[1]);
    expect(ai.state().cleanPlan!.plan.length).toBeGreaterThan(0);
    expect(ai.state().converted).toBeNull();
    ai.approveClean();
    await new Promise((r) => setTimeout(r, 0));
    while (ai.state().busy) await new Promise((r) => setTimeout(r, 10));
    expect(ai.state().cleanPlan).toBeNull();
    expect(ai.state().converted!.kind).toBe('clean');
    expect(ai.state().lines.at(-1)!.text).toBe('Optimizado.');
});

test('fix_indesign: retira só o href das ligações partidas, no anexo e no resultado', async () => {
    const session = await sessionOf();
    const zip = await JSZip.loadAsync(session.bytes);
    const c1 = (await zip.file('OEBPS/c1.xhtml')!.async('text')).replace('<img src="image/fig.png" alt=""/>',
        '<a href="c1.xhtml#nada"><img src="image/fig.png" alt=""/></a><a href="nao-existe.xhtml">x</a><a id="a" href="#a">ok</a><a href="https://exemplo.pt">fora</a>');
    zip.file('OEBPS/c1.xhtml', c1);
    session.bytes = await zip.generateAsync({ type: 'uint8array' });
    const { json } = await run('fix_indesign', {}, ctxOf(session));
    expect(json.ligacoesRemovidas.map((l: { href: string }) => l.href)).toEqual(['c1.xhtml#nada', 'nao-existe.xhtml']);
    expect(session.result!.kind).toBe('fix');
    const out = await (await JSZip.loadAsync(session.result!.bytes)).file('OEBPS/c1.xhtml')!.async('text');
    expect(out).toContain('<a><img src="image/fig.png" alt=""/></a><a>x</a><a id="a" href="#a">ok</a><a href="https://exemplo.pt">fora</a>');
    expect((await run('fix_indesign', {}, ctxOf(session))).json.resultado).toBeString();
});

test('describe_images: a língua é a do texto, não a 1.ª dc:language', async () => {
    const session = await sessionOf();
    const zip = await JSZip.loadAsync(session.bytes);
    const opf = (await zip.file('OEBPS/content.opf')!.async('text')).replace('<dc:language>', '<dc:language>en-GB</dc:language><dc:language>');
    zip.file('OEBPS/content.opf', opf);
    session.bytes = await zip.generateAsync({ type: 'uint8array' });
    let asked = '';
    await run('describe_images', {}, ctxOf(session, { api: { ...api(), describe: async (_images, language) => { asked = language; return []; } } }));
    expect(asked).toBe('pt-PT');
});

test('só texto alternativo: aprovar devolve o EPUB apenas com os textos, o resto igual', async () => {
    const ai = createIndesignAssistant({ api: api(), chat: async () => ({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }) as ChatResponse });
    const bytes = await makeEpub();
    ai.attach(new File([bytes], 'livro.epub'), bytes);
    await ai.approveAlts([{ path: 'image/fig.png', url: '', chapter: '', alt: 'Um "quadrado"', decorative: false }]);
    expect(ai.state().converted?.kind).toBe('alt');
    const [before, after] = await Promise.all([JSZip.loadAsync(bytes), JSZip.loadAsync(new Uint8Array(await ai.convertedFile()!.arrayBuffer()))]);
    const text = (z: JSZip, path: string) => z.file(path)!.async('text');
    expect(await text(after, 'OEBPS/c1.xhtml')).toBe((await text(before, 'OEBPS/c1.xhtml')).replace('alt=""/>', 'alt="Um &quot;quadrado&quot;"/>'));
    expect(await text(after, 'OEBPS/content.opf')).toBe(await text(before, 'OEBPS/content.opf')); // sem índice de navegação: não declara
});

test('só texto alternativo: com tudo cumprido, declara dcterms:conformsTo', async () => {
    const zip = await JSZip.loadAsync(await makeEpub());
    const opf = (await zip.file('OEBPS/content.opf')!.async('text'))
        .replace('</metadata>', '<meta property="schema:accessibilitySummary">This publication conforms to WCAG 2.0 Level AA.</meta></metadata>')
        .replace('<manifest>', '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
    zip.file('OEBPS/content.opf', opf);
    zip.file('OEBPS/nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Um</a></li></ol></nav></body></html>');
    const bytes = await zip.generateAsync({ type: 'uint8array' }) as Uint8Array<ArrayBuffer>;
    const ai = createIndesignAssistant({ api: api(), chat: async () => ({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }) as ChatResponse });
    ai.attach(new File([bytes], 'livro.epub'), bytes);
    await ai.approveAlts([{ path: 'image/fig.png', url: '', chapter: '', alt: 'Um quadrado', decorative: false }]);
    const out = await JSZip.loadAsync(new Uint8Array(await ai.convertedFile()!.arrayBuffer()));
    expect(await out.file('OEBPS/content.opf')!.async('text')).toContain('<meta property="dcterms:conformsTo">EPUB Accessibility 1.1 - WCAG 2.0 Level AA</meta>');
});

test('drop_unlinked_notes: está no contrato das três ferramentas e entra no plano do clean (implica mover as notas)', async () => {
    for (const name of ['convert_indesign', 'clean_indesign', 'move_endnotes_indesign'] as const) {
        expect(Object.keys(INDESIGN_TOOL_SPECS[name].schema.properties)).toContain('drop_unlinked_notes');
    }
    const { json } = await run('clean_indesign', { drop_unlinked_notes: true }, ctxOf(await sessionOf()));
    expect(JSON.stringify(json.plano)).toContain('apagando as sem chamada');
});

test('replacements: troca o texto pedido na conversão, valida o formato e recusa texto que não existe', async () => {
    const session = await sessionOf();
    const bad = await run('convert_indesign', { replacements: [{ from: '', to: 'x' }] }, ctxOf(session));
    expect(bad.is_error).toBe(true);
    const missing = await run('convert_indesign', { replacements: [{ from: 'texto que não existe', to: 'x' }] }, ctxOf(session));
    expect(missing.is_error).toBe(true);
    expect(missing.content).toContain('texto que não existe');
    expect(session.result).toBeUndefined(); // nada guardado
    const ok = await run('convert_indesign', { replacements: [{ from: 'um texto.', to: 'um texto corrigido.' }] }, ctxOf(session));
    expect(ok.is_error).toBeFalsy();
    const out = await JSZip.loadAsync(session.result!.bytes);
    expect(await out.file('OEBPS/c1.xhtml')!.async('text')).toContain('um texto corrigido.');
});

test('validate_indesign: conta as notas de um EPUB do InDesign por converter', async () => {
    const session = await sessionOf();
    const zip = await JSZip.loadAsync(session.bytes);
    const c1 = (await zip.file('OEBPS/c1.xhtml')!.async('text'))
        .replace('um texto.', 'um texto.<span><a class="_idFootnoteLink" id="f1-backlink" href="#f1">1</a></span>')
        .replace('</body>', '<section class="_idFootnotes"><ol><li id="f1" class="_idFootnote"><p class="TXT"><span><a class="_idFootnoteAnchor" href="#f1-backlink">1</a></span> Nota.</p></li></ol></section></body>');
    zip.file('OEBPS/c1.xhtml', c1);
    session.bytes = await zip.generateAsync({ type: 'uint8array' });
    const { json } = await run('validate_indesign', { type: 'notes' }, ctxOf(session));
    expect(json.notes).toEqual({ ok: true, notas: 1, chamadas: 1, problemas: [] });
});

test('pedido falhado: a nova tentativa volta a levar o anexo', async () => {
    const calls: string[] = [];
    let fail = true;
    const ai = createIndesignAssistant({ api: api(), chat: async (messages) => { calls.push(JSON.stringify(messages)); if (fail) throw new Error('rede'); return { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }; } });
    const { file, bytes } = await sessionOf();
    ai.attach(file, bytes);
    expect(await ai.send('Analisa')).toBe(false);
    fail = false;
    expect(await ai.send('Analisa')).toBe(true);
    expect(calls[1]).toContain('[Anexo:');
    await ai.send('mais');
    expect(calls[2].match(/\[Anexo:/g)).toHaveLength(1); // uma só vez
});

test('conversa longa: cabe sempre no limite do servidor, com a última análise e o que se disse antes', async () => {
    const sent: AgentMessage[][] = [];
    const ai = createIndesignAssistant({ api: api(), chat: async (messages): Promise<ChatResponse> => {
        sent.push(messages);
        const said = messages.at(-1)!.content;
        if (said === 'Analisa' || (typeof said === 'string' && said.endsWith('\nAnalisa'))) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'analyze_indesign', input: {} }] };
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] };
    } });
    const { file, bytes } = await sessionOf();
    ai.attach(file, bytes);
    await ai.send('Analisa');
    for (let i = 0; i < 80; i++) expect(await ai.send(`pergunta ${i}`)).toBe(true);
    expect(Math.max(...sent.map((m) => m.length))).toBeLessThanOrEqual(60 - 16); // sobra para as ferramentas do pedido seguinte
    const last = sent.at(-1)!;
    expect(last[0].role).toBe('user');
    expect(last.every((m, i) => i === 0 || m.role !== last[i - 1].role)).toBe(true);
    const first = String(last[0].content);
    expect(first).toContain('p.ABERTURA'); // o mapa da análise
    expect(first).toContain('livro.epub');
    expect(first).toContain('pergunta 3');
    // poucas mensagens mas enormes: também se encurta
    for (let i = 0; i < 6; i++) await ai.send('x'.repeat(100_000));
    expect(JSON.stringify(sent.at(-1)).length).toBeLessThan(500_000);
});

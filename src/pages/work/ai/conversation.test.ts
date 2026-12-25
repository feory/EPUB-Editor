import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { createConversation } from './conversation';
import { memoryWorkspace } from './testWorkspace';
import type { AgentMessage, ChatResponse } from './aiAgent';
import type { StoredChat } from './chatStore';
import type { AiWorkspace } from './aiWorkspace';
import type { BookRule } from '../../../utils/book-rules';
import { surveyBook } from '../../../utils/book-survey';

const chapter = '<p class="chapter-break-h1" data-title="Um"></p><h1>Um</h1><p>a</p><p>b</p>';
const rule: BookRule = { select: { tag: ['p'], afterHeading: ['h1'] }, action: { type: 'addClass', value: 'p-non-indent' } };
const tool = (name: string, input = {}): ChatResponse => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: name, name, input }] });
const text = (t: string): ChatResponse => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });

function setup(responses: ChatResponse[], over: Partial<AiWorkspace> = {}, stored: StoredChat | null = null) {
    const sent: AgentMessage[][] = [];
    let saved: StoredChat | undefined;
    const workspace = memoryWorkspace({ parts: [chapter] }, over);
    const c = createConversation({
        workspace, stored, save: (chat) => { saved = chat; },
        chat: async (messages) => { sent.push(messages); return responses[sent.length - 1] ?? text('ok'); },
    });
    return { c, sent, workspace, saved: () => saved! };
}
const proposing = () => [tool('preview_rules', { rules: [rule] }), text('1 muda')];
const lastNote = (chat: StoredChat) => String(chat.history.at(-1)!.content);

test('pedir: guarda a conversa e fica com a proposta por aplicar', async () => {
    const { c, saved } = setup(proposing());
    expect(await c.send('sem avanço', null)).toBe(true);
    expect(c.state().lines.map((l) => l.role)).toEqual(['user']); // a frase sobre a proposta só aparece ao aplicar
    expect(c.state().proposal?.rules).toEqual([rule]);
    expect(c.state().busy).toBe(false);
    expect(saved().pending).toBe(true);
});

test('aplicar com sucesso: o modelo fica a saber que foi aplicado', async () => {
    const { c, saved } = setup(proposing());
    await c.send('x', null);
    await c.apply();
    expect(c.state().proposal).toBeNull();
    expect(lastNote(saved())).toContain('APLICOU');
});

test('aplicar um plano que deixou de ser válido: erro à vista e o modelo NÃO ouve que foi aplicado', async () => {
    const { c, saved } = setup(proposing(), { apply: async () => ({ status: 'invalid', errors: ['o livro mudou'] }) });
    await c.send('x', null);
    await c.apply();
    expect(c.state().error).toContain('o livro mudou');
    expect(c.state().proposal).toBeNull();
    expect(lastNote(saved())).not.toContain('APLICOU a proposta anterior');
    expect(lastNote(saved())).toContain('Nada foi alterado');
});

test('aplicar sem efeito: não se anuncia como aplicado', async () => {
    const { c, saved } = setup(proposing(), { apply: async () => ({ status: 'nothing' }) });
    await c.send('x', null);
    await c.apply();
    expect(c.state().error).toContain('Nada mudou');
    expect(lastNote(saved())).not.toContain('APLICOU a proposta anterior');
});

test('aplicar que falha a gravar a versão anterior: a proposta fica para se tentar outra vez', async () => {
    const { c } = setup(proposing(), { apply: async () => { throw new Error('rede'); } });
    await c.send('x', null);
    await c.apply();
    expect(c.state().proposal).not.toBeNull();
    expect(c.state().error).toContain('Não foi possível aplicar');
});

test('descartar: nota ao modelo', async () => {
    const { c, saved } = setup(proposing());
    await c.send('x', null);
    c.discard();
    expect(c.state().proposal).toBeNull();
    expect(lastNote(saved())).toContain('DESCARTOU');
});

test('"Nova conversa" a meio de um pedido: cancela-o e a resposta atrasada não repõe nada', async () => {
    let release!: (r: ChatResponse) => void;
    let signal: AbortSignal | undefined;
    let saved: StoredChat | undefined;
    const c = createConversation({
        workspace: memoryWorkspace({ parts: [chapter] }), stored: null, save: (chat) => { saved = chat; },
        chat: (_m, s) => { signal = s; return new Promise((r) => { release = r; }); },
    });
    const pending = c.send('x', null);
    c.reset();
    expect(signal?.aborted).toBe(true);
    release(text('atrasada'));
    expect(await pending).toBe(true); // a caixa de escrita não recebe o texto de volta
    expect(c.state()).toMatchObject({ lines: [], busy: false, error: '', proposal: null });
    expect(saved).toMatchObject({ lines: [], history: [] });
});

test('parar: diz que foi cancelado e devolve false', async () => {
    const c = createConversation({
        workspace: memoryWorkspace({ parts: [chapter] }), stored: null, save: () => {},
        chat: (_m, s) => new Promise((_r, reject) => s!.addEventListener('abort', () => reject(s!.reason))),
    });
    const pending = c.send('x', null);
    c.stop();
    expect(await pending).toBe(false);
    expect(c.state().lines.at(-1)?.text).toBe('Pedido cancelado.');
});

test('proposta perdida ao recarregar: avisa o utilizador e o modelo, uma só vez', () => {
    const { c, saved } = setup([], {}, { lines: [{ role: 'user', text: 'x' }], history: [{ role: 'user', content: 'x' }], pending: true });
    expect(c.state().lines.at(-1)?.text).toContain('perdeu-se');
    expect(saved().pending).toBe(false);
    expect(lastNote(saved())).toContain('[Sistema:');
});

const change = { id: 'a', at: '2026-11-30T10:00:00Z', by: 'x', request: 'aspas', lines: [], htmlFile: 'content_1.html.gz' };

test('reverter: só ao confirmar, com nota ao modelo; se falha, fica por confirmar', async () => {
    let ok = false;
    const { c, saved, workspace } = setup([tool('revert_change', { id: 'a' }), text('confirma')], { changes: async () => [change], revert: async () => ok });
    await c.send('reverte', null);
    expect(c.state().pendingRevert?.id).toBe('a');
    expect(workspace.calls).toEqual([]);
    await c.confirmRevert();
    expect(c.state().error).toContain('Não foi possível reverter');
    expect(c.state().pendingRevert).not.toBeNull();
    ok = true;
    await c.confirmRevert();
    expect(c.state().pendingRevert).toBeNull();
    expect(lastNote(saved())).toContain('REVERTEU');
});

test('o 1.º pedido leva o resumo do livro (sem o passo do survey_book) e fica no histórico; o 2.º só leva a nota', async () => {
    const { c, sent, saved } = setup([text('um'), text('dois')]);
    await c.send('primeiro', null);
    await c.send('segundo', null);
    const first = String(sent[0].at(-1)!.content);
    expect(first).toContain('[Resumo do livro agora');
    expect(first).toContain('"chapters"');
    expect(first.endsWith('primeiro')).toBe(true);
    expect(String(sent[1].at(-1)!.content).endsWith('segundo')).toBe(true);
    expect(saved().history.map((m) => String(m.content).split('\n').at(-1))).toEqual(['primeiro', 'um', 'segundo', 'dois']);
});

test('aplicar: confirmação na conversa e Reverter abre o Confirmar dessa alteração', async () => {
    const change = { id: 'c1', at: '2026-12-05T10:00:00Z', by: 'eu', request: 'x', lines: [], htmlFile: 'content_1.html' };
    const { c } = setup(proposing(), {
        apply: async () => ({ status: 'applied', snapshots: { htmlFile: 'content_1.html' } }),
        changes: async () => [{ ...change, id: 'outra', htmlFile: 'content_0.html' }, change],
    });
    await c.send('x', null);
    await c.apply();
    expect(c.state().lines.at(-1)!.text).toBe('1 muda\n\n✔ Aplicado: 1 bloco em 1 capítulo.');
    await c.revertLast();
    expect(c.state().pendingRevert?.id).toBe('c1');
    expect(c.state().lastApplied).toBeNull();
});

test('Reverter sem a alteração no registo: erro, nada para confirmar', async () => {
    const { c } = setup(proposing(), { apply: async () => ({ status: 'applied', snapshots: { htmlFile: 'content_9.html' } }) });
    await c.send('x', null);
    await c.apply();
    await c.revertLast();
    expect(c.state().pendingRevert).toBeNull();
    expect(c.state().error).toContain('Não encontrei');
});

test('pergunta com [[opcao:…]]: as opções saem do texto e viram botões que enviam o próprio texto', async () => {
    const { c } = setup([text('Queres tirar só as classes ou também o estilo?\n\n[[opcao:Só as classes]]\n[[opcao: Também o estilo ]]')]);
    await c.send('limpa os títulos', null);
    expect(c.state().lines.at(-1)!.text).toBe('Queres tirar só as classes ou também o estilo?');
    expect(c.state().suggestions).toEqual([{ label: 'Só as classes', prompt: 'Só as classes' }, { label: 'Também o estilo', prompt: 'Também o estilo' }]);
});

const surveyCount = (m: AgentMessage[]) => m.filter((x) => typeof x.content === 'string' && x.content.includes('[Resumo do livro agora')).length;

test('resumo do livro: vai uma vez, não se repete se o livro não mudou, e o antigo sai quando muda', async () => {
    const { c, sent, workspace } = setup([text('a'), text('b'), text('c')]);
    await c.send('um', null);
    expect(surveyCount(sent[0])).toBe(1);
    await c.send('dois', null);
    // 2.º pedido: o resumo do 1.º continua no histórico (prefixo igual, cacheável) e o novo só leva a nota
    expect(sent[1][0].content).toBe(sent[0][0].content);
    expect(surveyCount(sent[1])).toBe(1);
    expect(String(sent[1].at(-1)!.content)).toContain('não mudou');
    // o livro muda → resumo novo, o velho fica omitido
    const parts = workspace.parts();
    (workspace as unknown as { parts: () => string[] }).parts = () => [...parts, '<p>novo</p>'];
    await c.send('três', null);
    expect(surveyCount(sent[2])).toBe(1);
    expect(String(sent[2][0].content)).toContain('omitido');
    expect(String(sent[2].at(-1)!.content)).toContain('[Resumo do livro agora');
});

test('resumo do livro: depois de recarregar (histórico guardado) volta a enviar-se um só', async () => {
    const stored: StoredChat = { lines: [], pending: false, history: [{ role: 'user', content: '[Resumo do livro agora (o mesmo que survey_book devolve):\n{"velho":1}]\nolá' }, { role: 'assistant', content: 'oi' }] };
    const { c, sent } = setup([text('a')], {}, stored);
    await c.send('x', null);
    expect(surveyCount(sent[0])).toBe(1);
    expect(String(sent[0][0].content)).toContain('omitido');
});

test('resumo do livro: depois de recarregar, se o histórico guardado já traz o resumo ATUAL não se reenvia (o prefixo mantém-se em cache)', async () => {
    const json = JSON.stringify(surveyBook([chapter], ''));
    const first: AgentMessage = { role: 'user', content: `[Resumo do livro agora (o mesmo que survey_book devolve):\n${json}]\nolá` };
    const stored: StoredChat = { lines: [], pending: false, history: [first, { role: 'assistant', content: 'oi' }] };
    const { c, sent } = setup([text('a')], {}, stored);
    await c.send('x', null);
    expect(sent[0][0]).toEqual(first);
    expect(surveyCount(sent[0])).toBe(1);
    expect(String(sent[0].at(-1)!.content)).toContain('não mudou');
});

test('a lista de verificação vai para a conversa como cartão, por baixo da frase do modelo', async () => {
    const facts = { metadata: { title: 'T', author: 'A', language: 'pt', ebook_isbn: '1' }, hasCover: false, images: { total: 0, withoutAlt: 0 }, indice: { exists: false, linked: 0, linkable: 0 }, pageMarkers: 0 };
    const { c } = setup([tool('check_publication'), text('Falta a capa.')], { publicationFacts: async () => facts, validate: async () => null });
    await c.send('está pronto?', null);
    const last = c.state().lines.at(-1)!;
    expect(last.text).toBe('Falta a capa.');
    expect(last.card?.kind).toBe('checklist');
    expect(last.card?.kind === 'checklist' && last.card.items.find((i) => i.item === 'Capa')?.estado).toBe('falta');
});

test('botão com ferramenta direta: cartão e frase sem chamar o modelo; o histórico fica com o cartão em texto para as perguntas seguintes', async () => {
    const facts = { metadata: { title: 'T', author: 'A', language: 'pt', ebook_isbn: '1' }, hasCover: false, images: { total: 0, withoutAlt: 0 }, indice: { exists: false, linked: 0, linkable: 0 }, pageMarkers: 0 };
    const { c, sent, saved } = setup([text('resposta')], { publicationFacts: async () => facts, validate: async () => null });
    expect(await c.direct('O livro está pronto para exportar?', 'check_publication')).toBe(true);
    expect(sent.length).toBe(0); // nenhuma chamada ao modelo
    const last = c.state().lines.at(-1)!;
    expect(last.text).toContain('Ainda não está pronto');
    expect(last.card?.kind).toBe('checklist');
    expect(saved().history.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(String(saved().history[1].content)).toContain('✘ Capa');
    await c.send('e a capa?', null);
    expect(JSON.stringify(sent[0])).toContain('✘ Capa'); // o modelo vê o cartão
});

test('"Corrigir" com um clique: a proposta sai da operação, sem o modelo, e Aplicar funciona; sem PDF diz porquê', async () => {
    const body = '<p>Texto da pagina um que esta no livro com marcador <span class="pagebreak" data-page="1"></span></p><p>Texto da pagina dois que esta no livro sem marcador algum</p><p>Texto da pagina tres que esta no livro <span class="pagebreak" data-page="3"></span>com marcador</p>';
    const none = setup([], { parts: () => [body] });
    await none.c.direct('Corrige a lista de páginas', 'fix_page_list');
    expect(none.c.state().proposal).toBeNull();
    expect(none.c.state().lines.at(-1)!.text).toContain('PDF');

    const { c, sent, saved } = setup([], { parts: () => [body], pageLines: async () => [{ page: 2, lines: ['textodapaginadoisqueestano'] }] });
    await c.direct('Corrige a lista de páginas', 'fix_page_list');
    expect(sent.length).toBe(0);
    expect(c.state().proposal?.ops[0].type).toBe('fix_page_list');
    expect(c.state().lines.at(-1)!.text).toContain('Proposta pronta');
    expect(saved().pending).toBe(true);
    expect(String(saved().history.at(-1)!.content)).toContain('Lista de páginas');
});

test('warm: pede ao livro que aqueça as validações lentas', () => {
    let n = 0;
    const { c } = setup([], { warmValidations: () => { n++; } });
    c.warm();
    expect(n).toBe(1);
});

test('starters: só o que se aplica ao livro; sem leitura do livro, os de sempre', async () => {
    const facts = { metadata: { title: 'T', author: 'A', language: 'pt', ebook_isbn: '1' }, hasCover: true, images: { total: 3, withoutAlt: 2 }, indice: { exists: true, linked: 1, linkable: 4 }, pageMarkers: 0 };
    const some = await setup([], { publicationFacts: async () => facts, hasPdf: async () => false }).c.starters();
    expect(some.map((s) => s.label)).toEqual(['O livro está pronto para exportar?', 'Gerar texto alternativo (2)', 'Ligar o Índice (3 por ligar)', 'Carregar o PDF de impressão', 'O que está inconsistente?']);
    expect(some.map((s) => s.go)).toEqual([undefined, 'gerar_alt', 'indice', 'pdfPanel', undefined]);
    const clean = await setup([], { publicationFacts: async () => ({ ...facts, images: { total: 3, withoutAlt: 0 }, indice: { exists: false, linked: 0, linkable: 0 } }), hasPdf: async () => true }).c.starters();
    expect(clean.map((s) => s.label)).toEqual(['O livro está pronto para exportar?', 'Comparar com o PDF', 'O que está inconsistente?', 'Relatório de falhas']);
    expect((await setup([], { publicationFacts: async () => null }).c.starters()).length).toBe(4);
});

test('proposta ignorada (outro pedido por cima): o modelo fica a saber que não foi aplicada', async () => {
    const { c, sent, workspace } = setup([...proposing(), text('ok'), ...proposing()]);
    await c.send('x', null);
    await c.send('outra coisa', null);
    expect(JSON.stringify(sent[2])).toContain('DESCARTOU');
    await c.send('de novo', null);
    expect(c.state().proposal).not.toBeNull();
    (workspace as unknown as { publicationFacts: () => Promise<null> }).publicationFacts = async () => null;
    await c.direct('Está pronto?', 'check_publication'); // um botão também a abandona
    await c.send('e agora?', null);
    expect(JSON.stringify(sent.at(-1)).match(/DESCARTOU/g)).toHaveLength(2);
});

test('a Estrutura mudou entre a proposta e o Aplicar: recusa, em vez de mexer no capítulo seguinte', async () => {
    const cap = (t: string) => `<p class="chapter-break-h1" data-title="${t}"></p><h1>${t}</h1><p>texto de ${t}</p>`;
    let book = ['Um', 'Dois', 'Três'].map(cap);
    const { createAiTransactions } = await import('./aiTransaction');
    const history = { saveHtml: async () => 'v.gz', labelHtml: async () => {}, saveCss: async () => 'v.css', record: async () => {} } as never;
    const tx = createAiTransactions({ history, book: { parts: () => book, html: () => book.join(''), commit: (html) => { book = [html]; } } });
    const over = { parts: () => book, apply: (plan: never, request: string) => tx.apply(plan, request, { get: () => '', set: () => {} }) } as Partial<AiWorkspace>;
    const apagar = tool('preview_rules', { rules: [{ select: { tag: ['p'], chapters: [1] }, action: { type: 'addClass', value: 'p-small' } }] });
    const { c } = setup([apagar, text('feito'), apagar, text('feito')], over);
    await c.send('x', null);
    book = book.slice(1); // apagou-se o capítulo "Um": o nº 1 passou a ser "Três"
    const before = book.join('');
    await c.apply();
    expect(book.join('')).toBe(before);
    expect(c.state().error).toContain('Estrutura mudou');
    // sem mudança na Estrutura (só texto escrito entretanto), aplica-se
    await c.send('x', null);
    book = [book[0], book[1].replace('texto de', 'outro texto de')];
    await c.apply();
    expect(c.state().error).toBe('');
    expect(book.join('')).toContain('p-small');
});

test('comprimir imagens: só depois de confirmar; a poupança fica na conversa e o modelo fica a saber', async () => {
    const ran: unknown[] = [];
    let ok = false;
    const { c, saved } = setup([tool('compress_images', { max_width: 1200 }), text('Confirma no botão.'), tool('compress_images'), text('Confirma.'), text('outra')], {
        compressImages: async (o) => { ran.push(o); return ok ? { total: 10, compressed: 8, before: 20e6, after: 5e6, maxWidth: 1200, quality: 82 } : null; },
    });
    await c.send('o livro está pesado', null);
    expect(ran).toEqual([]);
    expect(c.state().pendingCompress).toEqual({ maxWidth: 1200, quality: 82 });
    await c.confirmCompress();
    expect(c.state().error).toContain('Não foi possível comprimir');
    expect(c.state().pendingCompress).not.toBeNull();
    ok = true;
    await c.confirmCompress();
    expect(ran).toHaveLength(2);
    expect(c.state().pendingCompress).toBeNull();
    expect(c.state().lines.at(-1)!.text).toBe('✔ Imagens comprimidas: 8 de 10, de 20.0 MB para 5.0 MB.');
    expect(lastNote(saved())).toContain('COMPRIMIU');
    await c.send('mais', null);
    expect(c.state().pendingCompress).not.toBeNull();
    await c.send('esquece', null); // um pedido novo tira a confirmação
    expect(c.state().pendingCompress).toBeNull();
    expect(ran).toHaveLength(2);
});

test('uma pergunta respondida com proposta: a explicação aparece logo e não se repete ao aplicar', async () => {
    const { c } = setup([tool('preview_rules', { rules: [rule] }), text('No capítulo Um há um parágrafo diferente dos vizinhos.')]);
    await c.send('O que está inconsistente na formatação?', null);
    expect(c.state().proposal).not.toBeNull();
    expect(c.state().lines.at(-1)).toEqual({ role: 'assistant', text: 'No capítulo Um há um parágrafo diferente dos vizinhos.' });
    await c.apply();
    expect(c.state().lines.filter((l) => l.text.includes('diferente dos vizinhos'))).toHaveLength(1);
});

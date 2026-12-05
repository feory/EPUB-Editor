import { test, expect } from 'bun:test';
import '../../../services/indesign/happy-dom'; // DOMParser no bun
import { createConversation } from './conversation';
import { memoryWorkspace } from './testWorkspace';
import type { AgentMessage, ChatResponse } from './aiAgent';
import type { StoredChat } from './chatStore';
import type { AiWorkspace } from './aiWorkspace';
import type { BookRule } from '../../../utils/book-rules';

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
    expect(c.state().lines.map((l) => l.role)).toEqual(['user', 'assistant']);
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

test('cada pedido leva o resumo do livro (sem o passo do survey_book), mas o histórico guarda só o pedido', async () => {
    const { c, sent, saved } = setup([text('um'), text('dois')]);
    await c.send('primeiro', null);
    await c.send('segundo', null);
    const last = String(sent[1].at(-1)!.content);
    expect(last).toContain('[Resumo do livro agora');
    expect(last).toContain('"chapters"');
    expect(last.endsWith('segundo')).toBe(true);
    expect(saved().history.map((m) => String(m.content))).toEqual(['primeiro', 'um', 'segundo', 'dois']);
});

test('aplicar: confirmação na conversa e Reverter abre o Confirmar dessa alteração', async () => {
    const change = { id: 'c1', at: '2026-12-05T10:00:00Z', by: 'eu', request: 'x', lines: [], htmlFile: 'content_1.html' };
    const { c } = setup(proposing(), {
        apply: async () => ({ status: 'applied', snapshots: { htmlFile: 'content_1.html' } }),
        changes: async () => [{ ...change, id: 'outra', htmlFile: 'content_0.html' }, change],
    });
    await c.send('x', null);
    await c.apply();
    expect(c.state().lines.at(-1)!.text).toBe('✔ Aplicado: 1 bloco em 1 capítulo.');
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

import { test, expect, spyOn, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { runGrammarCheck } from './grammarCheck';
import { hashString } from './editorDom';

// As marcas só se desenham depois de `setProgress(false)`: a última lista tem de ter chegado antes, mesmo se um lote falhar.
test('se um lote falhar, o que já se encontrou chega como lista final antes de acabar', async () => {
    const body = new Window().document.createElement('div') as unknown as HTMLElement;
    body.innerHTML = '<p>já visto</p><p>por ver</p>';
    const log: string[] = [];
    const spies = [spyOn(globalThis, 'fetch').mockImplementation((async () => { throw new Error('rede'); }) as never), spyOn(console, 'error').mockImplementation(() => {})];
    const before = globalThis.alert;
    globalThis.alert = mock(() => {});
    await runGrammarCheck(body, { [hashString('já visto')]: [{ message: 'm' }] }, (m) => log.push(`lista:${m.length}`), (on) => log.push(`progresso:${on}`));
    globalThis.alert = before;
    spies.forEach((s) => s.mockRestore());
    expect(log).toEqual(['progresso:true', 'lista:1', 'progresso:false']);
});

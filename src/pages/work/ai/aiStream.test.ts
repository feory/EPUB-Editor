import { test, expect } from 'bun:test';
import { parseSse, finishStream } from './aiStream';

const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

test('junta os pedaços de texto e ignora o evento incompleto e os comentários', () => {
    const raw = `: ok\n\n${ev('text', { text: 'Ol' })}${ev('text', { text: 'á' })}event: text\ndata: {"text":"x`;
    expect(parseSse(raw)).toEqual({ text: 'Olá', done: null, error: null });
});

test('done devolve a resposta completa; error e ligação cortada lançam', () => {
    const answer = { content: [{ type: 'text', text: 'Olá' }], stop_reason: 'end_turn' };
    expect(finishStream(`${ev('text', { text: 'Olá' })}${ev('done', answer)}`)).toEqual(answer);
    expect(() => finishStream(ev('error', { error: 'IA ocupada' }))).toThrow('IA ocupada');
    expect(() => finishStream(ev('text', { text: 'Ol' }))).toThrow('interrompida');
});

import { test, expect } from 'bun:test';
import { shareInflight, memoBySignature } from './shareInflight';

test('chamadas simultâneas com a mesma chave partilham a corrida; chaves diferentes e chamadas depois de acabar correm de novo', async () => {
    let runs = 0;
    const slow = shareInflight(async (k: string) => { const n = ++runs; await new Promise((r) => setTimeout(r, 10)); return `${k}${n}`; });
    const [a, b, c] = await Promise.all([slow('x'), slow('x'), slow('y')]);
    expect([a, b, c, runs]).toEqual(['x1', 'x1', 'y2', 2]);
    expect(await slow('x')).toBe('x3'); // já acabou: corre outra vez
});

test('uma corrida que falha não fica presa', async () => {
    let n = 0;
    const flaky = shareInflight(async () => { if (n++ === 0) throw new Error('falhou'); return 'ok'; });
    await expect(flaky(1)).rejects.toThrow('falhou');
    expect(await flaky(1)).toBe('ok');
});

test('memoBySignature: repete o resultado enquanto o livro é o mesmo; muda a assinatura, volta a correr; null não se guarda', async () => {
    let book = 'a';
    let runs = 0;
    let result: string | null = 'r';
    const v = memoBySignature(async (k: string) => { runs++; return result && `${k}${runs}`; }, (k) => (k === 'barato' ? null : book));
    expect(await v('epub')).toBe('epub1');
    expect(await v('epub')).toBe('epub1'); // igual: não corre
    expect(await v('barato')).toBe('barato2');
    expect(await v('barato')).toBe('barato3'); // sem assinatura: corre sempre
    book = 'b';
    expect(await v('epub')).toBe('epub4'); // o livro mudou
    book = 'c';
    result = null;
    expect(await v('epub')).toBeNull();
    result = 'r';
    expect(await v('epub')).toBe('epub6'); // a falha não ficou guardada
});

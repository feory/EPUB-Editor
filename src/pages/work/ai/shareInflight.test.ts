import { test, expect } from 'bun:test';
import { shareInflight } from './shareInflight';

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

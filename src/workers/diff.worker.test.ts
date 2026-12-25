import { test, expect } from 'bun:test';
import { diffParagraphs } from './diff.worker';
import { bandedOps } from './lcs-banded';

test('mesmo texto, formatação diferente → item "format" (não "equal")', () => {
    const items = diffParagraphs(['A', 'B'], ['A', 'B'], ['p', 'p.p-indent-v2'], ['p', 'p']);
    expect(items.map(i => i.type)).toEqual(['equal', 'format']);
    expect(items[1]).toMatchObject({ editorIndex: 1, editorFormat: 'p.p-indent-v2', refFormat: 'p' });
});

test('sem formatos (comparação com ficheiro) o diff é só de texto', () => {
    expect(diffParagraphs(['A'], ['A']).map(i => i.type)).toEqual(['equal']);
});

/** A LCS clássica (tabela inteira), com o mesmo desempate: a referência para a versão compacta. */
function plainOps(a: string[], b: string[]): number[] {
    const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const out: number[] = [];
    let i = a.length, j = b.length;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) { out.push(0); i--; j--; }
        else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) { out.push(1); j--; }
        else { out.push(2); i--; }
    }
    return out.reverse();
}

test('bandedOps dá exatamente o mesmo que a LCS clássica', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let t = 0; t < 1500; t++) {
        const word = () => String.fromCharCode(97 + rnd(1 + rnd(6)));
        const a = Array.from({ length: rnd(14) }, word), b = rnd(3) ? Array.from({ length: rnd(14) }, word) : a.flatMap(x => (rnd(5) ? [x] : [word(), x]));
        expect(bandedOps(a, b)).toEqual(plainOps(a, b));
    }
});

test('comparar um livro com um texto muito diferente não ocupa centenas de MB', () => {
    const real = { Int32Array, Uint8Array };
    let bytes = 0;
    const counted = <T extends new (n: number) => { byteLength: number }>(Base: T) => new Proxy(Base, { construct: (target, args) => { const made = new target(args[0]); bytes += made.byteLength; return made; } });
    Object.assign(globalThis, { Int32Array: counted(Int32Array), Uint8Array: counted(Uint8Array) });
    try { bandedOps(Array.from({ length: 3000 }, (_, i) => `a${i}`), Array.from({ length: 4000 }, (_, i) => `b${i}`)); }
    finally { Object.assign(globalThis, real); }
    expect(bytes).toBeLessThan(5e6); // com a tabela inteira de 32 bits: 96 MB
});

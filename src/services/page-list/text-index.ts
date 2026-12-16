// Índice de fragmentos de um texto grande: `indexOf`/`includes` sem varrer o texto todo a cada pergunta.
// Guarda, por hash dos K chars de cada posição, as posições (crescentes); uma pergunta vê só os candidatos do seu 1.º fragmento.
// Resultado igual ao de String.prototype.indexOf. Perguntas mais curtas que K usam o indexOf nativo.
const K = 12;
const BASE = 31;
const TOP = (() => { let p = 1; for (let i = 1; i < K; i++) p = Math.imul(p, BASE); return p; })(); // BASE^(K-1)

function hashAt(s: string, from: number): number {
    let h = 0;
    for (let i = 0; i < K; i++) h = (Math.imul(h, BASE) + s.charCodeAt(from + i)) | 0;
    return h;
}

export class TextIndex {
    private readonly start: Int32Array;
    private readonly pos: Int32Array;
    private readonly mask: number;
    private readonly text: string;

    constructor(text: string) {
        this.text = text;
        const n = Math.max(0, text.length - K + 1);
        let size = 1024;
        while (size < n * 2 && size < 1 << 24) size <<= 1;
        this.mask = size - 1;
        const hashes = new Int32Array(n);
        if (n) {
            let h = hashAt(text, 0);
            hashes[0] = h;
            for (let p = 1; p < n; p++) {
                h = (Math.imul(h - Math.imul(text.charCodeAt(p - 1), TOP) | 0, BASE) + text.charCodeAt(p + K - 1)) | 0;
                hashes[p] = h;
            }
        }
        this.start = new Int32Array(size + 1);
        for (let p = 0; p < n; p++) this.start[(hashes[p] & this.mask) + 1]++;
        for (let b = 0; b < size; b++) this.start[b + 1] += this.start[b];
        const fill = this.start.slice(0, size);
        this.pos = new Int32Array(n);
        for (let p = 0; p < n; p++) this.pos[fill[hashes[p] & this.mask]++] = p;
    }

    indexOf(q: string): number {
        if (q.length < K) return this.text.indexOf(q);
        const b = hashAt(q, 0) & this.mask;
        for (let i = this.start[b], end = this.start[b + 1]; i < end; i++) {
            if (this.text.startsWith(q, this.pos[i])) return this.pos[i];
        }
        return -1;
    }

    /** Se `q` aparece exatamente uma vez (curtas: indexOf nativo). */
    once(q: string): boolean {
        const first = this.indexOf(q);
        return first >= 0 && this.text.indexOf(q, first + 1) < 0;
    }

    includes(q: string): boolean { return this.indexOf(q) >= 0; }
}

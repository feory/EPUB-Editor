// LCS com a MESMA saída que lcsDP+backtrack de diff.worker.ts, mas em O((m+n)·D) em vez de O(m·n):
// 1) D = nº de inserções+remoções (Myers, com prefixo/sufixo comuns cortados); 2) tabela só na banda |i-j| <= D+2.
// Todas as células perto do caminho óptimo têm distância <= D+2, logo ficam exactas na banda e o desempate é o mesmo.
export function editDistance<T>(a: T[], b: T[]): number {
  let p = 0; const m0 = a.length, n0 = b.length;
  while (p < m0 && p < n0 && a[p] === b[p]) p++;
  let s = 0;
  while (s < m0 - p && s < n0 - p && a[m0 - 1 - s] === b[n0 - 1 - s]) s++;
  const N = m0 - p - s, M = n0 - p - s;
  if (N === 0) return M; if (M === 0) return N;
  const max = N + M, off = max + 1, V = new Int32Array(2 * max + 3);
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && a[p + x] === b[p + y]) { x++; y++; }
      V[off + k] = x;
      if (x >= N && y >= M) return d;
    }
  }
  return max;
}

export function bandedOps<T>(a: T[], b: T[]): number[] {
  const m = a.length, n = b.length;
  const B = Math.min(editDistance(a, b) + 2, Math.max(m, n)), W = 2 * B + 1;
  const dp = new Int32Array((m + 1) * W).fill(-1);
  const at = (i: number, j: number) => { const c = j - i + B; return c < 0 || c >= W || j < 0 || j > n ? -1 : dp[i * W + c]; };
  for (let j = 0; j <= Math.min(n, B); j++) dp[j + B] = 0;
  for (let i = 1; i <= m; i++) {
    const lo = Math.max(0, i - B), hi = Math.min(n, i + B), ai = a[i - 1];
    if (lo === 0) dp[i * W + (0 - i + B)] = 0;
    for (let j = Math.max(1, lo); j <= hi; j++) {
      const c = j - i + B, r = i * W + c;
      dp[r] = ai === b[j - 1] ? dp[r - W] + 1 : Math.max(c + 1 < W ? dp[r - W + 1] : -1, c > 0 ? dp[r - 1] : -1);
    }
  }
  const out: number[] = []; let i = m, j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) { out.push(0); i--; j--; }
    else if (j > 0 && (i === 0 || at(i, j - 1) >= at(i - 1, j))) { out.push(1); j--; }
    else { out.push(2); i--; }
  }
  return out.reverse();
}

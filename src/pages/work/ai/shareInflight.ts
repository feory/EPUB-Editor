/** Chamadas iguais (mesma chave) enquanto uma está em curso partilham-na em vez de correr outra; acabada, a seguinte volta a correr. */
export function shareInflight<K, V>(run: (key: K) => Promise<V>): (key: K) => Promise<V> {
    const running = new Map<K, Promise<V>>();
    return (key) => {
        const shared = running.get(key);
        if (shared) return shared;
        const p = run(key).finally(() => running.delete(key));
        running.set(key, p);
        return p;
    };
}

/**
 * Guarda o último resultado de cada chave enquanto `signature(key)` não mudar (o livro igual = a mesma resposta). `signature` devolve
 * null para o que não se guarda (chaves baratas). Só se guardam resultados que não sejam null (null = falhou: tenta-se de novo).
 */
export function memoBySignature<K, V>(run: (key: K) => Promise<V | null>, signature: (key: K) => string | null): (key: K) => Promise<V | null> {
    const last = new Map<K, { sig: string; value: V }>();
    return async (key) => {
        const sig = signature(key);
        const hit = last.get(key);
        if (sig !== null && hit?.sig === sig) return hit.value;
        const value = await run(key);
        if (sig !== null && value !== null) last.set(key, { sig, value });
        return value;
    };
}

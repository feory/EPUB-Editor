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

/**
 * "Onde estou no livro" → "que página do PDF abrir".
 * O editor tem marcadores de page-list (`span.pagebreak[data-page]`); o PDF tem páginas físicas
 * ligadas aos folios por `folioMap` (folio → índice físico). Os dois podem não coincidir
 * exatamente (folio sem âncora, capítulo sem marcadores), por isso escolhe-se o mais próximo.
 */

/** Folio do marcador em vigor em `refTop`: o último que já começou (top <= refTop); se a posição
 *  está antes do primeiro marcador, o primeiro (o mais próximo). `markers` em ordem do documento. */
export function pickFolio(markers: { page: number; top: number }[], refTop: number): number | null {
    if (markers.length === 0) return null;
    let current = markers[0].page;
    for (const m of markers) {
        if (m.top <= refTop) current = m.page;
        else break;
    }
    return current;
}

/** Página física do PDF para um folio: a exata; entre dois folios conhecidos, contando páginas a partir do anterior
 *  (folio sem âncora = página sem número detetado, mas as páginas seguem-se; nunca passa a do folio seguinte);
 *  fora do intervalo, a do folio mais próximo. `undefined` se não há mapa. */
export function nearestPdfPage(folioMap: ReadonlyMap<number, number>, folio: number): number | undefined {
    const exact = folioMap.get(folio);
    if (exact !== undefined) return exact;
    let lo = -Infinity, hi = Infinity;
    for (const f of folioMap.keys()) {
        if (f < folio && f > lo) lo = f;
        else if (f > folio && f < hi) hi = f;
    }
    if (lo !== -Infinity && hi !== Infinity) return Math.min(folioMap.get(lo)! + (folio - lo), folioMap.get(hi)!);
    const edge = lo !== -Infinity ? lo : hi;
    return edge === Infinity ? undefined : folioMap.get(edge);
}

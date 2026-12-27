import type { TinyMCEEditor } from './types';

/**
 * Canal de conteúdo do editor: o ÚNICO caminho por onde o HTML entra no editor (`load`) e sai
 * dele (report para quem guarda o capítulo — useChapterSync).
 *
 * Entrada — `load(html, { undo })` com a política de undo EXPLÍCITA:
 *  - 'reset': carregamento (inicial, troca de capítulo) — o undo não pode trazer outro capítulo.
 *  - 'keep': transformação externa do livro (commitHtml) — reversível com Ctrl+Z.
 * Devolve o HTML tal como ficou no editor (reserializado pelo TinyMCE): é esse que o chamador
 * deve guardar. Conteúdo que o canal já conhece (eco de um report, ou o último load) não
 * volta a ser carregado — quem chama pode chamar load a cada mudança sem medo de ciclos.
 *
 * Carregar não serializa: a base de comparação (`known`) faz-se bloco a bloco quando o browser está parado (`warmUp`).
 * Até lá `known` é null e, na dúvida, reporta-se — nunca se perde uma edição.
 *
 * Saída — o livro serializado só quando a escrita pára (DEFER_MS) nos eventos frequentes;
 * imediato nos raros. `editor.getContent()` custa ~240ms no Documento Completo (1,3 MB), por isso o
 * canal guarda o HTML de cada bloco de topo e um MutationObserver esquece o dos que mudaram: num
 * report só esses (e os novos) são re-serializados (`serializer.serialize`). O TinyMCE separa os blocos
 * de topo com '\n', por isso juntá-los assim === `getContent()` (verificado num livro de 2807 blocos).
 * Guarda-se por ELEMENTO e não por linha: uma caixa, lista ou tabela sai em várias linhas. Corpo todo
 * novo (undo, setContent), elementos do próprio TinyMCE no corpo ou dúvida caem no `getContent()`. `flush()`
 * reporta já o que estiver pendente: quem LÊ o conteúdo para gravar/trocar de capítulo chama-o
 * antes. `shouldReport` (realce do diff ativo) suspende os reports — o que muda nesse tempo só
 * é reportado na edição seguinte (como o isDiffHighlightingRef de sempre).
 */
export type UndoPolicy = 'reset' | 'keep';

export interface ContentChannel {
    load: (html: string, opts: { undo: UndoPolicy }) => string;
    flush: () => void;
}

export interface ContentChannelOptions {
    onReport: (html: string) => void;
    shouldReport?: () => boolean;
    // Limpeza do corpo depois de cada setContent (carregar, colar, inserir); devolve se mudou.
    // Num carregamento, se mudou, o canal reporta o HTML já limpo (o eco não recarrega).
    normalize?: () => boolean;
    deferMs?: number;
    // Compara cada report incremental com o getContent() completo (só para diagnóstico: custa o
    // que o incremental poupa). Se divergir, regista o erro e usa o completo.
    verify?: boolean;
}

const DEFERRED_EVENTS = 'input change compositionend CommentChange';
const IMMEDIATE_EVENTS = 'SetContent NewBlock Undo Redo remove';

export function attachContentChannel(editor: TinyMCEEditor, { onReport, shouldReport = () => true, normalize, deferMs = 300, verify = false }: ContentChannelOptions): ContentChannel {
    let known: string | null = null;        // último HTML reportado ou carregado (serializado)
    let lastLoadedRaw: string | null = null; // o último html PASSADO a load (antes de reserializar)
    let loading = false;                     // os eventos do próprio load não são edições
    let normalizedInLoad = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelWarmUp = () => {};

    // --- Serialização incremental (ver cabeçalho) ---
    const rootEl: HTMLElement | null = editor.getBody();
    const canTrack = typeof MutationObserver !== 'undefined' && rootEl?.nodeType === 1;
    let cache = new WeakMap<Element, string>(); // HTML de cada bloco de topo; mexido desde então = sem entrada
    let touched = false; // o conteúdo mudou desde o load (as marcas data-mce-* do editor não contam)
    const note = (records: MutationRecord[]) => {
        for (const r of records) {
            if (r.type !== 'attributes' || (r.target !== rootEl && !r.attributeName?.startsWith('data-mce-'))) touched = true;
            // Bloco que entrou (ou voltou a entrar): fora do corpo ninguém viu o que lhe fizeram.
            if (r.target === rootEl) { r.addedNodes.forEach((n) => cache.delete(n as Element)); continue; }
            let top: Node | null = r.target;
            while (top && top.parentNode !== rootEl) top = top.parentNode;
            if (top) cache.delete(top as Element);
        }
    };
    const observer = canTrack
        ? new MutationObserver(note)
        : null;
    observer?.observe(rootEl as HTMLElement, { childList: true, subtree: true, characterData: true, attributes: true });
    const serializeBlock = (el: Element): string => editor.serializer.serialize(el, { format: 'html', getInner: false });
    // Os blocos do corpo, ou null quando juntá-los não dá o getContent(): texto solto, elementos do TinyMCE
    // (bogus: pegas de tabela, cursor falso) e o bloco único (vazio, o getContent() devolve '').
    const contentBlocks = (): Element[] | null => {
        if (!rootEl || rootEl.childNodes.length !== rootEl.children.length || rootEl.children.length < 2) return null;
        const kids = Array.from(rootEl.children);
        return kids.some((el) => el.hasAttribute('data-mce-bogus')) ? null : kids;
    };
    // Reparte o HTML completo pelos blocos. Parágrafo/título = uma linha; os outros serializam-se para saber
    // quantas linhas ocupam. Se algo não bater, não se guarda nada (o próximo report volta ao completo).
    const fillCache = (html: string) => {
        cache = new WeakMap();
        const kids = contentBlocks();
        if (!kids) return;
        const lines = html.split('\n');
        const next = new WeakMap<Element, string>();
        let at = 0;
        for (const el of kids) {
            const tag = el.nodeName.toLowerCase();
            const line = lines[at] ?? '';
            if (/^(p|h[1-6])$/.test(tag) && line.startsWith(`<${tag}`) && line.endsWith(`</${tag}>`)) {
                next.set(el, line);
                at++;
                continue;
            }
            const block = serializeBlock(el);
            const count = block.split('\n').length;
            if (lines.slice(at, at + count).join('\n') !== block) return;
            next.set(el, block);
            at += count;
        }
        if (at === lines.length) cache = next;
    };
    const serializeAll = (): string => {
        const html: string = editor.getContent();
        if (observer) { observer.takeRecords(); fillCache(html); }
        return html;
    };
    const serialize = (): string => {
        if (!observer) return editor.getContent();
        note(observer.takeRecords());
        const kids = contentBlocks();
        // Bloco a bloco custa o dobro do completo: só compensa com a maioria já guardada.
        if (!kids || kids.filter((el) => !cache.has(el)).length > kids.length / 2) return serializeAll();
        for (const el of kids) if (!cache.has(el)) cache.set(el, serializeBlock(el));
        const parts = kids.map((el) => cache.get(el)!);
        if (parts.includes('')) return serializeAll(); // o completo não deixa linha para um bloco que sai vazio
        const html = parts.join('\n');
        if (verify) {
            const full: string = editor.getContent();
            if (full !== html) { console.error('[contentChannel] report incremental diverge do completo'); return serializeAll(); }
        }
        return html;
    };

    // Depois de um load: guarda o HTML dos blocos em fatias, nos tempos mortos, e no fim a base de comparação. Se entretanto
    // o conteúdo mudou, `known` fica null e a próxima edição é reportada.
    const warmUp = () => {
        let at = 0;
        const slice = (timeLeft: () => number) => {
            note(observer!.takeRecords());
            const kids = contentBlocks();
            if (!kids) { if (!touched) known = serializeAll(); return; }
            for (; at < kids.length; at++) {
                if (timeLeft() < 4) { schedule(); return; }
                if (!cache.has(kids[at])) cache.set(kids[at], serializeBlock(kids[at]));
            }
            if (!touched) known = serialize();
        };
        // Fatias curtas: quem começa logo a escrever não pode sentir.
        const run = () => { const end = performance.now() + 16; slice(() => end - performance.now()); };
        const schedule = () => {
            if (typeof requestIdleCallback === 'function') {
                const id = requestIdleCallback(run);
                cancelWarmUp = () => cancelIdleCallback(id);
            } else { // Safari
                const id = setTimeout(run, 30);
                cancelWarmUp = () => clearTimeout(id);
            }
        };
        schedule();
    };
    editor.on('remove', () => cancelWarmUp());

    const report = () => {
        clearTimeout(timer); timer = undefined;
        if (loading || !shouldReport()) return;
        cancelWarmUp();
        const html = serialize();
        if (html === (known ?? lastLoadedRaw)) { known = html; return; }
        known = html;
        onReport(html);
    };
    const defer = () => {
        if (loading) return;
        clearTimeout(timer);
        timer = setTimeout(report, deferMs);
    };
    // ANTES do report imediato do SetContent: o report (colar/inserir) já vê o DOM limpo.
    editor.on('SetContent', () => { if (normalize?.() && loading) normalizedInLoad = true; });
    editor.on(DEFERRED_EVENTS, defer);
    editor.on(IMMEDIATE_EVENTS, () => { if (!loading) report(); });

    const load = (html: string, { undo }: { undo: UndoPolicy }): string => {
        if (html === known || html === lastLoadedRaw) return known ?? html;
        cancelWarmUp();
        clearTimeout(timer); timer = undefined; // o pendente é do conteúdo que vai ser substituído
        loading = true;
        normalizedInLoad = false;
        try {
            if (undo === 'reset') {
                editor.setContent(html);
                editor.undoManager.clear();
                editor.undoManager.add();
                editor.setDirty(false);
            } else {
                // dom.setHTML (não setContent): igual ao syncExternalContent de sempre.
                editor.dom.setHTML(editor.getBody(), html);
                editor.undoManager.add();
                editor.dispatch('Change');
                editor.nodeChanged();
            }
        } finally {
            loading = false;
        }
        lastLoadedRaw = html;
        if (observer && undo === 'reset' && !normalizedInLoad) {
            observer.takeRecords();
            cache = new WeakMap();
            touched = false;
            known = null;
            warmUp();
            return html;
        }
        const loaded: string = serializeAll();
        known = loaded;
        // A limpeza mudou o que veio de fora (ex. data-image-id): quem guarda tem de ficar com a
        // versão limpa. Nunca um vazio (o <p><br></p> inicial do TinyMCE não é conteúdo).
        if (normalizedInLoad && loaded.trim() && shouldReport()) onReport(loaded);
        return loaded;
    };

    return { load, flush: () => { if (timer !== undefined) report(); } };
}

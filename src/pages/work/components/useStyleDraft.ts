import { useEffect, useState } from 'react';
import { readCustomStyle, updateCustomStyle } from '../../../utils/book-css';
import { useStyles } from '../../../context/StyleContext';
import type { UserStyleKind } from '../../../utils/user-styles';

/** Como os controlos de um painel leem e escrevem as declarações de um estilo; `rest` = as que não representam (ficam ao guardar). */
export interface StyleCodec<T> {
    read(decls: string): { value: T; rest: string[] };
    write(value: T): string;
}

/**
 * Editar um estilo de utilizador (caracteres, caixa…) num rascunho, com pré-visualização ao vivo: cada alteração aplica-se já ao CSS
 * do editor (temporário, `setTempCss`), e fechar o editor (guardar, cancelar ou desmontar) desfá-la. Guardar escreve o rascunho
 * mais as declarações que os controlos não representam, com o nome novo se mudou.
 */
export function useStyleDraft<T>(kind: Pick<UserStyleKind, 'label' | 'classOf'>, codec: StyleCodec<T>, cls: string, css: string,
    onSave: (body: string, newCls: string) => string | null) {
    const [name, setNameState] = useState(kind.label(cls));
    const [{ value: initial, rest }] = useState(() => codec.read(readCustomStyle(css, cls)));
    const [baseCss] = useState(css); // o CSS do livro sem a pré-visualização
    const [draft, setDraft] = useState<T>(initial);
    const [error, setError] = useState('');
    const { setTempCss } = useStyles();
    const bodyOf = (value: T) => [codec.write(value), ...rest.map((x) => `${x};`)].filter(Boolean).join(' ');
    useEffect(() => {
        const preview = updateCustomStyle(baseCss, cls, bodyOf(draft));
        setTempCss('css' in preview ? preview.css : baseCss);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draft]);
    useEffect(() => () => setTempCss(null), [setTempCss]);

    return {
        name, draft, error,
        setName: (next: string) => { setNameState(next); setError(''); },
        /** Muda o rascunho (pré-visualiza já) e apaga o erro. */
        update: (next: T) => { setDraft(next); setError(''); },
        save() {
            const newCls = name.trim() === kind.label(cls) ? cls : kind.classOf(name);
            if (!newCls) return setError('Dá um nome ao estilo.');
            const err = onSave(bodyOf(draft), newCls);
            if (err) setError(err);
        },
    };
}

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { entryOf } from '../utils/app-entry';

const CHECK_EVERY = 5 * 60 * 1000;

/**
 * Aviso de que o servidor já tem outra versão da app: os ficheiros que este separador ainda não carregou deixaram de existir, e
 * abrir uma janela nova falhava. Quem está a trabalhar escolhe quando recarregar.
 */
export function NewVersionNotice() {
    const [outdated, setOutdated] = useState(false);

    useEffect(() => {
        if (outdated) return;
        const current = document.querySelector('script[type="module"][src]')?.getAttribute('src');
        const check = async () => {
            try {
                const res = await fetch('/index.html', { cache: 'no-store' });
                const latest = res.ok ? entryOf(await res.text()) : null;
                if (current && latest && latest !== current) setOutdated(true);
            } catch { /* sem rede: volta a ver mais tarde */ }
        };
        const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
        const interval = setInterval(check, CHECK_EVERY);
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('vite:preloadError', check); // um ficheiro da app não carregou
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('vite:preloadError', check);
        };
    }, [outdated]);

    if (!outdated) return null;
    return (
        <div role="status" className="fixed bottom-7 left-7 max-w-sm z-[2000] flex items-center gap-4 bg-slate-700 text-white text-sm px-5 py-3 rounded-xl shadow-2xl">
            <span>Há uma versão nova da aplicação. Guarda o trabalho e recarrega a página.</span>
            <button type="button" onClick={() => window.location.reload()} className="shrink-0 inline-flex items-center gap-2 bg-white text-slate-700 font-bold px-3 py-1.5 rounded-lg hover:bg-slate-100">
                <RefreshCw size={14} /> Recarregar
            </button>
        </div>
    );
}

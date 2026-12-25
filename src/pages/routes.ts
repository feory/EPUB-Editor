/** O código de cada página, descarregado à parte. */
export const pages = {
    home: () => import('./HomePage').then(m => ({ default: m.HomePage })),
    work: () => import('./WorkPage').then(m => ({ default: m.WorkPage })),
    login: () => import('./LoginPage').then(m => ({ default: m.LoginPage })),
    docs: () => import('./DocsPage').then(m => ({ default: m.DocsPage })),
    painel: () => import('./PainelPage').then(m => ({ default: m.PainelPage })),
};

/** A página de um endereço (as rotas estão em App.tsx). */
export function pageAt(pathname: string): keyof typeof pages | undefined {
    if (pathname.startsWith('/work/')) return 'work';
    return ({ '/': 'home', '/login': 'login', '/documentacao': 'docs', '/painel': 'painel' } as const)[pathname];
}

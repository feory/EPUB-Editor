import type { TinyMCEEditor } from './types';

// Ícones SVG custom para os botões do mini-menu/toolbar (substituem labels de texto).
// 24x24, currentColor — letras via <text>, estruturas via <path>.
export function registerEditorIcons(editor: TinyMCEEditor) {
    const txtIcon = (label: string, size = 11) =>
        `<svg width="24" height="24" viewBox="0 0 24 24"><text x="12" y="17" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="${size}" fill="currentColor">${label}</text></svg>`;
    ([
        ['ps-default', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M4 5h16v2H4zm0 4h16v2H4zm0 4h16v2H4zm0 4h10v2H4z"/></svg>'],
        ['ps-indent', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M9 5h11v2H9zM4 9h16v2H4zm0 4h16v2H4zm0 4h16v2H4z"/></svg>'],
        ['ps-top', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M3 3h18v2H3z"/><path fill="currentColor" d="M12 7l4 5h-3v4h-2v-4H8z"/><path fill="currentColor" d="M4 19h16v2H4z"/></svg>'],
        ['ps-small', '<svg width="24" height="24" viewBox="0 0 24 24"><text x="12" y="18" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="14" fill="currentColor">a</text></svg>'],
        ['ps-bold', '<svg width="24" height="24" viewBox="0 0 24 24"><text x="12" y="18" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="16" fill="currentColor">B</text></svg>'],
        ['ps-quote', '<svg width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="4" width="3" height="16" rx="1.5" fill="currentColor"/><path fill="currentColor" d="M9 7h11v2H9zm0 4h11v2H9zm0 4h8v2H9z"/></svg>'],
        ['ps-uppercase', txtIcon('AA', 11)],
        ['ps-imginline', '<svg width="24" height="24" viewBox="0 0 24 24"><rect x="3" y="9" width="6" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M11 8h10v2H11zm0 6h10v2H11z"/></svg>'],
        ['ps-imgvoffset', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3v7m0 0l-3-3m3 3l3-3M12 21v-7m0 0l-3 3m3-3l3 3"/></svg>'],
        ['ps-h1', txtIcon('H1')],
        ['ps-h2', txtIcon('H2')],
        ['ps-h3', txtIcon('H3')],
        ['ps-smalltext', '<svg width="24" height="24" viewBox="0 0 24 24"><text x="6" y="18" font-family="serif" font-weight="bold" font-size="15" fill="currentColor">A</text><text x="15" y="18" font-family="serif" font-weight="bold" font-size="9" fill="currentColor">a</text></svg>'],
        ['ps-smallcaps', '<svg width="24" height="24" viewBox="0 0 24 24"><text x="12" y="17" text-anchor="middle" font-family="serif" font-weight="bold" font-size="13" fill="currentColor">A<tspan font-size="9">A</tspan></text></svg>'],
        ['ps-box', '<svg width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" fill="none" stroke="currentColor" stroke-width="2"/></svg>'],
        ['ps-union', '<svg width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>'],
        ['ps-htmledit', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 8l-4 4 4 4m6-8l4 4-4 4"/></svg>'],
        ['ps-pin', '<svg width="24" height="24" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 17v5M9 3h6l-1 7 3 3v2H7v-2l3-3z"/></svg>'],
        // "PDF" desenhado a traço (o TinyMCE não tem ícone de PDF; texto em SVG dependia do tipo de letra).
        // O fill vai no <g>: a skin pinta o <svg> por CSS e o desenho ficava um bloco cheio.
        ['ps-pdf', '<svg width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="4" width="21" height="16" rx="3"/><path d="M5 15.5v-7h1.4a1.9 1.9 0 0 1 0 3.8H5 M10.3 8.5h.9a2.8 3.5 0 0 1 0 7h-.9z M16.6 15.5v-7h2.9 M16.6 12h2.3"/></g></svg>'],
        ['ps-vdots', '<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg>'],
        // Substitui o ícone nativo do forecolor ("A" com barra) por uma esfera: a classe
        // "tox-icon-text-color__color" é a mesma que o TinyMCE core repinta via setIconFill
        // quando muda/aplica a cor — manter o nome exato para a lógica nativa continuar a funcionar.
        ['text-color', '<svg width="24" height="24" viewBox="0 0 24 24">' +
            '<rect class="tox-icon-text-color__color" x="5" y="5" width="14" height="14" rx="7" fill="#000000"/>' +
            '<rect x="5" y="5" width="14" height="14" rx="7" fill="none" stroke="currentColor" stroke-opacity=".25"/>' +
            '<ellipse cx="9" cy="9" rx="2.4" ry="1.6" fill="#fff" opacity=".35" transform="rotate(-35 9 9)"/>' +
            '</svg>'],
    ] as const).forEach(([name, svg]) => editor.ui.registry.addIcon(name, svg));
}

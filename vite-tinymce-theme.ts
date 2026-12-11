import type { Plugin } from 'vite';

// O tema oxide do TinyMCE tem o azul escrito em centenas de regras: troca-se pelo cinzento do tema (slate) ao carregar o skin.
const SLATE: Record<string, string> = {
  '#006ce7': '#334155', '#086be6': '#334155', '#0080ff': '#334155', '#4099ff': '#334155', '#2a64a6': '#334155',
  '#0060ce': '#1e293b', '#144782': '#1e293b', '#163355': '#1e293b',
  '#0054b4': '#0f172a', '#00489b': '#0f172a', '#003c81': '#0f172a', '#0b1a2c': '#0f172a', '#071729': '#020617',
  '#77b1f2': '#94a3b8', '#7daee4': '#94a3b8', '#8ebef4': '#94a3b8', '#93bbe9': '#94a3b8',
  '#a6ccf7': '#cbd5e1', '#a8c8ed': '#cbd5e1', '#b4d7ff': '#cbd5e1', '#c1dbf9': '#cbd5e1',
  '#cce2fa': '#e2e8f0', '#d6e7fb': '#e2e8f0', '#d9edf7': '#f1f5f9',
};
const BLUE = new RegExp(Object.keys(SLATE).join('|'), 'gi');

export const toSlate = (css: string) => css.replace(BLUE, (c) => SLATE[c.toLowerCase()]).replace(/rgba\(0,\s*108,\s*231/g, 'rgba(51, 65, 85')
  .replace(/rgba\(180,\s*215,\s*255/g, 'rgba(203, 213, 225');

export const tinymceTheme = (): Plugin => ({
  name: 'tinymce-theme',
  enforce: 'pre',
  transform: (code, id) => (/tinymce\/skins\/ui\/oxide\/(skin|content)\.css/.test(id) ? toSlate(code) : null),
});

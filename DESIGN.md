---
name: EPUB Platform (Almedina)
description: A mesa de revisão. Cromado cinzento e silencioso à volta das páginas do livro.
colors:
  ink: "#0a0a0a"
  ink-hover: "#262626"
  paper: "#ffffff"
  desk: "#f8fafc"
  text: "#0f172a"
  text-muted: "#64748b"
  rule: "#e2e8f0"
  slate-100: "#f1f5f9"
  slate-400: "#94a3b8"
  slate-600: "#475569"
  slate-700: "#334155"
  slate-800: "#1e293b"
  block-ring: "#dbe2ea"
  danger: "oklch(58.6% 0.253 17.585)"
  danger-soft: "oklch(94.1% 0.03 12.58)"
  warning: "#f59e0b"
  success: "#10b981"
typography:
  headline:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
  title:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
  body:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
  label:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    letterSpacing: "0.05em"
  micro:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
  small:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.slate-700}"
    textColor: "{colors.paper}"
    typography: "{typography.control}"
    rounded: "{rounded.lg}"
    padding: "10px 16px"
  button-primary-hover:
    backgroundColor: "{colors.slate-800}"
  button-secondary:
    backgroundColor: "{colors.slate-100}"
    textColor: "{colors.slate-600}"
    typography: "{typography.control}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.rule}"
  button-icon:
    textColor: "{colors.text-muted}"
    rounded: "{rounded.lg}"
    size: "36px"
  button-icon-active:
    backgroundColor: "{colors.slate-700}"
    textColor: "{colors.paper}"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 8px"
    height: "36px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.xl}"
  modal:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.2xl}"
    padding: "24px"
---

# Design System: EPUB Platform (Almedina)

## Overview

**Creative North Star: "A mesa de revisão"**

Uma mesa limpa e sossegada onde só as páginas do livro têm carácter. O cromado da aplicação é branco sobre um cinzento ardósia muito claro, com linhas finas a separar e quase nenhuma cor. Quem revê um livro passa horas aqui: a interface tem de ficar em segundo plano e ser previsível.

As ferramentas estão ao alcance em barras, painéis laterais e menus junto ao bloco, e escondem-se quando não servem (a barra do editor só aparece com o rato ou o foco; o botão «+» e a pega só no bloco ativo). O texto do livro é o único sítio com tipografia própria, que pertence ao livro e não a este sistema.

**Key Characteristics:**
- Neutros ardósia; cor só quando indica um estado.
- Densidade de ferramenta: texto de 12 e 14px, controlos de 36px.
- Superfícies planas delimitadas por linhas de 1px; sombra para o que flutua.
- Transições curtas (150 a 300ms).

## Colors

Paleta de neutros frios; o peso vem do cinzento ardósia escuro, não de um tom de marca.

### Primary
- **Ardósia de ação** (`slate-700`, hover `slate-800`): o botão principal e o estado ativo dos painéis laterais.
- **Tinta** (`ink`): foco dos campos (borda, com anel a 20%) e separador ativo.

### Neutral
- **Papel** (`paper`): cartões, modais, barras, menus.
- **Mesa** (`desk`): fundo da aplicação.
- **Texto** (`text`) e **Texto secundário** (`text-muted`): conteúdo e rótulos, metadados, ícones em repouso.
- **Filete** (`rule`): bordas, divisores, hover dos botões secundários, seleção de texto.
- **Cinza de repouso** (`slate-100`): botões secundários, hover de itens de menu.
- **Anel de bloco** (`block-ring`): o bloco ativo no editor.

### Estado
- **Vermelho** (`danger`, fundo `danger-soft`): erros e ações destrutivas.
- **Âmbar** (`warning`): comentários e alterações por rever.
- **Verde** (`success`): adições na comparação.

### Named Rules

**A regra da cor com função.** A cor só aparece para dizer um estado: erro, aviso, alteração, comentário. Nunca decora.

**A regra sem azul.** O azul de origem do TinyMCE é trocado por ardósia no carregamento do tema (`vite-tinymce-theme.ts`). Nada o reintroduz.

## Typography

**Body Font:** Inter (com `system-ui, -apple-system, sans-serif`). A aplicação não carrega a Inter: sem ela instalada, vê-se a fonte do sistema.

Uma só família, sem contraste tipográfico no cromado; a hierarquia faz-se por tamanho e peso.

### Hierarchy
- **Headline** (700, 24px): ecrã de entrada e estados vazios.
- **Title** (700, 20px): título de modal e nome da aplicação.
- **Body** (400, 14px, 1.5): texto da interface e campos.
- **Control** (600, 14px): botões e separadores.
- **Label** (700, 12px, maiúsculas, espaçado): rótulos de campo e de secção.
- **Small** (400, 12px): itens de menu, metadados, contadores.
- **Micro** (11px): etiquetas e metadados muito densos. É o mínimo; nada abaixo.

Texto informativo e botões só de ícone usam `slate-500` ou mais escuro (4,5:1). `slate-400` fica para ícones que acompanham um rótulo.

As fontes do editor (Crimson Text, Lora, EB Garamond, Source Serif 4) são do livro e nunca do cromado.

## Layout

Página inicial: coluna central até 1280px (`max-w-7xl`), 24px nas margens laterais, 40px em cima. Editor: até 1800px, com calha de painéis laterais fixa ao scroll e painéis redimensionáveis. Ritmo em múltiplos de 4px; 8 e 12px entre controlos, 24px dentro de modais. Altura dos controlos: 36px (32px compacto, 40px no cabeçalho). Pensado para ecrã de secretária; os pontos de quebra são os do Tailwind e usam-se pouco.

## Elevation & Depth

Plano em repouso. A profundidade vem do contraste papel/mesa e de linhas de 1px; a sombra assinala o que está por cima.

### Shadow Vocabulary
- **Repouso** (`shadow-sm`, `0 1px 2px 0 rgb(0 0 0 / 0.05)`): barras, cartões, calha.
- **Menu** (`shadow-md` a `shadow-xl`): menus, listas suspensas, botões flutuantes.
- **Modal** (`shadow-2xl`, com véu `rgb(0 0 0 / 0.6)` e desfoque leve): diálogos.
- **Anel de bloco** (`0 0 0 3px #fff, 0 0 0 4px #dbe2ea`): bloco ativo no editor.

## Shapes

Cantos suaves, maiores quanto maior o contentor: 8px nos controlos, 12px em cartões, menus e botões de modal, 16px em modais e na moldura do editor. Pílulas (`full`) só em contadores, etiquetas e botões flutuantes. Bordas sempre de 1px.

## Components

Discretos e compactos. Ícones Lucide, 14 a 20px.

### Buttons
- **Primary:** ardósia escura, texto branco, 8px. Um por diálogo ou ecrã, para a ação principal. Hover `slate-800`; desativado a 50% de opacidade, com cursor de proibido; ocupado mostra um spinner.
- **Secondary:** `slate-100` com texto `slate-600`, hover `rule`. É o botão normal.
- **Danger:** fundo vermelho e texto branco, só na confirmação destrutiva.
- **Icon:** quadrado de 36px sem fundo, hover `slate-100`; ativo em ardósia escura com texto branco. Sempre com `aria-label` ou `title`.

### Chips
Contadores em pílula de 12px bold: `slate-100` em repouso, tinta a 10% quando o separador está ativo.

### Cards / Containers
Papel, borda `rule`, 12px de canto, `shadow-sm`.

### Inputs / Fields
Borda `rule`, 8px (12px nos formulários de modal), 36px de altura. Foco: borda `ink` e anel a 20%. Selects dos painéis com seta própria (`.select-chevron`). Rótulo por cima.

### Navigation
Cabeçalho branco fixo com borda inferior. Separadores com sublinhado de 2px em `ink` no ativo. No editor, calha vertical de botões-ícone.

### Modais
Véu escuro, painel branco de 16px, cabeçalho com título à esquerda e fechar (`ModalCloseButton`) à direita, corpo com scroll.

### Menus do editor (assinatura)
Mini-menu de bloco, botão «+», pega de mover e menu «/»: brancos, encostados à borda do bloco, sem seta. Só há um aberto de cada vez.

## Do's and Don'ts

### Do:
- **Do** usar um só botão `slate-700` por diálogo ou ecrã; o resto em `slate-100`.
- **Do** delimitar com 1px `rule` antes de recorrer a sombra.
- **Do** dar a cada botão só com ícone um nome acessível.
- **Do** manter as transições entre 150 e 300ms e respeitar `prefers-reduced-motion`.
- **Do** escrever a interface em português europeu.
- **Do** cumprir WCAG 2.2 AA (ver `PRODUCT.md`); `slate-400` não serve para texto.

### Don't:
- **Don't** introduzir azul como cor de destaque.
- **Don't** usar cor decorativa.
- **Don't** usar gradientes, texto em gradiente nem sombras coloridas.
- **Don't** criar animações longas ou de efeito.
- **Don't** aplicar as fontes do livro ao cromado.

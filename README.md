# EPUB Platform

Plataforma de edição de ebooks: importação (PDF, DOCX, HTML, IDML, EPUB), edição em rich-text com TinyMCE, gestão de capítulos, notas de rodapé, page-list, galeria de imagens, validação (ACE/EPUBCheck), assistente de IA e exportação para EPUB3.

## Funcionalidades

- **Importação**: PDF (texto), Word/DOCX (via Mammoth, com mapeamento de estilos), IDML (InDesign — figuras, notas, capitulares, colunas), HTML, EPUB da plataforma antiga (com mapeamento de classes) e EPUB exportado do InDesign (limpo e adaptado aos estilos do editor).
- **Página inicial**: livros em curso e concluídos, em tabela ou grelha de capas, com pesquisa, filtros, partilha entre utilizadores e reciclagem.
- **Editor**: rich-text sobre TinyMCE — capítulos por marcador (não por heading cru), notas de rodapé, capitulares, divisórias, versaletes, citações, caixas com borda, edição de HTML inline por bloco, atalhos de teclado, menu "/" estilo Notion.
- **Índice**: ligação automática das entradas aos capítulos por título; ligação manual (mini-menu do editor) para os casos que o automático não apanha.
- **Page-list**: deteção automática do folio do PDF impresso, alinhamento com o texto do ebook.
- **Galeria de imagens**, corte/substituição, deteção de uso, texto alternativo.
- **Validação**: ACE (acessibilidade), epubcheck, links, notas de rodapé.
- **Assistente de IA (Bruno)**, opcional: propõe alterações ao livro e só as aplica depois de aprovadas, com registo e reversão (exceto reduzir o peso das imagens, que não se reverte); corre validações, sugere texto alternativo e estilos na importação IDML. Usa a OpenRouter: a chave e o modelo definem-se no Painel → IA; sem eles, a interface não mostra nada de IA.
- **Histórico e comparação**: versões do livro, comparação com outro ficheiro ou versão, comentários.
- **Revisão gramatical**: LanguageTool (opcional, local ou remoto).
- **Exportação EPUB3**: semântica (`epub:type`), page-list, footnotes, cores acessíveis.
- **Painel de administração**: utilizadores, uso de disco, sessões ativas, backup para Backblaze B2 (opcional), registo de atividade, saúde do sistema, configuração e consumo da IA.
- **Documentação**: guias de utilização dentro da aplicação, editáveis pelo administrador.

## Stack

Bun · SQLite · React · TinyMCE · Vite

## Requisitos

- [Bun](https://bun.sh)
- (opcional) Docker + Docker Compose, para deployment
- (opcional) [LanguageTool](https://languagetool.org) local, para correção gramatical
- (opcional) [Ghostscript](https://www.ghostscript.com) (`gs`), para figuras EPS no import IDML
- (opcional) Java e [Ace](https://daisy.github.io/ace/) (`npm install -g @daisy/ace`), para as validações EPUBCheck e de acessibilidade fora do Docker

## Setup

```bash
bun install
```

Cria um `.env.local` com:

```bash
# obrigatórias
JWT_SECRET=...
ADMIN_EMAIL=...
ADMIN_PASSWORD=...

# opcionais
PORT=3999                                     # porta do backend
ALLOWED_ORIGIN=http://localhost:5173          # CORS
COOKIE_SECURE=true                            # cookies só em HTTPS (produção)
DEBUG=true                                    # logs verbosos
LANGUAGETOOL_URL=http://localhost:8010        # backend → LanguageTool
VITE_LANGUAGETOOL_URL=http://localhost:8010   # frontend → LanguageTool (dev direto, sem backend)

# backup para Backblaze B2 (sem isto, o separador Backup do Painel fica desativado)
B2_KEY_ID=...
B2_APPLICATION_KEY=...
B2_BUCKET_NAME=...
```

## Desenvolvimento

```bash
bun run dev        # frontend (Vite)
bun run server     # backend (API Bun)
bun run dev:full   # ambos em paralelo
bun run dev:lt     # ambos + LanguageTool local
```

## Testes

```bash
bun test
```

Importadores, exportador, utilitários de edição, componentes e API — sem browser e com a base de dados em memória: nunca tocam nos livros nem no `ebooks.db`.

`bun run ai:eval` avalia o assistente com o modelo a sério (gasta créditos da OpenRouter).

## Build

```bash
bun run build      # tsc + vite build
bun run lint
bun run typecheck
```

## Deployment (Docker)

As imagens são publicadas no GitHub (ghcr.io) a cada release, para `amd64` e `arm64`. No servidor não é preciso o código, só uma pasta com:

| | |
|---|---|
| `docker-compose.yml` | O deste repositório |
| `.env.production` | `JWT_SECRET`, `ADMIN_EMAIL` e `ADMIN_PASSWORD`; opcionais: `COOKIE_SECURE=true` (com HTTPS) e as `B2_*` |
| `data/` | Livros, imagens e capas (criada no primeiro arranque) |
| `db/` | Base de dados `ebooks.db` (criada no primeiro arranque) |

Instalar e atualizar:

```bash
docker compose up -d --pull always
```

- **Endereço**: a aplicação fica na porta `8049`. Com outro domínio, muda o `ALLOWED_ORIGIN` no `docker-compose.yml`.
- **Fixar uma versão ou voltar atrás**: `EPUB_VERSION=0.11.3` à frente do comando, ou num `.env` na mesma pasta.
- **Mudar de servidor**: leva `data/` e `db/` juntas, com os contentores parados, e mantém o `JWT_SECRET` (com outro, as sessões terminam e a chave da IA guardada deixa de se ler).

A partir do código, construindo as imagens na máquina:

```bash
docker compose -f docker-compose-local.yml up -d --build
```

Serviços: `frontend` (nginx, porta `8049`), `backend` (API Bun, porta interna `3999`), `languagetool`.

## Estrutura

```
src/                frontend React
src/pages/work/     editor de capítulos (TinyMCE) e ferramentas
src/pages/          páginas de topo (Home, Painel, Documentação, Work)
src/services/       importadores (PDF/DOCX/IDML/EPUB), EPUB do InDesign, page-list, validação e exportador EPUB
src/utils/          transformações de HTML puras, partilhadas editor/export
server/             API Bun + SQLite
shared/             código comum ao frontend e ao servidor (contrato da IA, regras do InDesign)
.github/workflows/  publicação das imagens Docker a cada release
```

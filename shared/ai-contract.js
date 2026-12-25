// O CONTRATO do assistente de IA que o servidor e o cliente partilham: o que o modelo pode pedir (nomes, enums, limites e
// schemas dos argumentos das ferramentas, e o guia de quando usar cada uma). É só dados (importa só os sítios da app, app-places.js): o servidor (server/routes/ai.js, que o injeta no prompt e nos
// schemas) e o editor (que valida e executa) leem daqui, por isso as duas pontas não podem divergir. O texto em prosa que explica
// tudo o resto ao modelo (o método geral, as regras de ouro) continua à mão em server/routes/ai.js; server/ai-contract.test.js verifica as pontas.
// O Dockerfile copia esta pasta (o servidor corre sem src/).
import { placePath } from './app-places.js';

/** Destinos que a IA pode sugerir para um estilo de parágrafo do IDML (os da modal de importação, sem notas de rodapé). */
export const IDML_STYLE_TARGETS = /** @type {const} */ ([
  'auto', 'h1', 'h2', 'h3', 'p', 'p-indent', 'p-center', 'p-small', 'p-bold', 'p-italic', 'p-bold-italic', 'p-quote', 'p-legendas', 'p-uppercase',
]);

/** Propriedades CSS que um estilo novo/alterado pode ter. */
export const STYLE_PROPS = /** @type {const} */ ([
  'font-size', 'font-weight', 'font-style', 'font-variant', 'line-height', 'letter-spacing',
  'text-align', 'text-indent', 'text-transform', 'color', 'background-color', 'background', 'border-radius',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
  'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border-top', 'border-bottom', 'border-left', 'border-right',
]);

/** Ações e chaves do select do motor de regras (src/utils/book-rules.ts verifica, em compilação, que são todas as do seu tipo). */
export const RULE_ACTION_TYPES = /** @type {const} */ (['addClass', 'removeClass', 'removeStyle', 'unwrap', 'wrap', 'keepTogether', 'retag', 'delete']);
export const RULE_SELECT_KEYS = /** @type {const} */ ([
  'tag', 'hasClass', 'noClass', 'hasStyle', 'startsWith', 'startsCase', 'startsNumber', 'afterHeading', 'afterClass', 'beforeClass', 'notAfterClass',
  'following', 'chapters', 'exceptChapters', 'deep', 'position', 'insideClass', 'shape', 'cellBackground', 'block',
]);

/** Etiquetas que `wrap`/`unwrap` põem ou tiram, e os destinos de `retag`. */
export const FORMAT_TAGS = /** @type {const} */ (['strong', 'b', 'em', 'i', 'u']);
export const RETAG_TARGETS = /** @type {const} */ (['p', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Correções de `fix_styles` e de `typography`; validações de `run_validation` (pela ordem em que `all` as corre). */
export const STYLE_KINDS = /** @type {const} */ (['indent', 'emphasis', 'center', 'small', 'spacing']);
export const TYPOGRAPHY_FIXES = /** @type {const} */ (['quotes', 'dashes', 'ellipsis', 'spaces']);
export const VALIDATION_ORDER = /** @type {const} */ (['footnotes', 'links', 'epub', 'accessibility']);

/** Etiqueta das versões do histórico que a IA cria sozinha (ver aiTransaction.ts): ao contrário das marcadas pelo utilizador, a limpeza apaga-as. */
export const isAiVersionLabel = (/** @type {string | undefined} */ label) => /^Antes de (IA|reverter|repor):/.test(label ?? '');

/** Limites da compressão de imagens (servidor valida, cliente e modelo respeitam). */
export const COMPRESS_LIMITS = {
  maxWidth: { min: 400, max: 6000, default: 1600 },
  quality: { min: 40, max: 95, default: 82 },
};

/** Os parâmetros do preview_rules. */
export const PREVIEW_INPUT_KEYS = /** @type {const} */ (['rules', 'styles', 'style_edits', 'style_deletes', 'operations']);

const none = { type: 'object', properties: {} };
const string = { type: 'string' }, boolean = { type: 'boolean' }, integer = { type: 'integer' };
const oneOf = (/** @type {readonly string[]} */ values) => ({ type: 'string', enum: [...values] });
const list = (/** @type {object} */ items) => ({ type: 'array', items });
/** { propriedade CSS: valor } */
const cssProps = { type: 'object', additionalProperties: string };

// O FORMATO das regras e das operações; o que cada campo faz está em RULES_DOC. Objetos simples, sem um formato por tipo (`anyOf`), que nem
// todos os modelos aceitam. server/ai-contract.test.js compara-o com o que o editor executa.
const RULE = {
  type: 'object',
  properties: {
    select: {
      type: 'object',
      properties: {
        tag: list(string), hasClass: list(string), noClass: list(string), hasStyle: list(string),
        startsWith: string, startsCase: oneOf(['lower', 'upper']), startsNumber: { anyOf: [boolean, oneOf(['.', ')'])] },
        afterHeading: list(oneOf(['h1', 'h2', 'h3'])), afterClass: list(string), beforeClass: list(string), notAfterClass: list(string), following: boolean,
        chapters: list(integer), exceptChapters: list(integer), position: oneOf(['first', 'last', 'notFirst']),
        deep: boolean, insideClass: list(string), shape: oneOf(['1x1', 'grelha']), cellBackground: string,
      },
      required: ['tag'],
    },
    action: {
      type: 'object',
      properties: {
        type: oneOf(RULE_ACTION_TYPES), value: string, props: list(string), tags: list(oneOf(FORMAT_TAGS)), tag: oneOf(FORMAT_TAGS), text: string,
        to: oneOf(RETAG_TARGETS), withNext: boolean,
      },
      required: ['type'],
    },
  },
  required: ['select', 'action'],
};
const OPERATION = {
  type: 'object',
  properties: {
    type: oneOf(['drop_caps', 'link_index', 'fix_links', 'distribute_notes', 'replace_text', 'rename_chapter', 'set_chapter_level', 'hide_chapter', 'fix_page_list',
      'fix_styles', 'fix_figures', 'keep_figures_together', 'typography', 'inline_style_to_class']),
    find: string, replace: string, index: integer, title: string, level: oneOf(['h1', 'h2', 'h3']), hidden: boolean,
    kinds: list(oneOf(STYLE_KINDS)), fixes: list(oneOf(TYPOGRAPHY_FIXES)), style: cssProps, cls: string, scope: list(string),
  },
  required: ['type'],
};

/** O schema dos argumentos de cada ferramenta (as descrições para o modelo ficam em server/routes/ai.js). */
export const TOOL_SCHEMAS = {
  survey_book: none,
  preview_rules: {
    type: 'object',
    properties: {
      rules: { ...list(RULE), description: 'Lista de regras { select, action }; [] se só há estilos ou operações.' },
      styles: { ...list({ type: 'object', properties: { name: string, kind: oneOf(['paragraph', 'char']), props: cssProps }, required: ['name', 'props'] }), description: 'Estilos novos, de parágrafo ou de caracteres (opcional).' },
      style_edits: { ...list({ type: 'object', properties: { cls: string, props: cssProps }, required: ['cls', 'props'] }), description: 'Alterações a estilos existentes { cls, props } (opcional).' },
      style_deletes: { type: 'array', items: { type: 'string' }, description: 'Classes de estilos do utilizador a APAGAR, sem o ponto (opcional). Só os que nada usa.' },
      operations: { ...list(OPERATION), description: 'Operações do editor { type, … } (opcional).' },
    },
    required: ['rules'],
  },
  check_publication: none,
  check_page_list: none,
  check_styles: none,
  check_figures: none,
  check_text: none,
  search_docs: { type: 'object', properties: { query: { type: 'string', description: 'A pergunta ou as palavras-chave do assunto.' } }, required: ['query'] },
  find_text: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'O texto a procurar (2–120 caracteres).' },
      chapters: { type: 'array', items: { type: 'integer' }, description: 'Só estes capítulos (índices do survey_book). Opcional.' },
      limit: { type: 'integer', description: 'Máximo de resultados (até 20). Opcional.' },
    },
    required: ['query'],
  },
  build_report: none,
  compress_images: {
    type: 'object',
    properties: {
      max_width: { type: 'integer', description: `Largura máxima em píxeis (${COMPRESS_LIMITS.maxWidth.min}–${COMPRESS_LIMITS.maxWidth.max}). Por omissão ${COMPRESS_LIMITS.maxWidth.default}.` },
      quality: { type: 'integer', description: `Qualidade JPEG/WebP (${COMPRESS_LIMITS.quality.min}–${COMPRESS_LIMITS.quality.max}). Por omissão ${COMPRESS_LIMITS.quality.default}.` },
    },
  },
  revert_change: {
    type: 'object',
    properties: { id: { type: 'string', description: 'O id da alteração a reverter (ou a repor). Sem id, lista as alterações.' } },
  },
  run_validation: {
    type: 'object',
    properties: { type: { type: 'string', enum: ['accessibility', 'epub', 'footnotes', 'links', 'all'], description: '"accessibility" (ACE, por omissão), "epub" (EPUBCheck), "footnotes", "links" ou "all" (todas, por ordem: notas, links, epub, accessibility).' } },
  },
};

const RULES_DOC = `Lista de regras, aplicadas por ordem (a seguinte vê o resultado da anterior). Cada regra: { select, action }.
select: { tag: string[] (obrigatório, minúsculas, ex. ["p"]), hasClass?: string[] (tem todas), noClass?: string[] (não tem nenhuma), hasStyle?: string[] (o atributo style inline tem todas estas propriedades, ex. ["margin-left"]), startsWith?: string (o texto do bloco começa por isto, 2–120 caracteres: aponta para UM título ou parágrafo concreto, p. ex. o que um relatório de validação cita), startsCase?: "lower"|"upper" (a 1.ª LETRA do texto, sem contar aspas, travessões ou números, é minúscula/maiúscula; "lower" apanha os parágrafos que continuam o anterior, p. ex. a 2.ª parte de uma citação partida: hasClass ["p-quote"] + startsCase "lower"), startsNumber?: true|"."|")" (o texto começa por um número, sem contar espaços; true = qualquer algarismo ("1948 …" incluído); "." = número, com ou sem níveis, + ponto + espaço, só numeração ("1. Introdução", "12. …", "5.2. Entrevista", "1.1.3. …"; não apanha "1.5 milhões" nem "1948 …"); ")" = número + parêntese ("2) …"). É o critério para "parágrafos que começam por um número"/"numerados"),
afterHeading?: ("h1"|"h2"|"h3")[] (o bloco de conteúdo imediatamente anterior é um destes títulos; salta marcadores, âncoras, hr e vazios),
afterClass?: string[] (o bloco de conteúdo imediatamente anterior tem TODAS estas classes, ex. ["p-top","p-bottom","p-bold"]: apanha só o parágrafo a seguir a cada um; salta marcadores, âncoras, hr e vazios; com following:true apanha TODOS os blocos a seguir, até ao próximo bloco com essas classes, um título h1–h3 ou o fim do capítulo: é o que serve para "todos os parágrafos entre blocos X"; usa noClass para deixar de fora os que já têm outro estilo),
beforeClass?: string[] (o inverso de afterClass: o bloco de conteúdo imediatamente SEGUINTE tem TODAS estas classes, ex. o parágrafo que vem antes de uma citação),
notAfterClass?: string[] (a negação de afterClass: o bloco de conteúdo imediatamente anterior NÃO tem TODAS estas classes; salta marcadores, âncoras, hr e vazios. Com hasClass igual dá o PRIMEIRO de cada sequência seguida: hasClass ["p-quote"] + notAfterClass ["p-quote"] = o 1.º parágrafo de cada conjunto de citações; é o que serve para "o primeiro de cada conjunto/bloco seguido"),
following?: boolean (com afterClass ou afterHeading: todos os blocos seguintes, não só o imediato; com afterHeading acaba no próximo título h1–h3, ou seja "todos os parágrafos de cada secção"),
chapters?: number[] , exceptChapters?: number[] (índices do survey), position?: "first"|"last"|"notFirst" (só o primeiro/último irmão: com tag ["li"] e deep:true, o primeiro item de CADA lista; "notFirst" = todos menos o primeiro de cada contentor, ou seja o 2.º e seguintes), deep?: boolean (por omissão só filhos diretos do corpo; não se combina com afterHeading, afterClass nem beforeClass), insideClass?: string[] (com deep:true: o bloco está dentro de um elemento com TODAS estas classes; ["box"] = dentro de uma caixa. "Os parágrafos a partir do segundo dentro das caixas" = { tag: ["p"], deep: true, insideClass: ["box"], position: "notFirst" }), shape?: "1x1"|"grelha" (só com tag ["table"]: "1x1" = tabela de uma só célula, que faz de caixa; a mesma forma do "tables" do survey_book), cellBackground?: string (cor, ex. "#e6e6e6": com tag table, TODAS as células têm este fundo; com td/th, a própria célula. As tabelas costumam estar dentro de caixas/uniões: usa deep:true. "As tabelas de fundo cinzento com uma célula" = { tag: ["table"], deep: true, shape: "1x1", cellBackground: "#e6e6e6" }; "as células cinzentas" = { tag: ["td"], deep: true, cellBackground: "#e6e6e6" }) }.
action: { type: "addClass"|"removeClass", value: string } | { type: "removeStyle", props: string[] } (tira essas propriedades do atributo style inline; o resto do style fica) | { type: "unwrap", tags: ("strong"|"b"|"em"|"i"|"u")[] } (tira essas etiquetas de DENTRO do bloco, deixando o texto: é assim que se tira negrito/itálico/sublinhado que está em <strong>/<b>/<em>/<i>/<u> e não numa classe nem style; usa select.tag do bloco, p. ex. ["p"]. Negrito: ["strong","b"]) | { type: "wrap", tag: "strong"|"b"|"em"|"i"|"u", text?: string } (o inverso de unwrap: põe o conteúdo do bloco em <strong> etc.; com "text" só as ocorrências desse texto (dentro de um mesmo nó de texto, até 200 caracteres). Serve para repor negrito/itálico retirado: sem "text" todo o bloco; se só parte era negrito, usa "text" com essa parte) | { type: "retag", to: "p"|"h2"|"h3"|"h4"|"h5"|"h6" } (para "h2" só a partir de h3–h6; não cria capítulo, é só o nível do título) | { type: "delete" } | { type: "keepTogether", withNext?: boolean } (MANTER JUNTOS NA PAGINAÇÃO, sem quebra de página entre eles — NÃO funde parágrafos: põe os blocos num bloco "União" (div noBreak). Sem "withNext": os blocos selecionados que são seguidos ficam num só grupo (precisa de 2 ou mais seguidos); com "withNext": true cada bloco selecionado fica unido ao bloco a seguir, p. ex. um título + o parágrafo seguinte, ou um parágrafo isolado + o seguinte). Quando o utilizador pede "juntar"/"manter juntos" blocos que NÃO são figuras, é esta ação; para figuras usa a operação keep_figures_together.
Acrescentar p-indent tira p-non-indent e vice-versa. Os blocos do survey_book trazem "inlineStyles" (os style inline mais comuns). Se o aspeto que o utilizador quer mudar vem de um style inline (ex. margin-left, text-indent), REMOVE-o com removeStyle (select com hasStyle) em vez de o sobrepor com uma classe: o inline vence as classes e o resultado ficaria igual.
styles (opcional): [{ name: string, kind?: "paragraph"|"char", props: { [propriedade]: valor } }] cria estilos NOVOS: kind "paragraph" (por omissão) = classe do nome em minúsculas, sem acentos e com hífenes ("Citação longa" → "citacao-longa"); kind "char" = estilo de caracteres, classe "c-nome" (aplica-se a <span class>) que as regras já podem usar. Propriedades permitidas: ${STYLE_PROPS.join(', ')}. Outra propriedade é recusada. Valores simples (ex. "0.9em", "1.5em", "center", "#555"), sem funções nem url(). Falha se o estilo já existir.
style_edits (opcional): [{ cls: string, props: { [propriedade]: valor } }] ALTERA estilos que já existem: os do editor (como p-quote) e os do utilizador (cls sem o ponto, ver allowedClasses) e também os títulos "h1", "h2" e "h3" (cls = "h1"…). Sem regra no livro, os títulos têm por omissão font-size 2em (h1), 1.5em (h2) e 1.17em (h3). Valor "" remove a propriedade. O valor atual de cada estilo está em styleRules do survey_book: usa-o para pedidos relativos (ex. "10% mais pequeno"). Não se desfaz pelo histórico: só propõe edições pedidas pelo utilizador.
style_deletes (opcional): [cls, …] APAGA estilos do utilizador (cls sem o ponto) que NINGUÉM usa: o editor recusa os que estão em uso (e diz quantas vezes), e só vale depois das regras do mesmo pedido, por isso "tira a classe X e apaga o estilo X" cabe num só preview_rules. Só apagas os que o utilizador pediu; os candidatos estão em audit.styleUsage.unused do survey_book. Apagar não se desfaz sozinho, mas o Reverter do registo repõe o CSS de antes.
operations (opcional): operações do editor, executadas por ordem DEPOIS das regras: [{ type: "drop_caps" } (capitular no 1.º parágrafo de cada capítulo), { type: "link_index" } (liga as entradas do Índice aos capítulos), { type: "fix_links" } (corrige o espaçamento dos links que já existem; NÃO cria ligações: os endereços escritos no texto, "http://…", "https://…" e "www.…", já ficam clicáveis sozinhos na exportação do EPUB, porque o editor não guarda ligações; por isso "endereços no texto" não é um problema do livro nem precisa de operação, e só ficam por converter os que têm um espaço ou quebra no meio), { type: "distribute_notes" } (sem campos; quando as notas estão juntas num capítulo "Notas", agrupadas pelo nome de cada capítulo: passa cada grupo para o fim do seu capítulo como notas de rodapé, tudo ou nada; depois valida chamadas e notas e, se estiver tudo certo, apaga o capítulo "Notas", senão mantém-no e diz o que falhou; usa-a quando pedirem para distribuir as notas pelos capítulos), { type: "replace_text", find, replace } (substitui texto em TODO o livro; find 2–200 caracteres, sem < > " & =; replace sem < >), { type: "rename_chapter", index, title }, { type: "set_chapter_level", index, level: "h1"|"h2"|"h3" }, { type: "hide_chapter", index, hidden: true|false } (esconde/mostra o capítulo no Índice do EPUB), { type: "fix_page_list" } (sem campos), { type: "fix_styles", kinds?: [${STYLE_KINDS.map((k) => `"${k}"`).join("|")}] } (sem "kinds" faz todos), { type: "fix_figures" } (sem campos), { type: "keep_figures_together" } (põe cada figura com legenda — imagem(ns) + legenda — num bloco "União" (div noBreak): sem quebra de página entre elas; sem campos; idempotente; usa-a DEPOIS de fix_figures, na mesma proposta se for preciso — o que já está unido deixa de ser movido por fix_figures), { type: "typography", fixes?: [${TYPOGRAPHY_FIXES.map((k) => `"${k}"`).join("|")}] } (tipografia portuguesa em TODO o livro, só em texto: "quotes" aspas retas/curvas → «…»; "dashes" travessão de diálogo no início do parágrafo e " - " → " – "; "ellipsis" "..." → "…"; "spaces" espaços duplicados e antes de pontuação; sem "fixes" faz as quatro; blocos com aspas desemparelhadas ficam como estavam e são contados), { type: "inline_style_to_class", style: { propriedade: valor }, cls: "c-nome", scope?: ["h1"] } (troca os <span style="…"> cujo style é EXATAMENTE esse — ordem/maiúsculas não contam — por <span class="cls">; scope limita a spans dentro dessas tags)]. index = índice do capítulo no survey_book. Fora distribute_notes, não há operações para mover, eliminar ou criar capítulos: diz ao utilizador que o faça no editor de capítulos. O resultado traz "operations" com o que cada uma faria (changed=false: já estava feito).`;

/**
 * UMA entrada por ferramenta do assistente — o que o servidor oferece ao modelo (`description`, `schema`) e o que o painel mostra enquanto
 * ela corre (`step`). A ordem é a do prompt (server/routes/ai.js `TOOLS`). O que a ferramenta FAZ está no cliente (src/pages/work/ai/tools/);
 * o guia de quando a usar é um parágrafo do SYSTEM em server/routes/ai.js. Acrescentar uma ferramenta = uma entrada aqui, o seu módulo no
 * cliente (registado em tools/index.ts) e esse parágrafo; server/ai-contract.test.js falha se alguma destas pontas faltar.
 */
/** Quando usar cada ferramenta e como responder com o que devolve: vai na descrição que o modelo vê (um só sítio por ferramenta). */
const GUIDE = {
  run_validation: `Acessibilidade e validação ("corrige os erros de acessibilidade", "o que falha no ACE?", "valida o EPUB"): chama run_validation (type "all" para "valida tudo"/"corre todas as validações"). Corre-as tu, sem pedires ao utilizador; chama-a outra vez depois de uma correção aplicada se ele quiser confirmar. A interface mostra o resultado em cartão (uma linha por validação e as regras com problemas): NÃO o repitas. Se todas estiverem ok, responde só "Todas as validações passaram."; senão, o veredicto e, por ordem de gravidade, o que fazer em cada problema. Se devolver erro, diz ao utilizador para a correr em ${placePath('ace')}. Com uma só validação sem problemas, responde só "A validação não encontrou problemas.". Propõe correção (preview_rules) só quando uma regra ou um estilo a resolve com segurança: contraste de cor (style_edits na classe que o exemplo mostra, com cor que cumpra 4.5:1 sobre o fundo — vê styleRules), ou classes/estilos inline identificáveis no exemplo. Imagens sem alt: manda o utilizador para ${placePath('alt')}. Ordem dos cabeçalhos (heading-order): o exemplo do relatório traz o título; propõe retag com select { tag: [a tag atual], startsWith: o texto do título } e to = o nível a seguir ao título anterior (h1 → h2; os níveis descem um de cada vez). Metadados, links sem texto e estrutura: diz onde está o problema e como o utilizador o corrige; não propões nada. Em CADA problema do ACE diz o que fazer, em passos concretos na app (onde clica, ou o que te pede); se a descrição da regra já o diz, repete-o. Nunca mandes editar o content.opf nem outros ficheiros do EPUB: a app gera-os na exportação. Responde por ordem de gravidade, com a regra e quantos casos.`,
  check_publication: `Lista de verificação ("o livro está pronto?", "posso exportar?", "falta alguma coisa antes de publicar?"): chama check_publication. A interface mostra a lista (um cartão com os itens e os botões para resolver) por baixo da tua resposta: NÃO a repitas. Responde com UMA frase curta: o veredicto e o que mais pesa (o que falta ou avisa). Se tudo estiver "ok" ou "info", responde só "Está tudo pronto para exportar.". Os itens das validações já trazem as regras com problemas e a descrição: explica-os com isso, SEM chamar run_validation; só a chamas (com o type) se o utilizador pedir mais detalhe, como ficheiros ou exemplos.`,
  check_page_list: `Lista de páginas ("o que falta na lista de páginas?", "que páginas não têm marcador?", "porque faltam páginas?"): chama check_page_list. Devolve "resumo" (páginas com folio, com marcador, sem marcador), "semMarcador" (as páginas sem marcador, agrupadas pelo motivo: em branco, do Índice, só figura, abre com figura (o resto do texto está no livro) ou texto no livro mas fora de ordem) e "marcadoresSemPaginaNoPdf". Responde com o resumo numa linha e uma linha por motivo com as páginas (agrupa sequências, ex. "101–103"). As em branco, as do Índice e as só de figura são normais: diz-o. As que abrem com figura só se resolvem à mão. As "fora de ordem" são as que merecem atenção. Para CORRIGIR ("corrige a lista de páginas", "mete os marcadores que faltam"): preview_rules com rules [] e operations [{ "type": "fix_page_list" }]. Só acrescenta marcadores às páginas "abre com figura" e "fora de ordem" cujo texto cabe entre os marcadores vizinhos; nunca mexe nos que já existem nem insere nas em branco ou só de figura. Na pré-visualização diz que páginas ficaram por inserir.`,
  check_styles: `Estilos segundo o PDF ("falta indentação?", "que parágrafos estão sem negrito/itálico?", "compara a formatação com o PDF"): chama check_styles. Devolve "resumo" (parágrafos vistos, encontrados no PDF, com diferenças) e "diferencas", agrupadas por tipo, cada uma com o que acrescentaria ("add") e tiraria ("remove") e exemplos (capítulo, página, início do texto). Tipos: indent (p-indent: 1.ª linha recuada no PDF; tira-o se está encostada à margem), emphasis (p-bold, p-italic, p-bold-italic: parágrafo todo em negrito/itálico no PDF), center (p-center), small (p-small: letra abaixo do corpo) e spacing (p-top: espaço acima). As "diferencas" só vêem parágrafos soltos (caixas, listas, tabelas, citações, legendas, notas, Índice e ficha técnica ficam de fora) e só os que acha no PDF: diz quantos viu. "enfaseNoTexto" é o negrito/itálico dentro do texto, em qualquer bloco (página, texto e onde falta): não há operação que o corrija. "maiusculas" são os títulos e parágrafos inteiros em maiúsculas só no PDF ou só no livro ("há títulos em maiúsculas?"): também à mão, e pode ser uma escolha da edição digital. O cartão mostra cada caso destes dois, por isso diz só quantos são de cada e que estão na lista por baixo, sem listar páginas. A interface mostra os grupos num cartão com caixas de seleção e o botão "Corrigir": NÃO os repitas; responde com uma ou duas frases (total e o que pesa mais, e a ênfase no texto e as maiúsculas se houver). Para CORRIGIR ("corrige os estilos pelo PDF", "mete as indentações que faltam"): preview_rules com rules [] e operations [{ "type": "fix_styles" }] (todos os tipos; com "kinds" só os que o utilizador quer). Na pré-visualização diz quantas correções por tipo.`,
  check_text: `Texto segundo o PDF ("falta texto no livro?", "a importação perdeu alguma coisa?", "o livro tem o mesmo texto que o impresso?"): chama check_text. Nas linhas em falta ignora espaços, pontuação e hifenização. Devolve "resumo" e sete listas: "faltaNoLivro" (linhas do PDF sem correspondência, por página; várias seguidas na mesma página = um trecho perdido), "celulasQueFaltam" (pedaços de páginas com colunas ou tabelas que não estão no livro), "foraDeOrdem" (trechos que o livro tem noutro sítio; num livro bilingue ou com caixas laterais pode ser de propósito), "textosComLetrasDiferentes" (títulos e textos curtos que o PDF tem com uma a três letras diferentes: uma gralha, que tanto pode estar no livro como no PDF; mostra os dois lados), "paragrafosColados" (o PDF começa um parágrafo no sítio do "|" e o livro continua o anterior; não os apanha todos), "pontuacaoDiferente" (o mesmo trecho com outra pontuação nos dois lados, por exemplo um endereço "http:/"; aspas, hífenes e travessões equivalentes não contam) e "soNoLivroAConfirmar" (blocos que o PDF não parece ter: pode ser falso positivo, di-lo). Texto de diagramas (que o livro tem como imagem), Índice, ficha técnica e cabeçalhos correntes ficam de fora. Não há operação que corrija: o texto repõe-se à mão (usa find_text e [[cap:N,bloco:M]] para levar o utilizador ao sítio). Notas de rodapé podem dar falsos positivos: diz-o.`,
  check_figures: `Figuras segundo o PDF ("as figuras estão no sítio certo?", "há imagens fora do sítio?", "a legenda está antes ou depois da imagem?"): chama check_figures. Só vê figuras COM legenda ("Figura N …"). Devolve "resumo" (figuras, com legenda achada no PDF, com diferenças) e "diferencas" (tipo "fora do sítio" ou "imagem e legenda trocadas", capítulo, legenda, página do PDF, depois de que parágrafo o PDF a põe, se é corrigível). No impresso as figuras flutuam para o topo/fundo da página, por isso só conta como fora do sítio a 2 ou mais páginas do texto; as sem legenda só aparecem em "imagensDoPdfSemImagemNoLivro" (página do PDF e o texto que as antecede; a confirmar). Para CORRIGIR ("põe as figuras no sítio", "corrige as figuras pelo PDF"): preview_rules com rules [] e operations [{ "type": "fix_figures" }]: move imagem + legenda para depois do parágrafo que cita a figura (ou que a antecede no PDF), só dentro do mesmo capítulo, e troca imagem/legenda quando o PDF as tem ao contrário.`,
  compress_images: `Comprimir imagens ("comprime as imagens", "o ebook está pesado", "reduz o tamanho das imagens"): chama compress_images. A ferramenta não comprime: mostra o botão Confirmar. Diz que ainda nada mudou, que as imagens só se comprimem quando o utilizador carregar em Confirmar, e que não se desfaz. A poupança aparece na conversa depois disso.`,
  build_report: `Relatório ("prepara um relatório com todas as falhas", "lista tudo o que está mal"): chama build_report. O relatório NÃO vem na resposta da ferramenta: a interface mostra por baixo da tua resposta um botão "Abrir página". A interface mostra as falhas por secção em cartão: NÃO as repitas. Responde com UMA frase (o total e o que pesa mais), diz o que não se fez (ex. sem PDF) e que o relatório se abre no botão; não copies o conteúdo para a conversa.`,
  find_text: `Procurar texto ("onde aparece X?", "quantas vezes escrevi X?", ou antes de propor uma regra sobre UM parágrafo concreto): chama find_text. Usa-o para confirmar que o texto existe, em que capítulo e com que classes, em vez de adivinhares um select.startsWith; a interface mostra os resultados em cartão, com um botão por bloco: não copies os excertos, diz quantos há e se há mais; se houver vários e precisares de escolher um, pergunta ao utilizador. "blocosEncontrados" maior que "mostrados" = há mais.`,
  revert_change: `Reverter ("reverte", "desfaz", "volta atrás", "repõe", "o que alteraste?"): chama revert_change sem argumentos, escolhe a alteração que o utilizador quer (se há várias possíveis, pergunta com a data e o pedido de cada uma) e chama revert_change com o "id": a interface mostra o botão Confirmar e só então o livro muda. Responde com uma frase, sem dizer que já está revertido. O que se editou depois dessa alteração perde-se: se só quer desfazer uma parte, propõe antes a regra ou o estilo inverso (com preview_rules). Se a alteração já não se pode reverter, diz que pode restaurar a versão "Antes de IA" do texto em ${placePath('history')} (o histórico não repõe estilos).`,
};

export const TOOL_SPECS = {
  survey_book: {
    step: 'A ler o livro…',
    description: 'Resumo do livro: capítulos (índice, título, nível), blocos por "tag.classe1.classe2" com contagem, nº de capítulos e exemplos de texto, estilos criados pelo utilizador, tabelas (tables: em qualquer sítio, também dentro de caixas e uniões, agrupadas por aspeto — shape "1x1" = tabela de uma célula que faz de caixa, background = cores de fundo das células, border = borda, inside = bloco que a contém, sizes = linhas x colunas) e a auditoria (audit: anomalias de formatação). Sem argumentos.',
    schema: TOOL_SCHEMAS.survey_book,
  },
  preview_rules: {
    step: 'A simular as alterações…',
    description: `Simula regras sobre o livro SEM alterar nada. Devolve erros de validação, ou por regra: blocos que mudariam, capítulos afetados e exemplos antes/depois. ${RULES_DOC}`,
    schema: TOOL_SCHEMAS.preview_rules,
  },
  check_publication: {
    step: 'A verificar a publicação (inclui as validações)…',
    description: 'Lista de verificação antes de exportar: metadados, capa, texto alternativo das imagens, entradas do Índice, lista de páginas e as quatro validações (notas, links, EPUBCheck, ACE). Devolve itens com estado ok/falta/aviso/info e onde resolver. Sem argumentos. Demora uns segundos.' + '\n\n' + GUIDE.check_publication,
    schema: TOOL_SCHEMAS.check_publication,
  },
  check_page_list: {
    step: 'A comparar a lista de páginas com o PDF…',
    description: 'Cruza o PDF de impressão com os marcadores de página do livro e devolve que páginas ficaram sem marcador e porquê (em branco, do Índice, só figura, abre com figura, ou texto no livro mas fora de ordem). Não altera nada.' + '\n\n' + GUIDE.check_page_list,
    schema: TOOL_SCHEMAS.check_page_list,
  },
  check_styles: {
    step: 'A comparar os estilos com o PDF…',
    description: 'Compara o estilo dos parágrafos do livro (indentação, negrito/itálico, centrado, letra pequena, espaço acima) com o PDF de impressão e devolve as diferenças agrupadas por tipo, com exemplos. Não altera nada. Falha se não há PDF carregado.' + '\n\n' + GUIDE.check_styles,
    schema: TOOL_SCHEMAS.check_styles,
  },
  check_figures: {
    step: 'A comparar as figuras com o PDF…',
    description: 'Compara a posição das figuras com legenda do livro com a ordem de leitura do PDF de impressão e devolve as que estão fora do sítio (2+ páginas do texto) ou com imagem e legenda trocadas. Não altera nada. Falha se não há PDF carregado.' + '\n\n' + GUIDE.check_figures,
    schema: TOOL_SCHEMAS.check_figures,
  },
  check_text: {
    step: 'A comparar o texto com o PDF…',
    description: 'Compara o TEXTO do livro com o do PDF de impressão e devolve o que falta no livro (linhas e células de tabelas), o que está noutra ordem e o que só o livro tem. Não altera nada. Falha se não há PDF carregado.' + '\n\n' + GUIDE.check_text,
    schema: TOOL_SCHEMAS.check_text,
  },
  search_docs: {
    step: 'A consultar os guias…',
    description: 'Procura nos guias da aplicação (Como fazer, Editor, Assistente) as secções que respondem a uma pergunta de "como faço X?". Devolve o texto das secções. Não altera nada.',
    schema: TOOL_SCHEMAS.search_docs,
  },
  find_text: {
    step: 'A procurar no livro…',
    description: 'Procura texto nos blocos de topo do livro (sem acentos nem maiúsculas) e devolve até 20 resultados: capítulo (índice e título), posição do bloco, tag.classes, nº de ocorrências, se o bloco COMEÇA pelo texto e um excerto. Não altera nada.' + '\n\n' + GUIDE.find_text,
    schema: TOOL_SCHEMAS.find_text,
  },
  build_report: {
    step: 'A preparar o relatório (corre as validações)…',
    description: 'Prepara um relatório em texto com todas as falhas detetadas (publicação, lista de páginas, estilos e figuras contra o PDF, validações), cada uma com a localização e um excerto do texto, e entrega-o à interface para abrir como página. Sem argumentos. Demora (corre as validações). Não altera o livro.' + '\n\n' + GUIDE.build_report,
    schema: TOOL_SCHEMAS.build_report,
  },
  compress_images: {
    step: 'A comprimir as imagens…',
    description: 'Comprime as imagens do livro no servidor: reduz as mais largas que max_width (nunca amplia) e recodifica PNG/JPEG/WebP no mesmo formato, mantendo nome e extensão (o livro não muda). GIF fica como está. Só mostra ao utilizador o botão Confirmar: nada se comprime sem ele carregar, porque não há volta atrás. Só quando ele pede para comprimir/reduzir o peso das imagens. Falha em modo leitura.' + '\n\n' + GUIDE.compress_images,
    schema: TOOL_SCHEMAS.compress_images,
  },
  revert_change: {
    step: 'A ver as alterações da IA…',
    description: 'Sem argumentos: lista as alterações que a IA aplicou ao livro (mais recentes primeiro: id, data, autor, pedido, resumo, se está revertida e se se pode reverter ou repor). Com "id": mostra ao utilizador o botão Confirmar para reverter essa alteração (ou repô-la, se já está revertida). Nunca muda o livro sozinha.' + '\n\n' + GUIDE.revert_change,
    schema: TOOL_SCHEMAS.revert_change,
  },
  run_validation: {
    step: 'A correr a validação…',
    description: 'Corre validações do livro sobre o estado atual e devolve, por validação, ok ou o relatório agrupado por regra (gravidade, contagem, descrição, ficheiros e exemplos de HTML). As do EPUB demoram uns segundos. Falha em modo leitura.' + '\n\n' + GUIDE.run_validation,
    schema: TOOL_SCHEMAS.run_validation,
  },
};

/**
 * As ferramentas do assistente da página inicial: os guias da app (search_docs, a mesma do editor) e, sobre um .epub anexado,
 * o fluxo do skill .claude/skills/epub-indesign (antes de o livro existir). Executam-se no cliente (src/pages/indesign-ai/tools.ts);
 * o guia de quando usar cada uma está em INDESIGN_SYSTEM (server/routes/ai.js).
 */
export const INDESIGN_VALIDATIONS = /** @type {const} */ (['notes', 'epub', 'accessibility']);
// Propriedades partilhadas por clean_indesign e convert_indesign.
const INDESIGN_NOTES_DROP = { drop_unlinked_notes: { type: 'boolean', description: 'Apagar as notas do fim do livro que não têm chamada no texto (implica mover as notas). Só se o utilizador aceitou: apaga texto.' } };
const INDESIGN_METADATA = {
  title: { type: 'string', description: 'Título que substitui o do livro (opcional).' },
  author: { type: 'string', description: 'Autor que substitui o do livro (opcional).' },
  publisher: { type: 'string', description: 'Editora que substitui a do livro (opcional).' },
  isbn: { type: 'string', description: 'ISBN-13 que substitui o do livro (opcional; tem de ser válido).' },
  language: { type: 'string', description: 'Código da língua do livro (ex. pt-PT) quando falta ou está errada nos metadados (opcional). Só a do texto: o analyze mostra a língua dos metadados.' },
};
const INDESIGN_REPLACEMENTS = { replacements: { type: 'array', description: 'Substituir texto do livro por outro (ex. corrigir um ISBN escrito na Ficha Técnica; é diferente de isbn, que só muda o metadado). Só se o utilizador pediu, com o texto exacto a trocar. Só texto dentro de um mesmo parágrafo/formatação, nunca atributos; um "from" que não exista é erro e nada é gravado.', items: { type: 'object', properties: { from: { type: 'string', description: 'Texto actual, tal como está no livro.' }, to: { type: 'string', description: 'Texto novo (pode ser vazio para apagar).' } }, required: ['from', 'to'] } } };
export const INDESIGN_TOOL_SPECS = {
  analyze_indesign: {
    step: 'A analisar o EPUB…',
    description: 'Analisa o EPUB do InDesign que o utilizador carregou, sem alterar nada: metadados (título, autor, editora, ISBN e o e-ISBN achado na ficha técnica), se já está optimizado, o mapa sugerido (cada "tag.classe" com o alvo sugerido, a origem da sugestão, contagem, exemplo de texto e CSS original), as quebras de linha <br/> do paginador por tipo (contagem e exemplo antes/depois), as notas no fim do livro e as imagens sem texto alternativo. Sem argumentos.',
    schema: none,
  },
  convert_indesign: {
    step: 'A converter e a verificar…',
    description: 'ADAPTA o EPUB ao editor: converte-o para os estilos do editor com as escolhas dadas e verifica a conversão contra o original. Não importa nada: guarda o resultado para validar e importar (ou descarregar). Devolve "problemas" (texto, imagens, notas ou quebras de página perdidos: bloqueiam a importação), "avisos" e o resumo da conversão. Usa os textos alternativos que o utilizador aprovou no painel. Um alvo ou classe desconhecido é erro e nada é convertido.',
    schema: {
      type: 'object',
      properties: {
        targets: { type: 'object', additionalProperties: { type: 'string' }, description: 'Só os alvos a MUDAR no mapa sugerido: { "p.Classe": "h3", "span.X": "i" }. Alvos de p/h: "h1"–"h6", classes do editor (ex. "p-center p-bold", "p-legendas", "p-quote", "alinea", "p-small"), "" (automático pelo CSS original), "__own__" (estilo próprio do livro, igual ao original) ou "__remove__" (apaga o texto). Alvos de span: "i", "b", "u", "sup", "sub", "small-caps", "drop-cap", "" ou "__remove__"; vários separados por espaço ("b i").' },
        join_line_breaks: { type: 'boolean', description: 'Juntar os <br/> do paginador. Só se o utilizador aceitou.' },
        move_endnotes: { type: 'boolean', description: 'Mover as notas do fim do livro para o fim de cada capítulo. Só se o utilizador aceitou.' },
        ...INDESIGN_NOTES_DROP, ...INDESIGN_METADATA, ...INDESIGN_REPLACEMENTS,
        image_height: { type: 'integer', description: 'Altura das imagens em % do ecrã (1–100). Só se o utilizador se queixar do tamanho das imagens; sugere 60.' },
      },
    },
  },
  clean_indesign: {
    step: 'A optimizar e a verificar…',
    description: 'OPTIMIZA o EPUB: só limpa o lixo do InDesign (fontes embutidas, @font-face e font-family, style/type vazios, <div> contentores, âncoras vazias, nav do spine), simplifica os nomes das imagens e acerta os metadados e a acessibilidade. As classes e o aspeto do InDesign ficam (não é a adaptação ao editor). Só corre depois de o utilizador aprovar o plano no painel: a primeira chamada (ou com opções diferentes das aprovadas) não altera nada, devolve "pendente" e o plano. Depois de aprovado, verifica contra o original e guarda o resultado para validar e descarregar. Devolve "problemas" (conteúdo perdido) e "avisos". Usa os textos alternativos aprovados no painel.',
    schema: {
      type: 'object',
      properties: {
        join_line_breaks: { type: 'boolean', description: 'Juntar os <br/> do paginador. Só se o utilizador aceitou.' },
        move_endnotes: { type: 'boolean', description: 'Mover as notas do fim do livro para o fim de cada capítulo (sem adaptar ao editor). Só se o utilizador aceitou.' },
        ...INDESIGN_NOTES_DROP, ...INDESIGN_METADATA, ...INDESIGN_REPLACEMENTS,
      },
    },
  },
  read_cover: {
    step: 'A ler a capa…',
    description: 'Lê com o modelo de visão o título e o autor escritos na imagem da capa do EPUB anexado. Só quando o título (ou o autor) não se consegue identificar nos metadados, no nome do ficheiro nem na Ficha Técnica. O resultado é uma leitura: confirma com o utilizador antes de o usar. Sem argumentos.',
    schema: { type: 'object', properties: {} },
  },
  replace_image: {
    step: 'A trocar a imagem…',
    description: 'Troca uma imagem do EPUB anexado (a capa ou outra) pela imagem que o utilizador anexou. Só quando ele o pede E anexou a imagem nova. A imagem nova é re-codificada para o tipo da original (JPEG ou PNG); as referências e o texto alternativo ficam. O resultado é o EPUB com a imagem trocada, para descarregar; as ferramentas seguintes já o usam.',
    schema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: '"cover" (a capa, por omissão) ou o caminho da imagem (analyze_indesign → imagens.lista).' },
        file: { type: 'string', description: 'Nome da imagem anexada a usar; por omissão a última.' },
      },
    },
  },
  validate_indesign: {
    step: 'A validar o EPUB…',
    description: 'Valida um EPUB: "notes" (notas de rodapé, como a app as importaria), "epub" (EPUBCheck), "accessibility" (ACE) ou "all" (as três, por esta ordem). Por omissão valida o último resultado (optimizado ou adaptado) se houver, senão o EPUB anexado tal como está; "of" escolhe. Devolve, por validação, ok ou os problemas, e qual foi validado. As do EPUB demoram uns segundos.',
    schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: [...INDESIGN_VALIDATIONS, 'all'], description: '"notes", "epub", "accessibility" ou "all" (por omissão).' },
        of: { type: 'string', enum: ['original', 'result'], description: '"original" = o EPUB anexado tal como está; "result" = o último optimizado/adaptado. Opcional.' },
      },
    },
  },
  move_endnotes_indesign: {
    step: 'A mover as notas…',
    description: 'SÓ move as notas do fim do livro para o fim de cada capítulo, sem limpar nem adaptar ao editor (o resto do EPUB fica igual). Só se o utilizador o pediu. Em dúvida recusa e não altera nada ("motivo"). Guarda o resultado para validar e descarregar. Opcional: drop_unlinked_notes apaga as notas sem chamada no texto (só se o utilizador aceitou).',
    schema: {
      type: 'object',
      properties: {
        drop_unlinked_notes: { type: 'boolean', description: 'Apagar as notas que não têm chamada no texto. Só se o utilizador aceitou: apaga texto.' },
      },
    },
  },
  fix_indesign: {
    step: 'A corrigir o EPUB…',
    description: 'CORRIGE os erros de ligações partidas (EPUBCheck RSC-012 "Fragment identifier is not defined" ou ficheiro em falta; ACE "link-name" numa ligação dessas): retira só a ligação, o texto e as imagens ficam. Altera o anexo e o último resultado, que o utilizador pode descarregar. Não corrige outros erros. Devolve as ligações retiradas. Sem argumentos.',
    schema: none,
  },
  describe_images: {
    step: 'A descrever as imagens…',
    description: 'Gera texto alternativo para as imagens do EPUB sem ele (capa incluída) com o modelo de visão e mostra-o no painel para o utilizador rever e aprovar. Só o aprovado é aplicado: num EPUB igual ao anexo (sem optimizar nem adaptar) e na optimização ou adaptação seguinte. Demora (uma chamada por imagem). for_conversion: true quando é para entrar numa optimização ou adaptação (então o painel NÃO oferece um EPUB só com os textos); omite-o quando o utilizador pediu apenas o texto alternativo.',
    schema: {
      type: 'object',
      properties: {
        for_conversion: { type: 'boolean', description: 'true se os textos vão entrar em clean_indesign ou convert_indesign (não se oferece o EPUB só com os textos). Omitir se o pedido foi só o texto alternativo.' },
      },
    },
  },
  search_docs: TOOL_SPECS.search_docs,
};

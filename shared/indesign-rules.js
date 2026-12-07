// O que decide o que é DÚVIDA numa importação InDesign: a mesma regra para a modal da app, o Bruno e o skill (.claude/skills/epub-indesign).
// Uma só fonte: a modal importa MANY_CHAPTERS, o servidor injeta MAP_CHECKLIST no prompt do Bruno, e o SKILL.md leva uma cópia entre
// marcadores (server/indesign-rules.test.js falha se divergir). Sem crases: o texto entra num template literal.
// O Dockerfile copia esta pasta (o servidor corre sem src/).

/** A partir de quantos parágrafos com h1/h2 numa só classe se pergunta se são mesmo capítulos. */
export const MANY_CHAPTERS = 40;

/** Cada linha do mapa sugerido revê-se contra esta lista, sem perguntar o que é óbvio. */
export const MAP_CHECKLIST = [
  'h1 só nos títulos de capítulo do índice original; aforismos, rosto, nome do autor, "FIM" → "" (automático) ou h3',
  'h2 só se o índice do livro tiver sub-capítulos; subtítulos → h3; legendas → p-legendas; citações → p-quote',
  `h1/h2 em ${MANY_CHAPTERS} ou mais parágrafos de uma classe: perguntar se são mesmo capítulos ou subtítulos (h3)`,
  '__remove__ apaga o texto: só lixo comprovado e sempre com o "sim" do utilizador',
];

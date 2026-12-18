#!/usr/bin/env bun
// Optimiza EPUBs exportados do InDesign para os ESTILOS DO EDITOR: cada parágrafo passa a usar as classes
// do editor (p-indent, p-top, p-center, p-small, p-quote, p-bold…) com os valores do editor (CSS =
// DEFAULT_CSS do StyleContext), escolhidas a partir do CSS original (estilo + overrides); alinhamento à
// direita/esquerda como o editor o grava (style inline). Tira o lixo do InDesign e converte notas/quebras
// de página para o modelo da app.
//   bun .claude/skills/epub-indesign/optimize.ts analyze <livro.epub>  → mapa sugerido (regras da casa + heurística)
//   bun .claude/skills/epub-indesign/optimize.ts convert <livro.epub> [opções]  → <dir>/optimizados/<livro>.epub + verificação + validação
//   bun .claude/skills/epub-indesign/optimize.ts clean <livro.epub> [opções] → <dir>/limpos/<livro>.epub: só limpa (classes e aspeto do InDesign ficam) + verificação + validação
//     (aceita --juntar-br, --alt=, --titulo=, --autor=, --editora=, --isbn=, --lingua=)
//   bun .claude/skills/epub-indesign/optimize.ts validate <livro.epub> → notas, EPUBCheck e ACE
//   bun .claude/skills/epub-indesign/optimize.ts images <livro.epub> <pasta> → capa e imagens do conteúdo + imagens.json (para sugerir o texto)
//   bun .claude/skills/epub-indesign/optimize.ts alt <livro.epub> <sugestoes.json> → página local de aprovação → <dir>/<livro>.alt.json
//   bun .claude/skills/epub-indesign/optimize.ts apply-alt <livro.epub> <aprovados.json> → <dir>/corrigidos/<livro>.epub: só o texto alternativo + validação
//   bun .claude/skills/epub-indesign/optimize.ts notes <livro.epub> → <dir>/notas/<livro>.epub: SÓ move as notas do fim do livro (sem limpar nem adaptar) + validação
//   bun .claude/skills/epub-indesign/optimize.ts fix <livro.epub> → <dir>/corrigidos/<livro>.epub: só retira ligações partidas + validação
//     --alt=<aprovados.json>: escreve nas imagens o texto alternativo aprovado
//     --titulo= --autor= --editora= --isbn=<ISBN-13> --lingua=<pt-PT>: substituem (ou acrescentam) os do livro
//     --mover-notas: notas do fim do livro → fim de cada capítulo — SÓ depois de o utilizador aceitar (ver analyze)
//     --alvo=<tag.classe>=<alvo> (repetível): muda o mapa sugerido só nesta conversão (h3, p-legendas, "" = automático…)
//     --estilo=<classe> (repetível): p.<classe> fica estilo próprio do livro, com o mesmo nome e propriedades
//     --altura-imagens=<1-100>: imagens com essa % da altura do ecrã (no Adobe Digital Editions ficam grandes demais)
//     --forcar: grava o resultado mesmo com conteúdo perdido (✗); por omissão não grava
//     --juntar-br: junta as quebras de linha do paginador — SÓ depois de o utilizador aceitar (ver analyze)
// Decisões por livro (modal da Importação InDesign da app, ou opções do convert) não são guardadas.
// Ver SKILL.md.
//
// Este ficheiro é só a CLI (adapter): lê/escreve ficheiros e imprime. A lógica é a da app
// (src/services/indesign/), a mesma da "Importação InDesign" da página inicial.
import '../../../src/services/indesign/happy-dom'; // DOMParser/XMLSerializer no bun (o browser já os tem)
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DEFAULT_CSS } from '../../../src/context/StyleContext';
import { analyzeBook, cleanAndVerify, declareConformance, moveEndnotesOnly, optimizeBook, previewClean, removeBrokenLinks } from '../../../src/services/indesign/commands';
import { openBook } from '../../../src/services/indesign/book';
import { editorExportCss, editorVocabulary } from '../../../src/services/indesign/editor';
import { applyTargets, parseArgs, readAlts } from './args';
import { reviewAlts } from './alt';
import { languageOf, listImages, writeAlts, type Alts } from '../../../src/services/indesign/alt-texts';
import { missingAlt } from '../../../src/utils/accessibility';
import { validate } from './validate';

const optimizedPathFor = (epub: string) => join(dirname(epub), 'optimizados', basename(epub));
const notesPathFor = (epub: string) => join(dirname(epub), 'notas', basename(epub));
const cleanPathFor = (epub: string) => join(dirname(epub), 'limpos', basename(epub));

// um resultado já em corrigidos/ é substituído: fix e apply-alt podem encadear-se no mesmo ficheiro
const fixedPathFor = (epub: string) => basename(dirname(epub)) === 'corrigidos' ? epub : join(dirname(epub), 'corrigidos', basename(epub));

// mapa = sugestão (regras da casa + heurística)
function analyzeFile(epubPath: string, book?: Awaited<ReturnType<typeof openBook>>) {
    const basePath = join(import.meta.dir, 'estilos-base.json');
    return analyzeBook(readFileSync(epubPath), {
        baseStyles: existsSync(basePath) ? JSON.parse(readFileSync(basePath, 'utf8')) : {}, book,
    });
}

// Grava ao lado, de forma atómica. Com conteúdo perdido não grava (salvo --forcar): um EPUB com texto a menos nunca fica ao lado dos bons.
function save(outPath: string, bytes: Uint8Array, lost: boolean, force: boolean) {
    if (lost && !force) { console.log(`✗ não gravado: ${outPath} (conteúdo perdido; --forcar grava mesmo assim)`); return false; }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(`${outPath}.tmp`, bytes);
    renameSync(`${outPath}.tmp`, outPath);
    console.log(`✓ ${outPath}`);
    return true;
}

async function analyze(epubPath: string) {
    const book = await openBook(readFileSync(epubPath)); // aberto uma vez para o mapa e as imagens (só leitura)
    const { map, bodySize, alreadyOptimized, lineBreaks, endnotes, metadata } = await analyzeFile(epubPath, book);
    const suspect = !metadata.title || /_|\.(indd|epub)$/i.test(metadata.title) || !metadata.author; // título com cara de nome de ficheiro
    console.log(`Título: ${metadata.title || '(sem título)'} · Autor: ${metadata.author || '(sem autor)'}${suspect ? ' — PERGUNTAR' : ''}`);
    console.log(`Editora: ${metadata.publisher || '(sem editora)'} · ISBN: ${metadata.isbn || '(sem ISBN)'}${metadata.publisher && metadata.isbn ? '' : ' — PERGUNTAR'}`
        + (!metadata.isbn && metadata.isbnInText ? ` (e-ISBN na ficha: ${metadata.isbnInText})` : ''));
    // o ISBN do EPUB é o dado pelo utilizador ou o do nome do ficheiro; um ISBN sem "e-" na ficha é o da edição impressa: engano a substituir
    const fromName = basename(epubPath).match(/^(\d{13})\.epub$/i)?.[1];
    if (metadata.isbnPrintInText && metadata.isbnPrintInText !== (fromName ?? metadata.isbn.replace(/\D/g, ''))) {
        console.log(`  ISBN na Ficha Técnica: ${metadata.isbnPrintInText} (sem "e-": edição impressa, engano)${fromName ? ` · o nome do ficheiro diz ${fromName}: substituir com --substituir e --isbn` : ' — PERGUNTAR o ISBN do EPUB'}`);
    }
    console.log(`Língua: ${metadata.language || '(sem língua) — PERGUNTAR'}`);
    console.log(`Texto base ${bodySize}em\n`);
    if (alreadyOptimized) console.log('  ℹ EPUB já optimizado (formato da app) — o convert copia-o sem alterações.\n');
    for (const [k, e] of Object.entries(map.classes)) {
        console.log(`${String(e.count).padStart(6)}  ${k.padEnd(36)} → ${(e.target || '∅').padEnd(14)} [${e.origem}] ${e.css}`);
    }
    if (lineBreaks.length) {
        // perguntar ao utilizador (casos + 1 exemplo por tipo) antes de usar convert --juntar-br
        console.log(`\n  <br/> do paginador em parágrafos/notas: ${lineBreaks.reduce((n, l) => n + l.count, 0)} — PERGUNTAR antes de juntar`);
        for (const l of lineBreaks) console.log(`${String(l.count).padStart(6)}  ${l.label}\n          ${l.before}  →  ${l.after}`);
    }
    if (endnotes) {
        // perguntar ao utilizador antes de usar convert --mover-notas
        console.log(endnotes.ok
            ? `\n  Notas no fim do livro: ${endnotes.notes} — PERGUNTAR antes de mover para os capítulos`
              + (endnotes.recovered ? `\n          chamada sem expoente que passa a chamada: ${endnotes.recovered.join(', ')}` : '')
              + (endnotes.unlinked.length ? `\n          sem chamada no texto: ${endnotes.unlinked.join(', ')}\n          ⚠ a validação de notas dá ✗ por elas, movam-se ou não (vêm do original): corrigir no InDesign ou --apagar-notas-sem-chamada (apaga-as)` : '')
            : `\n  ⚠ Notas no fim do livro que não é possível mover: ${endnotes.reason}`);
    }
    const images = await listImages(readFileSync(epubPath), book);
    const noAlt = images.filter(i => !i.decorative && missingAlt(i.alt, basename(i.path).replace(/\.[^.]*$/, '')));
    console.log(`\n  Imagens sem texto alternativo: ${noAlt.length} de ${images.length}${noAlt.length ? ` — PERGUNTAR\n          ${noAlt.map(i => i.path).join('\n          ')}` : ''}`);
    // a ação Optimizar só corre (clean) depois de o utilizador aprovar este plano
    console.log(`\n  Optimização prevista (clean) — APROVAR antes de correr:\n          ${(await previewClean(readFileSync(epubPath))).join('\n          ')}`);
}

const altsFrom = (path: string): Alts => { try { return readAlts(path); } catch (e) { return fail(e); } };

async function images(epubPath: string, dir: string) {
    mkdirSync(dir, { recursive: true });
    const list = (await listImages(readFileSync(epubPath))).map(({ bytes, ...image }, i) => {
        const file = join(dir, `${i + 1}-${basename(image.path)}`);
        writeFileSync(file, bytes);
        return { ...image, file };
    });
    writeFileSync(join(dir, 'imagens.json'), JSON.stringify(list, null, 2));
    console.log(`Língua do texto: ${await languageOf(readFileSync(epubPath))}`);
    for (const image of list) console.log(`  ${image.file}  alt="${image.alt}"${image.decorative ? ' (decorativa)' : ''}`);
    console.log(`✓ ${list.length} imagens · ${join(dir, 'imagens.json')}`);
}

async function alt(epubPath: string, suggestionsPath: string) {
    const list = await listImages(readFileSync(epubPath));
    if (!list.length) return console.log('O livro não tem imagens.');
    const outPath = epubPath.replace(/\.epub$/i, '.alt.json');
    const { url, done } = reviewAlts(basename(epubPath), list, altsFrom(suggestionsPath), alts => {
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, JSON.stringify(alts, null, 2));
    }, existsSync(outPath) ? altsFrom(outPath) : {});
    console.log(`Aprove o texto alternativo em ${url}\nA aguardar «Guardar aprovadas»…`);
    if (process.platform === 'darwin') Bun.spawn(['open', url]);
    // processo morto de fora (terminal fechado, kill): dizê-lo em vez de sair calado com o ficheiro por gravar
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { console.error(`✗ interrompido (${signal}): nada foi gravado`); process.exit(1); });
    let alts: Alts;
    try { alts = await done; } catch (e) { return fail(e); }
    console.log(`✓ ${outPath} (${Object.keys(alts).length} de ${list.length} imagens aprovadas)`);
}

async function unknownImages(epubPath: string, alts: Alts, altFile: string) {
    const known = new Set((await listImages(readFileSync(epubPath))).map(i => i.path));
    const unknown = Object.keys(alts).filter(path => !known.has(path));
    if (unknown.length) fail(new Error(`${altFile}: o livro não tem ${unknown.join(', ')}`));
}

// só o texto alternativo: sem optimizar nem adaptar
async function applyAltOnly(epubPath: string, altFile: string) {
    const alts = altsFrom(altFile);
    await unknownImages(epubPath, alts, altFile);
    const outPath = fixedPathFor(epubPath);
    save(outPath, await declareConformance(await writeAlts(readFileSync(epubPath), alts)), false, false);
    await validate(outPath);
}

async function fix(epubPath: string) {
    const { bytes, removed } = await removeBrokenLinks(readFileSync(epubPath));
    if (!removed.length) return console.log('Nada a corrigir: o livro não tem ligações partidas.');
    for (const { file, href } of removed) console.log(`  ligação retirada em ${file}: ${href}`);
    const outPath = fixedPathFor(epubPath);
    save(outPath, bytes, false, false);
    await validate(outPath);
}

async function convert({ file: epubPath, force, targets, joinLineBreaks, moveEndnotes, dropUnlinkedNotes, replacements, imageHeight, altFile, title, author, publisher, isbn, language }: ReturnType<typeof parseArgs>) {
    const { map } = await analyzeFile(epubPath);
    const css = editorExportCss(DEFAULT_CSS);
    try { applyTargets(map, targets, editorVocabulary(css)); } catch (e) { return fail(e); }
    const alts = altFile ? altsFrom(altFile) : undefined;
    if (alts) await unknownImages(epubPath, alts, altFile!);
    const { bytes, report, verify: r, problems, warnings } = await optimizeBook(readFileSync(epubPath), map, css, { joinLineBreaks, moveEndnotes, dropUnlinkedNotes, replacements, imageHeight, alts, title, author, publisher, isbn, language });
    const outPath = optimizedPathFor(epubPath);
    const saved = save(outPath, bytes, problems.length > 0, force);
    if (report.alreadyOptimized) { console.log('  ℹ EPUB já optimizado (formato da app) — copiado sem alterações'); return validate(outPath); }
    console.log(`  ${report.documents} documentos, ${report.notes} notas convertidas, corpo do texto ${report.bodySize}em`);
    for (const [from, to] of report.renamedImages) console.log(`  imagem renomeada: ${from} → ${to}`);
    if (report.missing.length) console.log(`  ⚠ classes fora do mapa: ${report.missing.join(', ')}`);
    console.log('\n  Estilo original → estilo do editor');
    for (const { original, count, editor } of report.styles) {
        console.log(`  ${String(count).padStart(6)}  ${original.padEnd(40)} → ${editor.map(([o, n]) => editor.length > 1 ? `${o} (${n})` : o).join(', ')}`);
    }

    // verificação (política em optimizeBook: problemas bloqueiam a importação na app, avisos não)
    console.log(`\n${basename(epubPath)}: ${r!.paired} parágrafos comparados, ${r!.unpaired} sem par`);
    for (const d of r!.diffs) {
        console.log(`  ${String(d.count).padStart(5)}  ${d.original.padEnd(34)} ${d.prop.padEnd(7)} ${d.want.padStart(7)} → ${d.got.padEnd(7)} (${d.optimized})  «${d.example}»`);
    }
    printCounts(r!);
    for (const p of problems) console.log(`  ✗ ${p.message}`);
    if (problems.length) process.exitCode = 1; // conteúdo perdido nunca acaba como sucesso
    for (const w of warnings) console.log(`  ⚠ ${w.message}`);
    if (!problems.length && !warnings.length) console.log('  verificação ✓ (texto, imagens, quebras, notas, intenção, classes só do editor)');
    if (saved) await validate(outPath);
}

// "Optimizar": só limpar (ver cleanBook em commands.ts); a política da verificação é a mesma do convert
async function clean({ file: epubPath, force, joinLineBreaks, moveEndnotes, dropUnlinkedNotes, replacements, altFile, title, author, publisher, isbn, language }: ReturnType<typeof parseArgs>) {
    const alts = altFile ? altsFrom(altFile) : undefined;
    const { bytes, report, verify: r, problems, warnings } = await cleanAndVerify(readFileSync(epubPath), { joinLineBreaks, moveEndnotes, dropUnlinkedNotes, replacements, alts, title, author, publisher, isbn, language });
    const outPath = cleanPathFor(epubPath);
    const saved = save(outPath, bytes, problems.length > 0, force);
    console.log(`  ${report.documents} documentos, ${report.fonts} fontes embutidas retiradas`);
    for (const [from, to] of report.renamedImages) console.log(`  imagem renomeada: ${from} → ${to}`);
    printCounts(r);
    for (const p of problems) console.log(`  ✗ ${p.message}`);
    if (problems.length) process.exitCode = 1;
    for (const w of warnings) console.log(`  ⚠ ${w.message}`);
    if (!problems.length && !warnings.length) console.log('  verificação ✓ (texto, imagens, quebras, notas, intenção)');
    if (saved) await validate(outPath);
}

// "Só mover as notas": nada além disso muda (sem verify: reordenar muda a ordem do texto)
async function notes({ file: epubPath, dropUnlinkedNotes }: ReturnType<typeof parseArgs>) {
    const { bytes, endnotes, warnings } = await moveEndnotesOnly(readFileSync(epubPath), { dropUnlinked: dropUnlinkedNotes });
    if (!endnotes) return console.log('não há notas no fim do livro para mover');
    if (!endnotes.ok) { console.log(`✗ nada movido: ${endnotes.reason}`); process.exitCode = 1; return; }
    console.log(`  ${endnotes.notes} notas movidas para o fim de cada capítulo`);
    for (const w of warnings) console.log(`  ⚠ ${w.message}`);
    const outPath = notesPathFor(epubPath);
    if (save(outPath, bytes, false, false)) await validate(outPath);
}

function printCounts(r: { text: string; images: number[]; pages: number[]; notes: number[] }) {
    console.log(`  texto ${r.text.length} caracteres · imagens no texto (sem a capa) ${r.images[1]} · quebras de página ${r.pages[1]} · notas ${r.notes[1]}`);
}

function fail(e: unknown): never {
    console.error((e as Error).message);
    process.exit(1);
}

let args: ReturnType<typeof parseArgs>;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { fail(e); }
if (args.cmd === 'analyze') await analyze(args.file);
else if (args.cmd === 'validate') await validate(args.file);
else if (args.cmd === 'images') await images(args.file, args.extra!);
else if (args.cmd === 'alt') await alt(args.file, args.extra!);
else if (args.cmd === 'apply-alt') await applyAltOnly(args.file, args.extra!);
else if (args.cmd === 'fix') await fix(args.file);
else if (args.cmd === 'notes') await notes(args);
else if (args.cmd === 'clean') await clean(args);
else await convert(args);

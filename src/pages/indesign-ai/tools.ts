// As ferramentas do assistente da Importação InDesign: o fluxo do skill .claude/skills/epub-indesign (analyze → convert →
// validate, + texto alternativo) sobre o .epub carregado no painel, com o MESMO código (src/services/indesign/). O schema que
// o modelo vê está em shared/ai-contract.js (INDESIGN_TOOL_SPECS); server/ai-contract.test.js garante que os nomes batem.
import { analyzeBook, cleanAndVerify, moveEndnotesOnly, optimizeBook, previewClean, removeBrokenLinks, toAppNotes, type Problem, type Warning } from '../../services/indesign/commands';
import { languageOf, listImages, type Alts, type BookImage } from '../../services/indesign/alt-texts';
import { editorExportCss, editorVocabulary } from '../../services/indesign/editor';
import { replaceText } from '../../services/indesign/replace';
import { replaceImage } from '../../services/indesign/replace-image';
import { applyTargets, isbnReport, isIsbn13 } from '../../services/indesign/targets';
import baseStyles from '../../services/indesign/estilos-base.json';
import { missingAlt } from '../../utils/accessibility';
import { extractEpub } from '../../services/import/epub-importer';
import { validateFootnotes } from '../../services/validation/footnote-validator';
import { DEFAULT_CSS } from '../../context/StyleContext';
import type { ValidationResult } from '../../api/ebooks-api';
import type { ToolResult } from '../work/ai/tools/aiTool';
import { searchDocsTool } from '../work/ai/tools/searchDocs';
import { INDESIGN_VALIDATIONS } from '../../../shared/ai-contract.js';

/** Uma sugestão de texto alternativo à espera da revisão do utilizador. */
export interface AltSuggestion { path: string; url: string; chapter: string; alt: string; decorative: boolean; error?: string }

/** O que se sabe do livro carregado; as ferramentas leem e escrevem aqui. */
export interface IndesignSession {
    file: File;
    bytes: Uint8Array;
    analysis?: Awaited<ReturnType<typeof analyzeBook>>;
    images?: BookImage[];
    /** Textos alternativos aprovados pelo utilizador (entram na conversão seguinte). */
    alts: Alts;
    /** Imagens que o utilizador anexou para trocar no livro (a última é a mais recente). */
    attachments?: { name: string; type: string; bytes: Uint8Array }[];
    /** O último resultado: "clean" = optimizado (só limpo, para descarregar), "adapt" = adaptado ao editor (para importar),
     *  "fix"/"alt" = o anexo só com os erros corrigidos / o texto alternativo (para descarregar). */
    result?: { kind: 'clean' | 'adapt' | 'fix' | 'alt' | 'notes'; bytes: Uint8Array; problems: Problem[]; warnings: Warning[] };
    /** As opções da optimização que o utilizador aprovou no painel (chave de `cleanKey`): só estas correm. */
    cleanApproved?: string;
    /** describe_images foi chamado para uma optimização/adaptação: aprovar os textos não gera um EPUB só com eles. */
    forConversion?: boolean;
}

/** A optimização proposta, à espera do "Aprovar" do utilizador no painel. */
export interface CleanProposal { key: string; plan: string[] }

/** O que corre fora do browser puro (servidor, canvas): injetável nos testes. */
export interface IndesignApi {
    /** Reduz a imagem para o modelo de visão (1024 px, JPEG) → base64; null se o browser não a sabe ler. */
    prepareImage(image: BookImage): Promise<{ media_type: string; data: string } | null>;
    describe(images: { id: string; chapter: string; before: string; after: string; media_type: string; data: string }[], language: string, signal?: AbortSignal): Promise<({ id: string; alt: string; decorative: boolean } | { id: string; error: string })[]>;
    /** Título e autor escritos na capa (modelo de visão); '' = não lidos. */
    readCover(image: { media_type: string; data: string }, signal?: AbortSignal): Promise<{ title: string; author: string }>;
    /** Re-codifica a imagem noutro tipo (JPEG/PNG); null se o browser não a sabe ler. */
    reencode(image: { bytes: Uint8Array; type: string }, to: string): Promise<Uint8Array | null>;
    validateEpub(file: File, signal?: AbortSignal): Promise<ValidationResult>;
    validateAccessibility(file: File, signal?: AbortSignal): Promise<ValidationResult>;
}

export interface IndesignToolContext {
    /** O EPUB anexado (null = nenhum: as ferramentas do EPUB recusam-se). */
    session: IndesignSession | null;
    api: IndesignApi;
    signal?: AbortSignal;
    /** Mostra as sugestões de texto alternativo no painel, para o utilizador rever e aprovar. */
    offerAlts(suggestions: AltSuggestion[]): void;
    /** Mostra o plano da optimização no painel: só corre depois de o utilizador o aprovar. */
    offerClean(proposal: CleanProposal): void;
}

type Tool = { name: string; run(input: Record<string, unknown>, ctx: IndesignToolContext): Promise<ToolResult> };
const ok = (value: unknown): ToolResult => ({ content: JSON.stringify(value) });
const fail = (message: string): ToolResult => ({ content: message, is_error: true });
const editorCss = () => editorExportCss(DEFAULT_CSS);
const NO_FILE = 'nenhum EPUB anexado: pede ao utilizador que o anexe (botão 📎)';

async function analysisOf(session: IndesignSession) {
    session.analysis ??= await analyzeBook(session.bytes, { baseStyles });
    return session.analysis;
}
async function imagesOf(session: IndesignSession) {
    session.images ??= await listImages(session.bytes);
    return session.images;
}
const withoutAlt = (images: BookImage[]) =>
    images.filter((i) => !i.decorative && missingAlt(i.alt, i.path.split('/').pop()!.replace(/\.[^.]*$/, '')));

/** title/author/publisher/isbn/language do modelo → metadados a escrever, ou o erro (ISBN inválido). */
function metadataOf(input: Record<string, unknown>) {
    const text = (key: string) => (typeof input[key] === 'string' && (input[key] as string).trim() ? (input[key] as string).trim() : undefined);
    const isbn = text('isbn');
    if (isbn && !isIsbn13(isbn)) return `isbn inválido: ${isbn} (ISBN-13 com o dígito de controlo certo)`;
    const language = text('language');
    if (language && !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language)) return `language inválida: ${language} (código como pt-PT)`;
    return { title: text('title'), author: text('author'), publisher: text('publisher'), isbn: isbn?.replace(/[\s-]/g, ''), language };
}

// replacements: [{ from, to }] → pares do `replaceText`; texto inválido devolve a mensagem de erro
function replacementsOf(input: Record<string, unknown>): [string, string][] | string {
    if (input.replacements === undefined) return [];
    const list = input.replacements;
    if (!Array.isArray(list) || !list.every((r) => r && typeof r.from === 'string' && r.from && typeof r.to === 'string')) return 'replacements: esperava [{ "from": "texto actual", "to": "texto novo" }]';
    return list.map((r) => [r.from, r.to]);
}

const analyze: Tool = {
    name: 'analyze_indesign',
    async run(_input, { session }) {
        if (!session) return fail(NO_FILE);
        const { map, bodySize, alreadyOptimized, lineBreaks, endnotes, metadata } = await analysisOf(session);
        const images = await imagesOf(session);
        const noAlt = withoutAlt(images);
        return ok({
            optimizacaoPrevista: await previewClean(session.bytes),
            ficheiro: session.file.name,
            metadata, isbns: isbnReport(session.file.name, metadata), alreadyOptimized, corpoDeLetra: `${bodySize}em`,
            mapa: map.classes,
            quebrasDeLinha: { total: lineBreaks.reduce((n, l) => n + l.count, 0), porTipo: lineBreaks.map(({ label, count, before, after }) => ({ tipo: label, count, antes: before, depois: after })) },
            notas: endnotes ?? 'o livro não tem notas no fim do livro (nada a mover)',
            imagens: {
                total: images.length, semTextoAlternativo: noAlt.map((i) => i.path), capa: images[0]?.path,
                lista: images.slice(0, 200).map((i) => ({ path: i.path, capitulo: i.chapter, depois: i.after.slice(0, 60) })),
            },
        });
    },
};

const convert: Tool = {
    name: 'convert_indesign',
    async run(input, ctx) {
        const { session } = ctx;
        if (!session) return fail(NO_FILE);
        const { map } = await analysisOf(session);
        const chosen = structuredClone(map);
        const targets = input.targets ?? {};
        if (typeof targets !== 'object' || Array.isArray(targets) || !Object.values(targets).every((t) => typeof t === 'string')) return fail('targets: esperava { "p.Classe": "alvo" }');
        try { applyTargets(chosen, Object.entries(targets as Record<string, string>), editorVocabulary(editorCss())); } catch (e) { return fail((e as Error).message); }

        const meta = metadataOf(input);
        if (typeof meta === 'string') return fail(meta);
        const replacements = replacementsOf(input);
        if (typeof replacements === 'string') return fail(replacements);
        const height = input.image_height;
        if (height !== undefined && !(Number.isInteger(height) && (height as number) >= 1 && (height as number) <= 100)) return fail('image_height: inteiro de 1 a 100');

        const done = await optimizeBook(session.bytes, chosen, editorCss(), {
            replacements,
            joinLineBreaks: input.join_line_breaks === true, moveEndnotes: input.move_endnotes === true || input.drop_unlinked_notes === true, dropUnlinkedNotes: input.drop_unlinked_notes === true,
            imageHeight: height as number | undefined, alts: Object.keys(session.alts).length ? session.alts : undefined,
            ...meta,
        }).catch((e: Error) => e);
        if (done instanceof Error) return fail(done.message);
        const { bytes, report, problems, warnings } = done;
        session.result = { kind: 'adapt', bytes, problems, warnings };
        return ok({
            problemas: problems.map((p) => p.message), avisos: warnings.map((w) => w.message),
            conversao: report.alreadyOptimized ? 'EPUB já optimizado: fica tal e qual' : {
                documentos: report.documents, notas: report.notes, classesSemAlvo: report.missing,
                imagensRenomeadas: report.renamedImages, acessibilidade: report.accessibility,
                estilos: report.styles.slice(0, 40).map((s) => `${s.original} (${s.count}) → ${s.editor.map(([cls, n]) => `${cls || 'p'} ${n}`).join(', ')}`),
            },
            textosAlternativos: Object.keys(session.alts).length,
        });
    },
};

const clean: Tool = {
    name: 'clean_indesign',
    async run(input, { session, offerClean }) {
        if (!session) return fail(NO_FILE);
        const meta = metadataOf(input);
        if (typeof meta === 'string') return fail(meta);
        const replacements = replacementsOf(input);
        if (typeof replacements === 'string') return fail(replacements);
        const opts = { replacements, joinLineBreaks: input.join_line_breaks === true, moveEndnotes: input.move_endnotes === true || input.drop_unlinked_notes === true, dropUnlinkedNotes: input.drop_unlinked_notes === true, alts: Object.keys(session.alts).length ? session.alts : undefined, ...meta };
        // nunca optimiza sem o "Aprovar" do utilizador, e só com as opções que ele aprovou
        const key = JSON.stringify(opts);
        if (session.cleanApproved !== key) {
            // um texto que não existe falha já aqui, não depois de o utilizador aprovar
            if (replacements.length) try { await replaceText(session.bytes, replacements); } catch (e) { return fail((e as Error).message); }
            const plan = await previewClean(session.bytes, opts);
            offerClean({ key, plan });
            return ok({ pendente: 'nada foi alterado: o plano está no painel à espera do "Aprovar" do utilizador; volta a chamar clean_indesign com os mesmos argumentos depois de ele aprovar', plano: plan });
        }
        const done = await cleanAndVerify(session.bytes, opts).catch((e: Error) => e);
        if (done instanceof Error) return fail(done.message);
        const { bytes, report, problems, warnings } = done;
        session.result = { kind: 'clean', bytes, problems, warnings };
        return ok({
            problemas: problems.map((p) => p.message), avisos: warnings.map((w) => w.message),
            limpeza: { documentos: report.documents, fontesRetiradas: report.fonts, imagensRenomeadas: report.renamedImages, acessibilidade: report.accessibility },
            textosAlternativos: Object.keys(session.alts).length,
        });
    },
};

const notes: Tool = {
    name: 'move_endnotes_indesign',
    async run(input, { session }) {
        if (!session) return fail(NO_FILE);
        const { bytes, endnotes, warnings } = await moveEndnotesOnly(session.bytes, { dropUnlinked: input.drop_unlinked_notes === true });
        if (!endnotes) return ok({ resultado: 'não há notas no fim do livro para mover' });
        if (!endnotes.ok) return ok({ resultado: 'nada movido', motivo: endnotes.reason });
        session.result = { kind: 'notes', bytes, problems: [], warnings };
        return ok({ movidas: endnotes.notes, avisos: warnings.map((w) => w.message), nota: 'só as notas mudaram de sítio; o resto do livro fica como estava' });
    },
};

const fix: Tool = {
    name: 'fix_indesign',
    async run(_input, { session }) {
        if (!session) return fail(NO_FILE);
        // corrige o anexo (para uma optimização/adaptação posterior não trazer o erro de volta) e o último resultado
        const source = await removeBrokenLinks(session.bytes);
        const current = session.result ? await removeBrokenLinks(session.result.bytes) : source;
        if (!current.removed.length) return ok({ resultado: 'nada a corrigir automaticamente: não há ligações partidas' });
        session.bytes = source.bytes;
        session.result = { kind: 'fix', problems: [], warnings: [], ...session.result, bytes: current.bytes };
        return ok({ ligacoesRemovidas: current.removed, nota: 'só saiu a ligação (href); o texto e as imagens ficam. Valida de novo.' });
    },
};

/** O resultado de uma validação do servidor, como o modelo o lê; "ignorada" (ferramenta ausente) conta como não corrida. */
function digest(r: ValidationResult) {
    if (/ignorada/i.test(r.summary ?? '')) return { ok: false, naoCorreu: [...r.errors, ...r.warnings].map((w) => w.message).join('; ') || r.summary };
    const line = (i: ValidationResult['errors'][number]) => [i.rule, i.message].filter(Boolean).join(': ').slice(0, 300);
    return { ok: r.valid, erros: r.errors.length, avisos: r.warnings.length, exemplos: [...r.errors, ...r.warnings].slice(0, 15).map(line) };
}

const validate: Tool = {
    name: 'validate_indesign',
    async run(input, { session, api, signal }) {
        if (!session) return fail(NO_FILE);
        const type = input.type === undefined ? 'all' : input.type;
        if (type !== 'all' && !(INDESIGN_VALIDATIONS as readonly unknown[]).includes(type)) return fail(`type desconhecido: ${String(type)}`);
        if (input.of !== undefined && input.of !== 'original' && input.of !== 'result') return fail(`of desconhecido: ${String(input.of)}`);
        if (input.of === 'result' && !session.result) return fail('ainda não há resultado: optimiza (clean_indesign) ou adapta (convert_indesign) primeiro');
        const target = input.of === 'original' || !session.result ? null : session.result;
        const kinds = type === 'all' ? INDESIGN_VALIDATIONS : [type as typeof INDESIGN_VALIDATIONS[number]];
        const file = new File([(target?.bytes ?? session.bytes) as Uint8Array<ArrayBuffer>], session.file.name, { type: 'application/epub+zip' });
        const out: Record<string, unknown> = { validado: target ? ({ clean: 'optimizado', adapt: 'adaptado ao editor', fix: 'corrigido', alt: 'com texto alternativo', notes: 'com as notas movidas' }[target.kind]) : 'original' };
        for (const kind of kinds) {
            signal?.throwIfAborted();
            try {
                if (kind === 'notes') {
                    const { issues, totalRefs, totalNotes } = validateFootnotes((await extractEpub(new File([await toAppNotes(target?.bytes ?? session.bytes) as Uint8Array<ArrayBuffer>], file.name))).html);
                    out.notes = { ok: !issues.length, notas: totalNotes, chamadas: totalRefs, problemas: issues.slice(0, 15).map((i) => `${i.message}${i.context ? ` «${i.context}»` : ''}`) };
                } else out[kind] = digest(await (kind === 'epub' ? api.validateEpub : api.validateAccessibility)(file, signal));
            } catch (e) {
                if (signal?.aborted) throw e;
                out[kind] = { ok: false, naoCorreu: (e as Error).message };
            }
        }
        return ok(out);
    },
};

const BATCH = 10; // o servidor aceita até 10 imagens por pedido

const describe: Tool = {
    name: 'describe_images',
    async run(input, { session, api, signal, offerAlts }) {
        if (!session) return fail(NO_FILE);
        session.forConversion = input.for_conversion === true;
        const pending = withoutAlt(await imagesOf(session));
        if (!pending.length) return ok({ resultado: 'todas as imagens já têm texto alternativo' });
        const language = await languageOf(session.bytes);
        const suggestions = new Map<string, AltSuggestion>();
        for (let i = 0; i < pending.length; i += BATCH) {
            signal?.throwIfAborted();
            const batch: Parameters<IndesignApi['describe']>[0] = [];
            for (const [k, image] of pending.slice(i, i + BATCH).entries()) {
                const url = URL.createObjectURL(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.type }));
                suggestions.set(image.path, { path: image.path, url, chapter: image.chapter, alt: '', decorative: false });
                const prepared = await api.prepareImage(image);
                if (prepared) batch.push({ id: String(i + k), chapter: image.chapter, before: image.before, after: image.after, ...prepared });
                else suggestions.get(image.path)!.error = 'formato que não é possível descrever';
            }
            if (!batch.length) continue;
            for (const r of await api.describe(batch, language, signal)) {
                const s = suggestions.get(pending[Number(r.id)].path)!;
                if ('error' in r) s.error = r.error; else Object.assign(s, { alt: r.alt, decorative: r.decorative });
            }
        }
        const list = [...suggestions.values()];
        offerAlts(list);
        return ok({ sugeridas: list.filter((s) => !s.error).length, semSugestao: list.filter((s) => s.error).map((s) => `${s.path}: ${s.error}`), nota: 'As sugestões estão no painel; o utilizador revê e aprova. Espera pela mensagem do sistema antes de converter.' });
    },
};

const SWAPPABLE = ['image/jpeg', 'image/png'];
const swap: Tool = {
    name: 'replace_image',
    async run(input, { session, api }) {
        if (!session) return fail(NO_FILE);
        const list = session.attachments ?? [];
        const attached = typeof input.file === 'string' ? list.find((a) => a.name === input.file) : list.at(-1);
        if (!attached) return fail('nenhuma imagem anexada: pede ao utilizador que anexe a imagem nova (botão 📎)');
        const images = await imagesOf(session);
        const target = typeof input.target === 'string' ? input.target : 'cover';
        const image = target === 'cover' ? images[0] : images.find((i) => i.path === target);
        if (!image) return fail(target === 'cover' ? 'o livro não tem imagem de capa' : `imagem não encontrada: ${target} (os caminhos estão em analyze_indesign → imagens.lista)`);
        let bytes = attached.bytes;
        if (attached.type !== image.type) { // o ficheiro do livro mantém o tipo: a imagem nova é re-codificada
            if (!SWAPPABLE.includes(image.type)) return fail(`a imagem a trocar é ${image.type || 'de tipo desconhecido'}: só se trocam JPEG e PNG`);
            const converted = await api.reencode(attached, image.type);
            if (!converted) return fail('o browser não consegue ler a imagem anexada');
            bytes = converted;
        }
        session.bytes = await replaceImage(session.bytes, image.path, bytes); // as ferramentas seguintes já partem do livro com a imagem nova
        session.images = undefined;
        session.result = { kind: 'fix', bytes: session.bytes, problems: [], warnings: [] };
        return ok({ trocada: image.path, por: attached.name, nota: 'O EPUB com a imagem trocada está no painel. Se já optimizaste ou adaptaste, volta a chamar essa ferramenta para a imagem entrar.' });
    },
};

const readCover: Tool = {
    name: 'read_cover',
    async run(_input, { session, api, signal }) {
        if (!session) return fail(NO_FILE);
        const cover = (await imagesOf(session))[0]; // listImages devolve primeiro as capas
        if (!cover) return ok({ resultado: 'o livro não tem imagem de capa' });
        const prepared = await api.prepareImage(cover);
        if (!prepared) return ok({ resultado: 'a capa tem um formato que não é possível ler' });
        return ok({ ...(await api.readCover(prepared, signal)), nota: 'Lido da imagem: propõe ao utilizador, não o apliques sem confirmação.' });
    },
};

// A mesma do editor: não lê o contexto do livro, só a pergunta.
const docs: Tool = { name: searchDocsTool.name, run: async (input) => searchDocsTool.run(input, undefined as never) };

export const INDESIGN_TOOLS: readonly Tool[] = [analyze, clean, convert, validate, notes, fix, describe, readCover, swap, docs];

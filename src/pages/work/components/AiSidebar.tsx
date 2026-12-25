import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { X, Send, Trash2, Check, ExternalLink, Undo2 } from 'lucide-react';
import type { useAiAssistant } from '../ai/useAiAssistant';
import { takeChoices } from '../ai/aiAgent';
import { STARTERS } from '../ai/starters';
import type { Suggestion } from '../ai/tools/aiTool';
import type { Card, StyleGroup } from '../ai/cards';
import { loadIgnored, saveIgnored } from '../ai/ignoredDiffs';
import { changeAction } from '../ai/tools/revertChange';
import { ProposalPreview } from './ProposalPreview';
import { charStyles, paragraphStyles } from '../../../utils/user-styles';
import { recallStep, recalled } from '../ai/promptHistory';
import { splitLinks, chapterLabel, type AppPlace } from '../ai/aiLinks';
import { ebooksApi } from '../../../api/ebooks-api';
import { reportToHtml } from '../ai/bookReportHtml';

type Ai = ReturnType<typeof useAiAssistant>;
/** Página do PDF de impressão a abrir: `pdf` = posição no ficheiro, `folio` = número impresso. */
export type PdfTarget = { pdf: number } | { folio: number };

// O modelo escreve **negrito**, `código` e [[cap:N,bloco:M]], [[pdf:N]] e [[pag:N]] e caminhos da app (botões que saltam para o sítio); o painel não é markdown, por isso só se desenham estas marcas.
const LINK_BTN = 'mx-0.5 inline-flex items-center rounded-md bg-surface hover:bg-slate-50 border border-slate-300 px-1.5 py-0.5 text-xs font-semibold text-slate-700 align-baseline';
const inline = (text: string, go?: (chapter: number, block?: number) => void, titles: string[] = [], goPdf?: (page: PdfTarget) => void, goPlace?: (place: AppPlace) => void): React.ReactNode[] =>
    splitLinks(text).flatMap((piece, k) => typeof piece === 'string'
        ? piece.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
            part.startsWith('**') ? <strong key={`${k}.${i}`}>{part.slice(2, -2)}</strong>
                : part.startsWith('`') && part.length > 2 ? <code key={`${k}.${i}`}>{part.slice(1, -1)}</code>
                    : part)
        : 'place' in piece
            ? [<button key={`l${k}`} onClick={() => goPlace?.(piece.place)} className={LINK_BTN}>{piece.label} ▸</button>]
        : 'chapter' in piece
            ? [<button key={`l${k}`} onClick={() => go?.(piece.chapter, piece.block)} title={titles[piece.chapter]?.replace(/^\[hidden\]/, '') || undefined} className={LINK_BTN}>
                {titles[piece.chapter] ? chapterLabel(titles[piece.chapter]) : `Cap. ${piece.chapter}`} ▸</button>]
            : [<button key={`l${k}`} onClick={() => goPdf?.(piece)} title="Abrir o PDF nesta página" className={LINK_BTN}>p. {'pdf' in piece ? piece.pdf : piece.folio} ▸</button>]);

const CASES_SHOWN = 2;
const STATE_ICON = { ok: '✔', falta: '✘', aviso: '⚠', info: 'ℹ' } as const;
const STATE_TONE = { ok: 'text-emerald-600', falta: 'text-rose-600', aviso: 'text-amber-600', info: 'text-slate-500' } as const;

const OK = <span className="text-emerald-600 w-4 shrink-0 text-center font-bold" aria-label="ok">✔</span>;
const BAD = <span className="text-rose-600 w-4 shrink-0 text-center font-bold" aria-label="problemas">✘</span>;

/** Os grupos de diferenças de estilo, todos marcados à partida: o botão propõe só os escolhidos. Um caso mal avaliado ignora-se (fica guardado por livro). */
const StyleChoice: React.FC<{ groups: StyleGroup[]; isbn: string; render: (text: string) => React.ReactNode; onFix: (only: string[], total: number) => void; disabled: boolean }> = ({ groups, isbn, render, onFix, disabled }) => {
    const [off, setOff] = useState<ReadonlySet<string>>(new Set());
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
    const [ignored, setIgnored] = useState<ReadonlySet<string>>(() => loadIgnored(isbn));
    const flip = (set: ReadonlySet<string>, v: string) => { const next = new Set(set); if (!next.delete(v)) next.add(v); return next; };
    const keep = (next: ReadonlySet<string>) => { setIgnored(next); saveIgnored(isbn, next); };
    // cartões guardados antes desta versão não têm `cases`
    const shown = groups.map((g) => ({ ...g, cases: (g.cases ?? []).filter((c) => !ignored.has(c.key)) })).filter((g) => g.cases.length);
    const chosen = shown.filter((g) => !off.has(g.why));
    const total = chosen.reduce((n, g) => n + g.cases.length, 0);
    const here = new Set(groups.flatMap((g) => (g.cases ?? []).map((c) => c.key)));
    const hidden = [...ignored].filter((k) => here.has(k)).length;
    return (
        <>
            {shown.map((g) => (
                <li key={g.why}>
                    <label className="flex gap-2 cursor-pointer">
                        <input type="checkbox" checked={!off.has(g.why)} onChange={() => setOff((now) => flip(now, g.why))} className="mt-0.5 shrink-0" />
                        <span className="min-w-0">
                            <span className="font-semibold">{g.why}</span><span className="text-slate-600"> ({g.cases.length})</span>
                            <span className="block text-slate-600">{[g.add.length && `acrescentar ${g.add.join(', ')}`, g.remove.length && `tirar ${g.remove.join(', ')}`].filter(Boolean).join('; ')}</span>
                        </span>
                    </label>
                    <ul className={`pl-6 ${open.has(g.why) ? 'max-h-60 overflow-y-auto' : ''}`}>
                        {g.cases.slice(0, open.has(g.why) ? undefined : CASES_SHOWN).map((c, i) => (
                            <li key={`${c.key}.${i}`} className="flex items-baseline gap-1 text-slate-500">
                                <span className="shrink-0">{render(`[[pdf:${c.page}]]`)}</span>
                                <span className="truncate min-w-0 flex-1">{c.text}</span>
                                <button onClick={() => keep(new Set([...ignored, c.key]))} title="Ignorar este caso" aria-label={`Ignorar o caso da página ${c.page}`} className="shrink-0 px-1 rounded hover:bg-slate-200 text-slate-500">✕</button>
                            </li>
                        ))}
                    </ul>
                    {g.cases.length > CASES_SHOWN && <button onClick={() => setOpen((now) => flip(now, g.why))} className={`${LINK_BTN} ml-6`}>{open.has(g.why) ? 'Mostrar menos' : `Ver todos (${g.cases.length})`}</button>}
                </li>
            ))}
            {hidden > 0 && <li className="text-slate-500">{hidden} {hidden === 1 ? 'caso ignorado' : 'casos ignorados'}. <button onClick={() => keep(new Set([...ignored].filter((k) => !here.has(k))))} className={LINK_BTN}>Repor</button></li>}
            {groups.length > 0 && <li><button onClick={() => onFix(chosen.map((g) => g.why), total)} disabled={disabled || !total} className="px-3 h-8 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50">Corrigir {total} {total === 1 ? 'selecionado' : 'selecionados'}</button></li>}
        </>
    );
};

/** O resultado de uma ferramenta desenhado pelo editor (o modelo só escreve a frase em cima): uma linha por item, com o sítio onde se resolve. */
const CardView: React.FC<{ card: Card; render: (text: string) => React.ReactNode; onGenerateAlt: () => void; onEditInfo: () => void; onEditCover: () => void; onFixStyles: (only: string[], total: number) => void; isbn: string; disabled: boolean }> = ({ card, render, onGenerateAlt, onEditInfo, onEditCover, onFixStyles, isbn, disabled }) => (
    <ul className="mt-2 flex flex-col gap-1.5 border-t border-slate-200 pt-2 text-xs">
        {card.kind === 'checklist' && card.items.map((it) => {
            // Cartões guardados antes dos botões (sem `acao`): Capa e Metadados ganham-nos; a Capa deixa o caminho da Home
            // (a ligação abria a janela da informação, não a da capa). Um item que está bem não tem botão: não há nada a resolver.
            const capa = it.item === 'Capa';
            const i = { ...it, acao: it.estado === 'ok' ? undefined : it.acao ?? (capa ? 'editar_capa' as const : it.item === 'Metadados' ? 'editar_info' as const : undefined), resolver: capa ? undefined : it.resolver };
            return (
            <li key={i.item} className="flex gap-2">
                <span className={`${STATE_TONE[i.estado]} w-4 shrink-0 text-center font-bold`} aria-label={i.estado}>{STATE_ICON[i.estado]}</span>
                <span className="min-w-0">
                    <span className="font-semibold">{i.item}</span>
                    {i.detalhe && <span className="text-slate-600"> — {i.detalhe}</span>}
                    {i.resolver && <span className="block text-slate-500">{render(i.resolver)}</span>}
                    {i.acao === 'gerar_alt' && <span className="block mt-1.5"><button onClick={onGenerateAlt} disabled={disabled} className={`${LINK_BTN} ml-0 disabled:opacity-50`}>Gerar texto alternativo ▸</button></span>}
                    {i.acao === 'editar_info' && <span className="block mt-1.5"><button onClick={onEditInfo} className={`${LINK_BTN} ml-0`}>Editor de Informação ▸</button></span>}
                    {i.acao === 'editar_capa' && <span className="block mt-1.5"><button onClick={onEditCover} className={`${LINK_BTN} ml-0`}>Editor de Capa ▸</button></span>}
                </span>
            </li>
            );
        })}
        {card.kind === 'validations' && card.results.map((r) => (
            <li key={r.name} className="flex gap-2">
                {r.ok ? OK : BAD}
                <span className="min-w-0">
                    <span className="font-semibold">{r.name}</span>
                    <span className="text-slate-600"> — {r.error ?? (r.ok ? 'sem problemas' : `${r.problems} ${r.problems === 1 ? 'problema' : 'problemas'}`)}</span>
                    {r.groups.map((g) => <span key={g.rule + g.severity} className="block text-slate-500"><code>{g.rule}</code> ({g.count}) — {g.brief}</span>)}
                </span>
            </li>
        ))}
        {card.kind === 'styles' && <StyleChoice groups={card.groups} isbn={isbn} render={render} onFix={onFixStyles} disabled={disabled} />}
        {card.kind === 'styles' && card.emphasis && (
            <li>
                <span className="font-semibold">Negrito/itálico dentro do texto</span><span className="text-slate-600"> ({card.emphasis.length}), a corrigir à mão</span>
                <ul className="mt-1 flex flex-col gap-1 max-h-60 overflow-y-auto">
                    {card.emphasis.map((e, i) => (
                        <li key={i} className="flex items-baseline gap-1 text-slate-600">
                            <span className="shrink-0">{render(`[[pdf:${e.page}]]`)}</span>
                            <span className="min-w-0">«{e.text}» <span className="text-slate-500">({e.what})</span></span>
                        </li>
                    ))}
                </ul>
            </li>
        )}
        {card.kind === 'counts' && card.rows.map((r) => (
            <li key={r.label} className="flex gap-2">{r.n ? BAD : OK}<span><span className="font-semibold">{r.label}</span><span className="text-slate-600"> — {r.n ? `${r.n} ${r.n === 1 ? 'falha' : 'falhas'}` : 'sem falhas'}</span></span></li>
        ))}
        {card.kind === 'counts' && card.skipped.length > 0 && <li className="text-slate-500">Não se fez: {card.skipped.join(', ')}.</li>}
        {card.kind === 'matches' && (card.hits.length === 0
            ? <li className="text-slate-500">Sem resultados para «{card.query}».</li>
            : <>
                {card.hits.map((h) => (
                    <li key={`${h.capitulo}.${h.bloco}`} className="min-w-0">{render(`[[cap:${h.capitulo},bloco:${h.bloco}]]`)}<span className="text-slate-600">{h.excerto}</span></li>
                ))}
                {card.total > card.hits.length && <li className="text-slate-500">Mostrados {card.hits.length} de {card.total} blocos.</li>}
            </>)}
    </ul>
);

/** Estilo novo da proposta, com o nome editável (a classe troca-se em todo o lado onde a proposta a usa). */
const NewStyleRow: React.FC<{ cls: string; body: string; onRename: (name: string) => string | null; disabled: boolean }> = ({ cls, body, onRename, disabled }) => {
    const kind = charStyles.isStyle(cls) ? charStyles : paragraphStyles;
    const [draft, setDraft] = useState<string | null>(null);
    const [error, setError] = useState('');
    const commit = () => {
        if (draft === null) return;
        const err = onRename(draft);
        setError(err ?? '');
        if (!err) setDraft(null);
    };
    return (
        <div className="text-xs text-slate-600 flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">Estilo novo</span>
                {kind === charStyles && <span className="text-text-muted">c-</span>}
                <input aria-label="Nome do estilo" value={draft ?? kind.label(cls)} disabled={disabled} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') { setDraft(null); setError(''); } }}
                    className="h-6 w-36 rounded border border-border bg-white px-1.5 font-mono outline-none focus:border-slate-400" />
                <span className="text-text-muted">{'{ '}{body}{' }'}</span>
            </div>
            {error && <span className="text-rose-600">{error}</span>}
        </div>
    );
};

/** Abre o relatório como página HTML noutro separador (grava-o no servidor para o endereço ser limpo). A janela abre já, no clique, para o browser não a bloquear. */
async function openReport(text: string, isbn: string) {
    const win = window.open('', '_blank');
    try {
        const { data } = await ebooksApi.saveReport(isbn, reportToHtml(text));
        if (win) win.location.href = data.url; else window.open(data.url, '_blank');
    } catch { win?.close(); }
}

const ICON = 'p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 transition-all';

export const AiSidebar: React.FC<{ ai: Ai; chapterTitles: string[]; onGoTo: (chapter: number, block?: number) => void; onGoToPdf: (page: PdfTarget) => void; onGoToPlace: (place: AppPlace) => void; onGenerateAlt: () => void; onEditCover: () => void; isbn: string; readOnly: boolean; onClearScope: () => void; onClose: () => void }> = ({ ai, chapterTitles, onGoTo, onGoToPdf, onGoToPlace, onGenerateAlt, onEditCover, isbn, readOnly, onClearScope, onClose }) => {
    const [text, setText] = useState('');
    // ↑/↓ recuperam os pedidos anteriores; `recall` = quantos para trás (null = o rascunho, guardado em `draft`).
    const [recall, setRecall] = useState<number | null>(null);
    const draft = useRef('');
    const [proposalView, setProposalView] = useState<'example' | 'code'>('example');
    const listRef = useRef<HTMLDivElement>(null);
    // A caixa cresce com o texto (até ao max-h da classe, depois faz scroll). Por JS porque `field-sizing` não existe em todos os browsers.
    const inputRef = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    }, [text]);
    // Ao chegar uma resposta (ou a proposta, ou um erro) a lista desce até ao fim.
    useEffect(() => { if (ai.lines.length === 0) ai.warm(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- só ao abrir
    useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [ai.lines, ai.draft, ai.proposal, ai.pendingRevert, ai.pendingCompress, ai.busy, ai.error]);
    // Painel vazio: o que o assistente sabe fazer; depois, os passos que as ferramentas oferecem
    const [starters, setStarters] = useState<readonly Suggestion[]>(STARTERS);
    useEffect(() => { let live = true; void ai.starters().then((s) => { if (live) setStarters(s); }); return () => { live = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps -- só ao abrir
    const options = ai.lines.length === 0 ? starters : ai.suggestions;
    const run = (s: Suggestion) => {
        if (s.go === 'gerar_alt') onGenerateAlt();
        else if (s.go) onGoToPlace(s.go);
        else void (s.direct ? ai.direct(s.prompt, s.direct) : ai.send(s.prompt));
    };
    const total = ai.proposal?.reports.reduce((n, r) => n + r.changed, 0) ?? 0;
    const changedOps = ai.proposal?.opResults.filter((o) => o.changed).length ?? 0;
    // Só com operações (ex. distribuir notas) não há nada para ilustrar: mostram-se logo os resumos, com as contagens.
    const hasExample = !!ai.proposal && (ai.proposal.styles.length > 0 || ai.proposal.edits.length > 0 || ai.proposal.reports.some((r) => r.samples.length > 0));
    const counts = !ai.proposal ? '' : ([[total, 'bloco', 'blocos'], [ai.proposal.styles.length, 'estilo novo', 'estilos novos'], [hasExample ? changedOps : 0, 'operação', 'operações'], [ai.proposal.edits.length, 'estilo alterado', 'estilos alterados'], [ai.proposal.removals.length, 'estilo apagado', 'estilos apagados']] as const).filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(' + ');
    // Se o pedido não correu (erro, cancelado), o texto volta à caixa para não ter de se reescrever (sem pisar o que entretanto se escreveu).
    // O texto que chega aos bocados: sem as opções já completas ([[opcao:…]]) nem uma ligação [[…]] ainda a meio
    const streaming = takeChoices(ai.draft).text.replace(/\[\[[^\]]*\]?$/, '');
    const submit = () => { const sent = text; if (sent.trim()) { void ai.send(sent).then((ok) => { if (!ok) setText((now) => now || sent); }); setText(''); setRecall(null); } };
    // ↑ no início da caixa (ou ↓ no fim) percorre os pedidos anteriores; noutro sítio as setas movem o cursor como sempre.
    const browse = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const dir = e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' ? 'down' : null;
        const el = e.currentTarget;
        if (!dir || e.shiftKey || el.selectionStart !== el.selectionEnd) return;
        if (dir === 'up' ? el.selectionStart !== 0 : el.selectionStart !== el.value.length || recall === null) return;
        const prompts = ai.lines.filter((l) => l.role === 'user').map((l) => l.text);
        const next = recallStep(prompts.length, recall, dir);
        if (next === recall) return;
        e.preventDefault();
        if (recall === null) draft.current = text;
        setRecall(next);
        const value = recalled(prompts, next, draft.current);
        setText(value);
        // o cursor fica no sítio de onde a seta seguinte continua (↑ no início, ↓ no fim), também em pedidos de várias linhas
        requestAnimationFrame(() => { const at = dir === 'up' ? 0 : value.length; el.setSelectionRange(at, at); });
    };

    return (
        <aside data-ai-sidebar aria-label="Bruno" className="fixed right-6 bottom-6 w-[420px] max-w-[calc(100vw-3rem)] h-[620px] max-h-[calc(100vh-var(--wp-header-h,57px)-2.5rem)] bg-surface rounded-2xl border border-border shadow-2xl overflow-hidden flex flex-col z-50">
            <div className="flex items-center justify-between px-5 py-3 border-b border-border">
                <span className="text-sm font-bold text-slate-700">Bruno</span>
                <div className="flex gap-1">
                    <button onClick={ai.reset} title="Nova conversa" aria-label="Nova conversa" className={`${ICON} hover:text-text-main`}><Trash2 size={16} /></button>
                    <button onClick={onClose} aria-label="Fechar" className={`${ICON} hover:text-text-main`}><X size={16} /></button>
                </div>
            </div>

            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3 text-sm">
                {ai.lines.length === 0 && (
                    <p className="text-text-muted">O que posso ajudar?</p>
                )}
                {ai.lines.map((l, i) => (
                    <div key={i} className={l.role === 'user' ? 'self-end max-w-[85%] rounded-xl bg-slate-700 text-white px-3 py-2 whitespace-pre-wrap' : 'self-start max-w-[90%] rounded-xl bg-slate-100 text-slate-800 px-3 py-2 whitespace-pre-wrap'}>{l.role === 'user' ? l.text : <>{inline(l.text, onGoTo, chapterTitles, onGoToPdf, onGoToPlace)}{l.card && <CardView card={l.card} render={(t) => inline(t, onGoTo, chapterTitles, onGoToPdf, onGoToPlace)} onGenerateAlt={onGenerateAlt} onEditInfo={() => onGoToPlace('metadata')} onEditCover={onEditCover} onFixStyles={(only, n) => void ai.direct(`Corrige os estilos escolhidos (${n})`, 'fix_styles', only)} isbn={isbn} disabled={readOnly || ai.busy} />}</>}</div>
                ))}
                {ai.busy && streaming && <div className="self-start max-w-[90%] rounded-xl bg-slate-100 text-slate-800 px-3 py-2 whitespace-pre-wrap">{inline(streaming, onGoTo, chapterTitles, onGoToPdf, onGoToPlace)}</div>}
                {ai.lastApplied && !ai.busy && (
                    <button onClick={() => void ai.revertLast()} disabled={readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : 'Desfazer esta alteração'}
                        className="self-start -mt-1 inline-flex items-center gap-1.5 px-3 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold disabled:opacity-50"><Undo2 size={13} />Reverter</button>
                )}
                {ai.busy && <p className="text-text-muted flex items-center gap-2">{ai.step || 'A trabalhar…'} <button onClick={ai.stop} className="px-2 h-6 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Parar</button></p>}
                {ai.error && <p className="text-rose-600">{ai.error}</p>}

                {!ai.busy && !ai.proposal && options.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {options.map((s) => (
                            <button key={s.label} onClick={() => run(s)} disabled={readOnly && s.edits}
                                className="px-3 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-50">{s.label}</button>
                        ))}
                    </div>
                )}

                {ai.report && (
                    <div className="rounded-xl border border-border p-3 flex flex-col gap-2">
                        <p className="text-xs text-slate-600"><span className="font-semibold">Relatório pronto</span> ({ai.report.split('\n').length} linhas)</p>
                        <div className="flex gap-2">
                            <button onClick={() => void openReport(ai.report!, isbn)} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold"><ExternalLink size={14} />Abrir página</button>
                        </div>
                    </div>
                )}

                {ai.pendingRevert && (
                    <div className="rounded-xl border border-border p-3 flex flex-col gap-2">
                        <p className="font-bold text-slate-700">{changeAction(ai.pendingRevert) === 'repor' ? 'Repor' : 'Reverter'}: {ai.pendingRevert.request}</p>
                        <p className="text-xs text-slate-600">{new Date(ai.pendingRevert.at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })} · {ai.pendingRevert.by}. O que editaste depois perde-se, mas o estado atual fica guardado no histórico.</p>
                        <div className="flex gap-2">
                            <button onClick={() => void ai.confirmRevert()} disabled={ai.busy || readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined}
                                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"><Undo2 size={14} />Confirmar</button>
                            <button onClick={ai.cancelRevert} disabled={ai.busy} className="px-3 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Cancelar</button>
                        </div>
                    </div>
                )}

                {ai.pendingCompress && (
                    <div className="rounded-xl border border-border p-3 flex flex-col gap-2">
                        <p className="font-bold text-slate-700">Comprimir todas as imagens do livro</p>
                        <p className="text-xs text-slate-600">Largura máxima {ai.pendingCompress.maxWidth} px, qualidade {ai.pendingCompress.quality}. Não se pode desfazer: as originais são substituídas.</p>
                        <div className="flex gap-2">
                            <button onClick={() => void ai.confirmCompress()} disabled={ai.busy || readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined}
                                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"><Check size={14} />Confirmar</button>
                            <button onClick={ai.cancelCompress} disabled={ai.busy} className="px-3 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Cancelar</button>
                        </div>
                    </div>
                )}

                {ai.proposal && (
                    <div className="rounded-xl border border-border p-3 flex flex-col gap-2">
                        <p className="font-bold text-slate-700">Proposta{counts && `: ${counts}`}</p>
                        {hasExample && <div className="flex gap-1 text-xs font-bold">
                            {(['example', 'code'] as const).map((v) => (
                                <button key={v} onClick={() => setProposalView(v)} className={`px-2.5 h-6 rounded-md ${proposalView === v ? 'bg-slate-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{v === 'example' ? 'Exemplo' : 'Código'}</button>
                            ))}
                        </div>}
                        {hasExample && proposalView === 'example' && ai.previewCss && <ProposalPreview proposal={ai.proposal} css={ai.previewCss} />}
                        {ai.proposal.styles.map((s) => (
                            <NewStyleRow key={s.cls} cls={s.cls} body={s.body} disabled={ai.busy} onRename={(name) => ai.renameStyle(s.cls, name)} />
                        ))}
                        {(!hasExample || proposalView === 'code') && <>
                        {ai.proposal.opResults.filter((o) => o.changed).map((o, i) => (
                            <p key={i} className="text-xs text-slate-600 whitespace-pre-line"><span className="font-semibold">{o.label}</span>: {o.summary}</p>
                        ))}
                        {ai.proposal.removals.map((cls) => (
                            <p key={cls} className="text-xs text-slate-600"><span className="font-semibold">Apagar estilo</span> <code>.{cls}</code> <span className="text-text-muted">(ninguém o usa)</span></p>
                        ))}
                        {ai.proposal.edits.map((e) => (
                            <p key={e.cls} className="text-xs text-slate-600"><span className="font-semibold">Alterar estilo</span> <code>{e.selector}</code>: <span className="text-rose-600">{e.before || '(sem regra)'}</span> → <span className="text-emerald-700">{e.after || '(vazio)'}</span></p>
                        ))}
                        {ai.proposal.reports.map((r, i) => r.changed > 0 && (
                            <div key={i} className="text-xs text-slate-600">
                                <p className="font-semibold">Regra {i + 1}: {r.changed} em {r.chapters.length} {r.chapters.length === 1 ? 'capítulo' : 'capítulos'}</p>
                                {r.samples.map((s, j) => (
                                    <pre key={j} className="mt-1 whitespace-pre-wrap break-words rounded bg-slate-50 p-2"><span className="text-rose-600">{s.before}</span>{'\n'}<span className="text-emerald-700">{s.after || '(removido)'}</span></pre>
                                ))}
                            </div>
                        ))}
                        </>}
                        <div className="flex gap-2 pt-1">
                            <button onClick={() => void ai.apply()} disabled={ai.busy || readOnly} title={readOnly ? 'Modo leitura — outro utilizador está a editar' : undefined}
                                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"><Check size={14} />Aplicar</button>
                            <button onClick={ai.discard} disabled={ai.busy} className="px-3 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">Descartar</button>
                        </div>
                    </div>
                )}
            </div>

            {ai.scoped && (
                <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700">
                    <span className="min-w-0 flex-1 truncate"><b>{ai.scoped.texts.length === 1 ? 'Só o bloco destacado' : `Só os ${ai.scoped.texts.length} blocos destacados`}</b> no editor</span>
                    <button onClick={onClearScope} aria-label="Pedir para o livro todo" title="Pedir para o livro todo" className="shrink-0 p-0.5 rounded hover:bg-slate-200"><X size={12} /></button>
                </div>
            )}
            <div className="p-3 border-t border-border flex gap-2">
                <textarea aria-label="Mensagem para o Bruno" ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); setRecall(null); }} rows={1} placeholder={ai.scoped ? (ai.scoped.texts.length === 1 ? 'O que queres alterar neste bloco?' : 'O que queres alterar nestes blocos?') : 'O que queres alterar no livro?'}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } else browse(e); }}
                    className="placeholder:text-slate-500 flex-1 max-h-36 resize-none rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-slate-400" />
                <button onClick={submit} disabled={ai.busy || !text.trim()} aria-label="Enviar" className="self-center shrink-0 h-[38px] w-11 flex items-center justify-center rounded-lg bg-slate-700 hover:bg-slate-800 text-white disabled:opacity-50"><Send size={15} /></button>
            </div>
        </aside>
    );
};

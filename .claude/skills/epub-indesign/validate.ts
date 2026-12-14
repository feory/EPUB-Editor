// Validação do EPUB convertido: notas (o validador da app, sobre o HTML que a app importaria), EPUBCheck e ACE.
// Só CLI. Uma validação que não consegue correr conta como falha, nunca como "ok".
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { extractEpub } from '../../../src/services/import/epub-importer';
import { validateFootnotes } from '../../../src/services/validation/footnote-validator';
import { toAppNotes } from '../../../src/services/indesign/commands';
import { EPUBCHECK_JAR } from '../../../server/config.js';

async function notes(epubPath: string) {
    const { html } = await extractEpub(new File([await toAppNotes(readFileSync(epubPath)) as Uint8Array<ArrayBuffer>], basename(epubPath)));
    const { issues, totalRefs, totalNotes } = validateFootnotes(html);
    console.log(`${issues.length ? '✗' : '✓'} Notas: ${totalNotes} notas, ${totalRefs} chamadas, ${issues.length} problemas`);
    for (const i of issues) console.log(`    ${i.message}${i.context ? `  «${i.context}»` : ''}`);
    return !issues.length;
}

function epubcheck(epubPath: string) {
    if (!Bun.which('java')) { console.log('✗ EPUBCheck: o java não está no PATH (instalar um JRE)'); return false; }
    const p = Bun.spawnSync(['java', '-jar', EPUBCHECK_JAR, epubPath]);
    const lines = `${p.stdout}${p.stderr}`.split('\n').filter(l => /^(FATAL|ERROR|WARNING)/.test(l));
    const ok = p.exitCode === 0;
    console.log(`${ok ? '✓' : '✗'} EPUBCheck: ${lines.length} erros/avisos${ok || lines.length ? '' : ` — ${p.stderr}`}`);
    for (const l of lines) console.log(`    ${l}`);
    return ok;
}

function ace(epubPath: string) {
    if (!Bun.which('ace')) { console.log('✗ ACE: o comando `ace` não está no PATH (npm i -g @daisy/ace)'); return false; }
    const dir = mkdtempSync(join(tmpdir(), 'ace-'));
    try {
        const p = Bun.spawnSync(['ace', '-o', dir, '--silent', epubPath]);
        let report;
        try { report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')); } catch {
            console.log(`✗ ACE: sem relatório — ${p.stderr}`);
            return false;
        }
        const found = new Map<string, number>(); // "impacto regra" → ocorrências
        for (const doc of report.assertions ?? []) {
            for (const a of doc.assertions ?? []) {
                if (a['earl:result']?.['earl:outcome'] === 'pass') continue;
                const key = `[${a['earl:test']?.['earl:impact'] ?? '?'}] ${a['earl:test']?.['dct:title'] ?? '?'}`;
                found.set(key, (found.get(key) ?? 0) + 1);
            }
        }
        const missing: string[] = (report['a11y-metadata']?.missing ?? []).filter((m: string) => !m.startsWith('a11y:certifi'));
        console.log(`${found.size ? '✗' : '✓'} ACE: ${[...found.values()].reduce((a, b) => a + b, 0)} problemas`);
        for (const [k, n] of found) console.log(`    ${n} × ${k}`);
        if (missing.length) console.log(`    ⚠ metadados de acessibilidade em falta: ${missing.join(', ')}`);
        return !found.size;
    } catch (e) {
        console.log(`✗ ACE não correu: ${(e as Error).message}`);
        return false;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

export async function validate(epubPath: string) {
    console.log(`\nValidação de ${epubPath}`);
    const results = [await notes(epubPath), epubcheck(epubPath), ace(epubPath)];
    if (results.includes(false)) process.exitCode = 1;
}

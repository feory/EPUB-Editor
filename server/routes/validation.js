import { existsSync, mkdirSync, rmSync, unlinkSync } from 'fs';
import { join } from 'path';
import { corsHeaders, jsonResponse } from '../response.js';
import { DATA_DIR, EPUBCHECK_JAR, TEMP_DIR } from '../config.js';

// Um EPUBCheck/Ace pendurado prendia o pedido para sempre; morto a meio, o output vinha vazio e o livro saía "válido".
// Abaixo dos 255 s de idleTimeout do servidor (index.js) e a contar com a espera pela vez: acima disso o browser só via a ligação cair.
const TOOL_TIMEOUT_MS = 4 * 60_000;
// Cada validação é um Java ou um Ace com Electron (centenas de MB): no máximo 2 ao mesmo tempo, as outras esperam a vez.
export function createLimit(max) {
  let running = 0;
  const waiting = [];
  return async (task) => {
    if (running >= max) await new Promise((resolve) => waiting.push(resolve)); // quem acorda herda o lugar
    else running++;
    try { return await task(); }
    finally { const next = waiting.shift(); if (next) next(); else running--; }
  };
}
const limit = createLimit(2);

/** Corre a ferramenta (na sua vez) e devolve o processo terminado e o que escreveu. */
export const runTool = (cmd, timeoutMs = TOOL_TIMEOUT_MS) => {
  const deadline = Date.now() + timeoutMs;
  return limit(async () => {
    const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", timeout: Math.max(1, deadline - Date.now()) });
    const [stdout, stderr] = await Promise.all([Bun.readableStreamToText(proc.stdout), Bun.readableStreamToText(proc.stderr)]);
    await proc.exited;
    return { proc, stdout, stderr };
  });
};

const timedOut = (proc, tool) => proc.signalCode && new Error(`${tool} excedeu ${TOOL_TIMEOUT_MS / 60_000} minutos e foi interrompido`);

// Ferramenta ausente: o livro NÃO foi verificado, por isso nunca sai "válido".
const notRun = (req, message, summary) => jsonResponse({
  valid: false, errors: [{ message }], warnings: [], summary, timestamp: new Date().toISOString(),
}, req, corsHeaders);

/** Saída do EPUBCheck → erros e avisos. Falhar sem nenhum erro legível (Java sem memória, jar estragado) é exceção, não um livro válido. */
export function parseEpubcheck(exitCode, text) {
  const errors = [], warnings = [];
  for (const l of text.split('\n')) {
    const line = l.trim();
    if (line.startsWith('ERROR') || line.includes('ERROR('))
      errors.push({ message: line.replace(/^ERROR[:\s]*/, '').trim() });
    else if (line.startsWith('WARNING') || line.includes('WARNING('))
      warnings.push({ message: line.replace(/^WARNING[:\s]*/, '').trim() });
    else if (line.includes('FATAL'))
      errors.push({ message: line.replace(/^FATAL[:\s]*/, '').trim() });
  }
  if (exitCode !== 0 && errors.length === 0) throw new Error(`EPUBCheck falhou (código ${exitCode}): ${text.trim().slice(0, 300)}`);
  return { errors, warnings };
}

export async function validate(req) {
  const formData = await req.formData();
  const epubFile = formData.get('epub');
  if (!epubFile) return Response.json({ error: "No file" }, { status: 400, headers: corsHeaders });

  const tempPath = join(TEMP_DIR, `val_${Date.now()}_${Math.random().toString(36).slice(2)}.epub`);

  try {
    if (!existsSync(EPUBCHECK_JAR)) {
      console.error('[EPUBCheck] JAR não encontrado em:', EPUBCHECK_JAR);
      return notRun(req, "EPUBCheck não encontrado. Validação ignorada.", "Validação ignorada (ferramenta ausente).");
    }

    await Bun.write(tempPath, epubFile);
    console.log('[EPUBCheck] Validando EPUB 3.4:', tempPath);

    const { proc, stdout, stderr } = await runTool(["java", "-jar", EPUBCHECK_JAR, tempPath]);
    const killed = timedOut(proc, 'EPUBCheck');
    if (killed) throw killed;

    const text = stdout + stderr;
    console.log('[EPUBCheck] Output:', text.substring(0, 500));

    const { errors, warnings } = parseEpubcheck(proc.exitCode, text);

    const isValid = errors.length === 0;
    console.log(`[EPUBCheck] ${isValid ? 'VÁLIDO' : 'INVÁLIDO'} - ${errors.length} erros, ${warnings.length} avisos`);

    return jsonResponse({
      valid: isValid, errors, warnings,
      summary: isValid ? "EPUB 3.4 conforme e válido." : "EPUB não conforme com EPUB 3.4 - erros detectados.",
      timestamp: new Date().toISOString(),
    }, req, corsHeaders);
  } catch (err) {
    console.error('[EPUBCheck] Erro durante validação:', err);
    if (err.message.includes("Executable not found") || err.message.includes("ENOENT")) {
      return notRun(req, "Java não encontrado. Instale Java para validação EPUB.", "Validação ignorada (Java ausente).");
    }
    return Response.json({ error: "EpubCheck failed", details: err.message }, { status: 500, headers: corsHeaders });
  } finally {
    try { if (existsSync(tempPath)) unlinkSync(tempPath); } catch {}
  }
}

/** `isbn` null = EPUB ainda sem livro (assistente da Importação InDesign): o relatório vai para a pasta temporária. */
export async function validateAccessibility(req, isbn = null) {
  const formData = await req.formData();
  const epubFile = formData.get('epub');
  if (!epubFile) return Response.json({ error: "No file" }, { status: 400, headers: corsHeaders });

  const tempPath = join(TEMP_DIR, `ace_${Date.now()}_${Math.random().toString(36).slice(2)}.epub`);
  const aceReportsDir = isbn ? join(DATA_DIR, isbn, 'ace-reports') : join(TEMP_DIR, 'ace-reports');
  if (!existsSync(aceReportsDir)) mkdirSync(aceReportsDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outputDir = join(aceReportsDir, `report_${timestamp}`);

  try {
    await Bun.write(tempPath, epubFile);
    console.log('[Ace] Validando acessibilidade:', tempPath);
    console.log('[Ace] Relatório será guardado em:', outputDir);

    const { proc, stdout, stderr } = await runTool(["ace", "-o", outputDir, tempPath, "--silent"]);
    const killed = timedOut(proc, 'Ace');
    if (killed) throw killed;

    const reportPath = join(outputDir, 'report.json');
    if (!existsSync(reportPath)) {
      console.error('[Ace] Relatório não foi gerado');
      return jsonResponse({
        valid: false,
        errors: [{ message: "Ace não conseguiu gerar relatório. " + (stderr || stdout) }],
        warnings: [], summary: "Erro na validação de acessibilidade.",
        timestamp: new Date().toISOString(),
      }, req, corsHeaders);
    }

    const report = await Bun.file(reportPath).json();
    console.log('[Ace] Total de assertions:', report.assertions?.length || 0);

    const errors = [], warnings = [];

    if (Array.isArray(report.assertions)) {
      let failedAssertions = 0, totalIssues = 0;
      for (const assertion of report.assertions) {
        const outcome = assertion['earl:result']?.['earl:outcome'];
        if (outcome !== 'fail' && outcome !== 'cantTell') continue;
        failedAssertions++;
        for (const issue of (assertion.assertions || [])) {
          totalIssues++;
          const test = issue['earl:test'] || {};
          const result = issue['earl:result'] || {};
          const impact = test['earl:impact'] || 'moderate';
          const pointer = result['earl:pointer'] || result.pointer || {};
          const relatedNodes = issue.relatedNodes || [];
          const html = pointer.html || issue.html || result.html || relatedNodes[0]?.html || '';
          const problemData = {
            rule: test['dct:title'] || 'Unknown issue',
            description: result['dct:description'] || test['dct:description'] || 'No description',
            message: result['dct:description'] || test['dct:description'] || 'No description',
            impact: outcome === 'cantTell' ? 'best-practice' : impact,
            file: assertion['earl:testSubject']?.url || 'unknown file',
            outcome,
            location: pointer.cfi || pointer.css || pointer.xpath || pointer['#text'] || (issue.target?.join(' > ') ?? null),
            html: html || null,
            context: pointer.context || issue.context || null,
            target: issue.target || null,
          };
          if (outcome === 'cantTell' || (impact !== 'critical' && impact !== 'serious'))
            warnings.push(problemData);
          else
            errors.push(problemData);
        }
      }
      console.log('[Ace] Assertions falhadas:', failedAssertions, '| Problemas:', totalIssues);
    }

    const certificationMetadata = ['a11y:certifiedBy', 'a11y:certifierCredential', 'a11y:certifierReport'];
    const relevantMissing = ((report['a11y-metadata'] || {}).missing || []).filter(m => !certificationMetadata.includes(m));
    if (relevantMissing.length > 0) {
      warnings.push({
        message: `Metadados de acessibilidade ausentes: ${relevantMissing.join(', ')}`,
        description: `Metadados de acessibilidade ausentes: ${relevantMissing.join(', ')}`,
        impact: 'moderate', file: 'Package Document', rule: 'accessibility-metadata',
      });
    }

    const isValid = errors.length === 0;
    const totalIssues = errors.length + warnings.length;
    console.log(`[Ace] ${isValid ? 'ACESSÍVEL' : 'COM PROBLEMAS'} - ${errors.length} erros, ${warnings.length} avisos`);

    return jsonResponse({
      valid: isValid, errors, warnings,
      summary: isValid ? "EPUB acessível conforme WCAG." : `${totalIssues} problema(s) de acessibilidade encontrado(s).`,
      timestamp: new Date().toISOString(),
      aceVersion: report['@context'] || 'unknown',
    }, req, corsHeaders);
  } catch (err) {
    console.error('[Ace] Erro durante validação:', err);
    if (err.message.includes("Executable not found") || err.message.includes("ENOENT")) {
      return notRun(req, "Ace não encontrado. Instale @daisy/ace para validação de acessibilidade.", "Validação de acessibilidade ignorada (ferramenta ausente).");
    }
    return Response.json({ error: "Ace failed", details: err.message }, { status: 500, headers: corsHeaders });
  } finally {
    try {
      if (existsSync(tempPath)) { unlinkSync(tempPath); console.log('[Ace] EPUB temporário removido'); }
      if (existsSync(outputDir)) { rmSync(outputDir, { recursive: true, force: true }); console.log('[Ace] Relatório removido'); }
    } catch (cleanupErr) {
      console.error('[Ace] Erro ao limpar:', cleanupErr);
    }
  }
}

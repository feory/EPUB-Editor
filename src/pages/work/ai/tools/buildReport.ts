import { buildBookReport, reportCard } from '../bookReport';
import type { AiTool } from './aiTool';

/** "Prepara um relatório com todas as falhas": junta as verificações num texto que a interface oferece para abrir como página. Só lê o livro; demora (corre as validações). */
export const buildReportTool: AiTool = {
    name: 'build_report',
    async run(_input, { workspace, deliver, card }) {
        const report = await buildBookReport(workspace);
        deliver(report.text);
        card(reportCard(report));
        return { content: JSON.stringify({
            pronto: true,
            falhasPorSecao: report.counts,
            naoFeito: report.skipped,
            nota: 'O relatório (com cada falha, a localização e um excerto do texto) abre no botão "Abrir página" por baixo da tua resposta. A interface já mostra as falhas por secção em cartão: não as repitas nem copies o relatório. Responde com UMA frase (o total e o que pesa mais), diz o que não se fez (ex. sem PDF) e que o relatório se abre no botão.',
        }) };
    },
};

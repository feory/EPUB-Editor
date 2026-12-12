// O LIVRO ABERTO, visto pela IA: tudo o que o assistente e a revisão de texto alternativo precisam do
// editor, numa só interface. O seam tem dois adapters: `useAiWorkspace` (o editor, em produção) e `memoryWorkspace`
// (testWorkspace.ts, em memória, nos testes). Os métodos leem o livro NA HORA da chamada (nunca uma cópia tirada antes), por
// isso uma ferramenta que corre depois de uma alteração aplicada já a vê. No modo leitura nada é lido para a IA validar nem se
// altera: a regra vive nos adapters, num só sítio.
import type { AiChange } from '../../../api/ebooks-api';
import type { ValidationDigest, ValidationKind } from '../../../utils/validation-digest';
import type { AiPlanInput } from './aiPlan';
import type { ApplyResult } from './aiTransaction';
import type { PublicationFacts } from './publicationChecklist';
import type { RuleBlock, SelectedBlocks } from './aiSelection';
import type { PageListAudit } from '../../../services/page-list/audit';
import type { PageLines } from '../../../services/page-list/alignment';
import type { TextAudit } from '../../../services/page-list/text-audit';
import type { FidelityAudit } from '../../../services/page-list/fidelity-audit';
import type { PdfStyles } from '../../../services/page-list/pdf-styles';

export interface AiWorkspace {
    /** O título do livro (para cabeçalhos de relatório). */
    title(): string;
    /** As partes do livro (1:1 com os capítulos) e o CSS, como estão agora. */
    parts(): string[];
    css(): string;
    /** Os casos de estilo que o utilizador mandou ignorar neste livro (diffKey). */
    ignoredDiffs(): ReadonlySet<string>;
    language(): string;
    readOnly(): boolean;
    /** Aplica um plano (HTML + CSS juntos, ou nada) e diz o que aconteceu; rejeita se não conseguiu gravar a versão anterior. */
    apply(plan: AiPlanInput, request: string, summary?: string[]): Promise<ApplyResult>;
    /** O registo das alterações da IA no livro, mais recentes primeiro. */
    changes(): Promise<AiChange[]>;
    /** Repõe o livro como estava antes de uma alteração (revert) ou como estava quando foi revertida (restore). Devolvem se conseguiram. */
    revert(change: AiChange): Promise<boolean>;
    restore(change: AiChange): Promise<boolean>;
    /** Corre uma validação e devolve o resumo; null se não foi possível (falhou, ou modo leitura). */
    validate(kind: ValidationKind): Promise<ValidationDigest | null>;
    /** Corre em segundo plano, sem avisos, as validações lentas (EPUBCheck, ACE): o resultado fica em cache para a lista de verificação e o relatório. */
    warmValidations(): void;
    /** Há um PDF de impressão carregado para este livro (sem o ler). */
    hasPdf(): Promise<boolean>;
    /** Os dados do livro para a lista de verificação antes de exportar; null se não foi possível. */
    publicationFacts(): Promise<PublicationFacts | null>;
    /** Cruza o PDF de impressão com os marcadores de página do livro; null se não há PDF carregado ou não foi possível lê-lo. */
    pageListAudit(): Promise<PageListAudit | null>;
    /** As páginas do PDF sem marcador, com as linhas que o livro também tem (o que fix_page_list precisa); null sem PDF. */
    pageLines(): Promise<PageLines[] | null>;
    /** A geometria e o estilo (margens, recuos, negrito/itálico, tamanhos) do PDF de impressão, o que fix_styles e check_styles comparam com o livro; null sem PDF. */
    pdfStyles(): Promise<PdfStyles | null>;
    /** Compara o texto do livro com o do PDF de impressão (o que falta de cada lado); null sem PDF. */
    textAudit(): Promise<TextAudit | null>;
    /** O negrito/itálico dentro do texto e as imagens do PDF que o livro não tem (ver auditFidelity); null sem PDF. */
    fidelityAudit(): Promise<FidelityAudit | null>;
    /** Comprime as imagens do livro no servidor (reduz a largura e recodifica; sem volta atrás); null se não foi possível (modo leitura, ou falhou). */
    compressImages(opts: { maxWidth?: number; quality?: number }): Promise<{ total: number; compressed: number; before: number; after: number; maxWidth: number; quality: number } | null>;
    /** Onde estão os blocos selecionados no editor, nas partes do livro; null se já não se encontram. */
    locate(selection: SelectedBlocks): RuleBlock | null;
}

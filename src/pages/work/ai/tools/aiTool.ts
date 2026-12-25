// Uma ferramenta do assistente: o que o modelo pode pedir ao editor. Cada uma é um módulo com esta interface; `runAgent` só
// as despacha por nome (ver index.ts). O schema que o modelo vê vive em shared/ai-contract.js; server/ai-contract.test.js
// garante que os nomes são os mesmos dos dois lados.
import type { BookRule, RuleReport } from '../../../../utils/book-rules';
import type { PlannedStyle, PlannedEdit } from '../../../../utils/book-styles';
import type { AiWorkspace } from '../aiWorkspace';
import type { RuleBlock } from '../aiSelection';
import type { BookOp, OpResult } from '../aiPlan';
import type { AiChange } from '../../../../api/ebooks-api';
import type { Card } from '../cards';
import type { AppPlace } from '../aiLinks';
import type { DirectTool } from '../directRun';
import type { CompressChoice } from './compressImages';

/** A proposta do modelo: o que mudaria no livro, simulado; só se aplica quando o utilizador carrega em Aplicar. */
export interface Proposal { styles: PlannedStyle[]; edits: PlannedEdit[]; /** Estilos do utilizador a apagar. */ removals: string[]; rules: BookRule[]; ops: BookOp[]; opResults: OpResult[]; reports: RuleReport[]; structure?: string }

/** Um passo seguinte que o painel oferece como botão: `prompt` é o pedido que se envia ao carregar. */
export interface Suggestion { label: string; prompt: string; /** Propõe alterações ao livro: desativado em modo leitura. */ edits?: true; /** Corre no editor sem o modelo (ver directRun.ts). */ direct?: DirectTool; /** Em vez de pedir ao modelo, abre algo da app: um sítio (shared/app-places.js) ou o gerador de texto alternativo. */ go?: AppPlace | 'gerar_alt' }

export interface ToolResult { content: string; is_error?: true }

export interface ToolContext {
    /** O livro aberto: as ferramentas leem-no na hora de cada chamada. */
    workspace: AiWorkspace;
    /** Só estes blocos: as regras ficam limitadas a eles e as operações (que mexem no livro todo) recusam-se. */
    scope: RuleBlock | null;
    /** A ferramenta que simula alterações diz aqui qual é a proposta atual (null = nenhuma válida). */
    propose(proposal: Proposal | null): void;
    /** A ferramenta que prepara um relatório entrega aqui o texto: a interface oferece-o para abrir como página. */
    deliver(report: string): void;
    /** Pede ao utilizador que confirme reverter (ou repor) esta alteração. */
    offerRevert(change: AiChange): void;
    /** Pede ao utilizador que confirme comprimir as imagens (não se desfaz). */
    offerCompress(choice: CompressChoice): void;
    /** A ferramenta mostra o seu resultado num cartão do painel, desenhado pelo editor: o modelo não o reescreve. */
    card(card: Card): void;
    /** A ferramenta que encontra algo corrigível oferece aqui o passo seguinte (botão no painel, sem depender do modelo). */
    suggest(suggestion: Suggestion): void;
}

export interface AiTool {
    name: string;
    run(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> | ToolResult;
}

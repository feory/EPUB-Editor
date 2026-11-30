// O registo das ferramentas do assistente. Acrescentar uma = um módulo novo aqui + a sua entrada em shared/ai-contract.js
// (server/ai-contract.test.js falha se os nomes divergirem).
import type { AiTool } from './aiTool';
import { surveyBookTool } from './surveyBook';
import { previewRulesTool } from './previewRules';
import { runValidationTool } from './runValidation';
import { checkPublicationTool } from './checkPublication';
import { checkPageListTool } from './checkPageList';
import { checkStylesTool } from './checkStyles';
import { checkFiguresTool } from './checkFigures';
import { checkTextTool } from './checkText';
import { buildReportTool } from './buildReport';
import { searchDocsTool } from './searchDocs';
import { findTextTool } from './findText';
import { compressImagesTool } from './compressImages';
import { revertChangeTool } from './revertChange';

export const AI_TOOLS: readonly AiTool[] = [surveyBookTool, previewRulesTool, runValidationTool, checkPublicationTool, checkPageListTool, checkStylesTool, checkFiguresTool, checkTextTool, buildReportTool, searchDocsTool, findTextTool, compressImagesTool, revertChangeTool];

import { expect, test } from 'bun:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiSidebar } from './AiSidebar';
import type { ChecklistItem } from '../ai/publicationChecklist';

const draw = (items: ChecklistItem[]) => {
    const ai = { lines: [{ role: 'assistant', text: 'Veredicto.', card: { kind: 'checklist', items } }], draft: '', suggestions: [] } as unknown as ComponentProps<typeof AiSidebar>['ai'];
    const no = () => {};
    return renderToStaticMarkup(<AiSidebar ai={ai} chapterTitles={[]} onGoTo={no} onGoToPdf={no} onGoToPlace={no} onGenerateAlt={no} onEditCover={no} isbn="1" readOnly={false} onClearScope={no} onClose={no} />);
};

test('lista de verificação: os botões só aparecem nos itens com problema', () => {
    const pronto = draw([{ item: 'Metadados', estado: 'ok', acao: 'editar_info' }, { item: 'Capa', estado: 'ok' }]); // sem `acao`: cartão guardado antes dos botões
    expect(pronto).toContain('Metadados');
    expect(pronto).not.toContain('Editor de');
    const comFalhas = draw([{ item: 'Metadados', estado: 'aviso', acao: 'editar_info' }, { item: 'Capa', estado: 'falta', acao: 'editar_capa' }]);
    expect(comFalhas).toContain('Editor de Informação');
    expect(comFalhas).toContain('Editor de Capa');
});

// Só para bun (CLI do skill e testes): regista DOMParser/XMLSerializer do happy-dom como globais, que o
// browser já tem. Importar ANTES dos módulos da importação InDesign. A app (browser) nunca importa isto.
import { Window } from 'happy-dom';

const win = new Window();

// O parser XML do happy-dom falha onde o do browser não falha: rebenta com instruções de processamento
// (`<?ACE 7?>` do IDML: "not a valid name") e, com um `<?xpacket?>` dentro de CDATA (metadados XMP das
// imagens PDF ancoradas), corta o documento nesse ponto sem erro — a story principal de um livro lia
// 220 de 1207 parágrafos. Antes de lhe passar o XML: tira as PIs (os importadores ignoram-nas) e
// troca CDATA por texto escapado (mesmo textContent).
export class DOMParser extends win.DOMParser {
    parseFromString(source: string, type: Parameters<InstanceType<typeof win.DOMParser>['parseFromString']>[1]) {
        if (type === 'application/xml' || type === 'text/xml') {
            source = source
                .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
                .replace(/<\?(?!xml[\s?])[\s\S]*?\?>/g, '');
        }
        return super.parseFromString(source, type);
    }
}

// Node: html-cleaner compara `nodeType === Node.TEXT_NODE`; sem ele os testes só passavam se outro ficheiro o registasse antes.
Object.assign(globalThis, { XMLSerializer: win.XMLSerializer, Node: win.Node });
// Só de leitura: um teste que o troque pelo do happy-dom em bruto falha logo, em vez de perder o adaptador em silêncio
// (os testes correm no mesmo processo — o último a escrever o global ganhava para os ficheiros seguintes).
Object.defineProperty(globalThis, 'DOMParser', { value: DOMParser, writable: false, configurable: false });

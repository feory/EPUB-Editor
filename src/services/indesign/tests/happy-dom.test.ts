import { DOMParser } from '../happy-dom'; // a classe, não o global: outros testes trocam o global pelo happy-dom em bruto
import { test, expect } from 'bun:test';

test('adapter XML do bun: PIs do IDML e CDATA com <?xpacket?> não cortam o documento', () => {
    const xml = `<?xml version="1.0"?><Story><P>um</P><?ACE 7?><PDF><Contents><![CDATA[<?xpacket begin="" id="x"?><x:xmpmeta a="1 & 2"/><?xpacket end="w"?>]]></Contents></PDF><P>dois</P></Story>`;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(Array.from(doc.getElementsByTagName('P')).map(p => p.textContent)).toEqual(['um', 'dois']);
    expect(doc.getElementsByTagName('Contents')[0].textContent).toContain('<x:xmpmeta a="1 & 2"/>');
});

import { test, expect, afterAll } from 'bun:test';
import { rmSync, readdirSync } from 'fs';
import { join } from 'path';

// config.js exige JWT_SECRET ao ser importado
process.env.JWT_SECRET ??= 'test-secret';
const { saveContent, getContent } = await import('./routes/content.js');
const { DATA_DIR } = await import('./config.js');

const isbn = `test-dedupe-${process.pid}`;
afterAll(() => rmSync(join(DATA_DIR, isbn), { recursive: true, force: true }));

const save = (content) => saveContent(new Request('http://x/c', { method: 'POST', body: JSON.stringify({ content }) }), isbn).then(r => r.json());
const versions = () => readdirSync(join(DATA_DIR, isbn, 'history')).length;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('save igual à última versão não escreve outra; diferente escreve', async () => {
  const a = await save('UNCOMPRESSED:<p>a</p>');
  expect(a.message).toBe('Saved');
  expect(versions()).toBe(1);

  const again = await save('UNCOMPRESSED:<p>a</p>');
  expect(again.message).toBe('Unchanged');
  expect(again.filename).toBe(a.filename);
  expect(versions()).toBe(1);

  await wait(5); // nome com timestamp ao ms
  const b = await save('UNCOMPRESSED:<p>b</p>');
  expect(b.message).toBe('Saved');
  expect(versions()).toBe(2);
});

test('voltar a um texto antigo (≠ da última) conta como alteração', async () => {
  await wait(5);
  const r = await save('UNCOMPRESSED:<p>a</p>'); // última é "b"
  expect(r.message).toBe('Saved');
  expect(versions()).toBe(3);
});

test('getContent devolve a versão mais recente', async () => {
  const res = await getContent(new Request('http://x/c'), isbn, new URL('http://x/c'));
  expect((await res.json()).content).toBe('UNCOMPRESSED:<p>a</p>');
});

test('mesmo texto em gzip com cabeçalho (data) diferente também conta como igual', async () => {
  const { gzipSync } = await import('node:zlib');
  const gz = (t, mtime) => { const b = gzipSync(Buffer.from(t)); b.writeUInt32LE(mtime, 4); return b.toString('base64'); };
  await wait(5);
  const a = await save(gz('<p>gz</p>', 1000));
  expect(a.message).toBe('Saved');
  const again = await save(gz('<p>gz</p>', 2000));
  expect(again.message).toBe('Unchanged');
  expect(again.filename).toBe(a.filename);
  await wait(5);
  expect((await save(gz('<p>gz2</p>', 2000))).message).toBe('Saved');
});

test('gravar a partir de uma versão que já não é a última dá 409; o próprio separador não colide consigo', async () => {
  const as = (clientId, content, base) => saveContent(new Request('http://x/c', {
    method: 'POST', headers: { 'x-client-id': clientId }, body: JSON.stringify({ content, base }),
  }), isbn);
  await wait(5);
  const v1 = (await (await as('b', 'UNCOMPRESSED:<p>do B</p>')).json()).filename;
  await wait(5);
  expect((await as('a', 'UNCOMPRESSED:<p>velho</p>', 'content_antigo.html')).status).toBe(409);
  expect((await as('b', 'UNCOMPRESSED:<p>B outra vez</p>', 'content_antigo.html')).status).toBe(200); // resposta perdida
  await wait(5);
  expect((await as('a', 'UNCOMPRESSED:<p>A atualizado</p>', v1)).status).toBe(409); // v1 já não é a última
});

test('dois saves em simultâneo a partir da mesma versão: só um passa', async () => {
  const as = (clientId, content, base) => saveContent(new Request('http://x/c', {
    method: 'POST', headers: { 'x-client-id': clientId }, body: JSON.stringify({ content, base }),
  }), isbn);
  await wait(5);
  const base = (await (await as('c', 'UNCOMPRESSED:<p>base</p>')).json()).filename;
  await wait(5);
  const both = await Promise.all([as('x', 'UNCOMPRESSED:<p>X</p>', base), as('y', 'UNCOMPRESSED:<p>Y</p>', base)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
});

// Um corpo que só acaba de chegar quando `finish` é chamado (rede que caiu a meio do envio).
function stalled(book, content, clientId) {
  let finish;
  const body = new ReadableStream({ start(c) { finish = () => { c.enqueue(new TextEncoder().encode(JSON.stringify({ content }))); c.close(); }; } });
  const res = saveContent(new Request('http://x/c', { method: 'POST', body, headers: { 'x-client-id': clientId } }), book);
  return { res, finish };
}

test('um save com o envio parado não prende os seguintes, nem os substitui se chegar depois', async () => {
  const book = `${isbn}-parado`;
  const slow = stalled(book, 'UNCOMPRESSED:<p>antigo</p>', 'separador');
  const fast = saveContent(new Request('http://x/c', { method: 'POST', body: JSON.stringify({ content: 'UNCOMPRESSED:<p>novo</p>' }), headers: { 'x-client-id': 'separador' } }), book);
  expect(await Promise.race([fast.then(() => 'gravou'), wait(500).then(() => 'preso')])).toBe('gravou');

  await wait(5);
  slow.finish();
  expect((await slow.res).status).toBe(200);
  const latest = await (await getContent(new Request('http://x/c'), book, new URL('http://x/c'))).json();
  expect(latest.content).toBe('UNCOMPRESSED:<p>novo</p>');
  rmSync(join(DATA_DIR, book), { recursive: true, force: true });
});

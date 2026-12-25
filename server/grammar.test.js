// Cache de gramática: uma verificação do livro inteiro envia `keep` (todos os hashes em uso) e o servidor esquece o resto;
// uma verificação de um capítulo (sem `keep`) nunca apaga a cache dos outros.
import { test, expect } from 'bun:test';
import { uid, post } from './test-helpers.js';
import { saveGrammar, getGrammar } from './routes/grammar.js';
import { matchEbookRoute, bodyLimit } from './ebook-routes.js';

const cacheOf = async (isbn) => Object.keys((await getGrammar(new Request('http://x'), isbn).json()).cache).sort();

test('keep apaga da cache os hashes que o livro já não usa; sem keep nada sai', async () => {
  const isbn = uid('isbn');
  await saveGrammar(post({ cache: { a: [], b: [], c: [] }, matches: [] }), isbn);
  await saveGrammar(post({ cache: { d: [] }, matches: [] }), isbn); // capítulo: só acrescenta
  expect(await cacheOf(isbn)).toEqual(['a', 'b', 'c', 'd']);
  await saveGrammar(post({ cache: {}, matches: [], keep: ['a', 'd'] }), isbn); // livro inteiro
  expect(await cacheOf(isbn)).toEqual(['a', 'd']);
});

test('o resultado de um livro grande (1,2 M de caracteres de cache, 2500 problemas) guarda-se', async () => {
  const isbn = uid('isbn');
  const issue = { message: 'm'.repeat(300), offset: 1, length: 2 };
  const cache = Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`h${i}`, [{ ...issue, context: { text: 'c'.repeat(120), offset: 0, length: 2 } }]]));
  const body = { cache, matches: Object.values(cache).flat(), keep: Object.keys(cache) };
  expect(JSON.stringify(cache).length).toBeGreaterThan(1_140_000);
  expect(JSON.stringify(body).length).toBeLessThan(bodyLimit(matchEbookRoute('POST', ['grammar'])));
  expect((await saveGrammar(post(body), isbn)).status).toBe(200);
  expect((await cacheOf(isbn)).length).toBe(2500);
});

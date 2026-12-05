// Cache de gramática: uma verificação do livro inteiro envia `keep` (todos os hashes em uso) e o servidor esquece o resto;
// uma verificação de um capítulo (sem `keep`) nunca apaga a cache dos outros.
import { test, expect } from 'bun:test';
import { uid, post } from './test-helpers.js';
import { saveGrammar, getGrammar } from './routes/grammar.js';

const cacheOf = async (isbn) => Object.keys((await getGrammar(new Request('http://x'), isbn).json()).cache).sort();

test('keep apaga da cache os hashes que o livro já não usa; sem keep nada sai', async () => {
  const isbn = uid('isbn');
  await saveGrammar(post({ cache: { a: [], b: [], c: [] }, matches: [] }), isbn);
  await saveGrammar(post({ cache: { d: [] }, matches: [] }), isbn); // capítulo: só acrescenta
  expect(await cacheOf(isbn)).toEqual(['a', 'b', 'c', 'd']);
  await saveGrammar(post({ cache: {}, matches: [], keep: ['a', 'd'] }), isbn); // livro inteiro
  expect(await cacheOf(isbn)).toEqual(['a', 'd']);
});

import { test, expect } from 'bun:test';
import { parseEpubcheck } from './routes/validation.js';

test('EPUBCheck que falha sem erros legíveis não dá o livro como válido', () => {
  expect(() => parseEpubcheck(1, 'Error: Invalid or corrupt jarfile x.jar')).toThrow('EPUBCheck falhou');
  expect(parseEpubcheck(1, 'ERROR(RSC-005): a\nWARNING(X): b').errors).toHaveLength(1);
  expect(parseEpubcheck(0, 'No errors or warnings detected.').errors).toHaveLength(0);
});

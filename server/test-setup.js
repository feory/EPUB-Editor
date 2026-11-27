import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Corre antes de qualquer teste (bunfig.toml): a base de dados dos testes é em memória, nunca o ebooks.db real.
// Tem de ser aqui — database.js abre a base ao ser importado e o módulo é partilhado por todos os testes do processo.
process.env.EPUB_DB = ':memory:';
// Os ficheiros que os testes gravam vão para uma pasta temporária, nunca para data/.
process.env.EPUB_DATA = mkdtempSync(join(tmpdir(), 'epub-test-data-'));
process.env.JWT_SECRET ??= 'test-secret';

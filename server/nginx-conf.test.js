import { test, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';

// Uma location por regex ganha ao prefixo /api/: nenhuma pode apanhar um pedido à API.
test('nginx: as regras de ficheiros estáticos não apanham a API', () => {
  const conf = readFileSync(join(import.meta.dir, '..', 'nginx.conf'), 'utf8');
  const rules = [...conf.matchAll(/location ~\*? (\S+) \{/g)].map(([, r]) => new RegExp(r, 'i')).filter((r) => !r.source.includes('auth'));
  const hits = (path) => rules.some((r) => r.test(path));
  for (const path of ['/api/ebooks/9789720000000/history-style/style_2026.css', '/api/ebooks/9789720000000/images/capa.png'])
    expect(hits(path)).toBe(false);
  expect(hits('/assets/index-abc.js')).toBe(true);
});

// O index.html aponta para ficheiros que mudam de nome em cada versão: guardado pelo browser, pedia ficheiros que já não existem.
test('nginx: o index.html nunca se serve da cópia do browser, e mantém os cabeçalhos de segurança', () => {
  const conf = readFileSync(join(import.meta.dir, '..', 'nginx.conf'), 'utf8');
  expect(conf).toMatch(/map \$uri \$page_cache \{[^}]*\/index\.html\s+"no-cache";/);
  const [server] = conf.slice(conf.indexOf('server {')).split(/\n\s*location /);
  expect(server).toContain('add_header Cache-Control $page_cache;');
  const fallback = conf.match(/location \/ \{([^}]*)\}/)[1];
  expect(fallback).not.toContain('add_header'); // um só deitava fora os do servidor
});

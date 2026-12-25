/** O código da página pedida começa a descarregar-se logo, ao mesmo tempo que se confirma a sessão. */
import { expect, test } from 'bun:test';
import { pageAt } from './routes';

test('pageAt: a página de cada endereço', () => {
    expect(pageAt('/')).toBe('home');
    expect(pageAt('/work/9789724000000')).toBe('work');
    expect(pageAt('/documentacao')).toBe('docs');
    expect(pageAt('/painel')).toBe('painel');
    expect(pageAt('/login')).toBe('login');
    expect(pageAt('/nada')).toBeUndefined();
});

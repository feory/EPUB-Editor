import { test, expect } from 'bun:test';
import { runTool } from './run-tool.js';

test('runTool: devolve as duas saídas e o código', async () => {
  expect(await runTool(['sh', '-c', 'echo a; echo b >&2; exit 3'], 5000)).toEqual({ exitCode: 3, stdout: 'a\n', stderr: 'b\n', interrupted: false });
});

test('runTool: no prazo mata o programa e não espera por um filho que ficou com a saída aberta', async () => {
  const started = Date.now();
  expect((await runTool(['sh', '-c', 'sleep 8; true'], 100)).interrupted).toBe(true);
  expect(Date.now() - started).toBeLessThan(3000);
});

test('runTool: quem ignora o pedido para terminar é morto à força', async () => {
  const started = Date.now();
  expect((await runTool(['sh', '-c', 'trap "" TERM; while :; do sleep 0.1; done'], 100)).interrupted).toBe(true);
  expect(Date.now() - started).toBeLessThan(4900);
});

test('runTool: programa inexistente rejeita', async () => {
  await expect(runTool(['nao-existe-xyz'], 1000)).rejects.toThrow('not found');
});

// Reiniciar o servidor (deploy) a meio de um pedido: o pedido acaba, os novos são recusados e o processo sai.
import { test, expect } from 'bun:test';
import { mkdtempSync } from 'fs';
import { connect } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';

async function startServer() {
  const dir = mkdtempSync(join(tmpdir(), 'shutdown-test-')); // cwd sem .env: nunca a configuração verdadeira
  const env = { PATH: process.env.PATH, PORT: '0', EPUB_DB: ':memory:', EPUB_DATA: dir, JWT_SECRET: 'x' };
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, 'index.js')], { cwd: dir, env, stderr: 'pipe' });
  const reader = proc.stdout.getReader();
  let out = '';
  while (!/localhost:(\d+)/.test(out)) out += new TextDecoder().decode((await reader.read()).value);
  reader.releaseLock();
  return { proc, port: Number(out.match(/localhost:(\d+)/)[1]) };
}

// Pedido com metade do corpo enviado; `finish` manda o resto.
function halfRequest(port) {
  const body = JSON.stringify({ email: 'a@t.pt' });
  const socket = connect(port, '127.0.0.1');
  let text = '';
  const response = new Promise((resolve) => { socket.on('data', (d) => { text += d; resolve(text); }); socket.on('close', () => resolve(text)); socket.on('error', () => resolve(text)); });
  socket.write(`POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body.slice(0, 5)}`);
  return { response, finish: () => socket.write(body.slice(5)) };
}

test('o pedido em curso acaba antes de o servidor sair', async () => {
  const { proc, port } = await startServer();
  await fetch(`http://127.0.0.1:${port}/api/health`); // ligação parada (keep-alive): não pode atrasar a saída
  const { response, finish } = halfRequest(port);
  await Bun.sleep(200);
  proc.kill('SIGTERM');
  proc.kill('SIGTERM'); // `bun run` e o terminal podem mandar o sinal duas vezes
  await Bun.sleep(300);
  finish();
  expect(await response).toStartWith('HTTP/1.1 400'); // sem palavra-passe: respondeu, em vez de cortar
  const finished = Date.now();
  expect(await proc.exited).toBe(0);
  expect(Date.now() - finished).toBeLessThan(4000);
}, 20_000);

test('um pedido que não acaba não prende a saída para sempre', async () => {
  const { proc, port } = await startServer();
  halfRequest(port);
  await Bun.sleep(200);
  const asked = Date.now();
  proc.kill('SIGTERM');
  expect(await proc.exited).toBe(0);
  expect(Date.now() - asked).toBeLessThan(9500); // o Docker mata aos 10 s
}, 20_000);

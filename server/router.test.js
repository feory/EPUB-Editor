// A política do pedido, testada pelo interface do router (um Request → uma Response), sem portas: autenticação, acesso ao ebook
// (dono / partilha / admin), bloqueio de escrita por presença e as exceções (GET público de capa e imagens, share, presence).
// Caracteriza o comportamento que já existia antes de o router sair de server/index.js.
import { test, expect } from 'bun:test';
import { SignJWT } from 'jose';
import { SECRET } from './middleware/auth.js';
import { stmt } from './database.js';
import { makeUser, makeEbook, uid } from './test-helpers.js';

const { handleRequest } = await import('./router.js');

const token = (u) => new SignJWT({ sub: u.sub, role: u.role, email: u.email }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(SECRET);
const call = async (user, method, path, { client, body } = {}) => {
  const headers = {};
  if (user) headers.authorization = `Bearer ${await token(user)}`;
  if (client) headers['x-client-id'] = client;
  return handleRequest(new Request(`http://x${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
};

test('sem token, as rotas por-ebook respondem 401', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(null, 'GET', `/api/ebooks/${isbn}`)).status).toBe(401);
});

test('GET de capa e de imagem é público (o <img> do browser não leva token); escrever não', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(null, 'GET', `/api/ebooks/${isbn}/cover`)).status).not.toBe(401);
  expect((await call(null, 'GET', `/api/ebooks/${isbn}/images/foto`)).status).not.toBe(401);
  expect((await call(null, 'DELETE', `/api/ebooks/${isbn}/cover`)).status).toBe(401);
});

test('um segmento de ISBN inseguro é 404, mesmo no GET público', async () => {
  expect((await call(null, 'GET', '/api/ebooks/a%2F..%2Fb/cover')).status).toBe(404);
  const u = makeUser();
  expect((await call(u, 'GET', '/api/ebooks/..%2Fx')).status).toBe(404);
});

test('só o dono, o admin e quem recebeu a partilha veem o ebook; os outros recebem 404 (não 403)', async () => {
  const owner = makeUser(), other = makeUser(), admin = makeUser({ role: 'admin' }), friend = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}`)).status).toBe(200);
  expect((await call(admin, 'GET', `/api/ebooks/${isbn}`)).status).toBe(200);
  expect((await call(other, 'GET', `/api/ebooks/${isbn}`)).status).toBe(404);
  expect((await call(owner, 'GET', '/api/ebooks/não-existe')).status).toBe(404);
  stmt.shareEbook.run(isbn, friend.id);
  expect((await call(friend, 'GET', `/api/ebooks/${isbn}`)).status).toBe(200);
  // quem recebeu a partilha não envia para a reciclagem (só dono/admin)
  expect((await call(friend, 'POST', `/api/trash/${isbn}/restore`)).status).toBe(404);
});

test('com alguém presente, só o detentor do lock escreve (409 locked); share e presence ficam de fora do lock', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  const meta = { title: 'T' };

  expect((await call(owner, 'POST', `/api/ebooks/${isbn}/presence`, { client: 'A' })).status).toBe(200);
  // outra janela da MESMA conta: bloqueada
  const blocked = await call(owner, 'PUT', `/api/ebooks/${isbn}/metadata`, { client: 'B', body: meta });
  expect(blocked.status).toBe(409);
  expect((await blocked.json()).error).toBe('locked');
  // o detentor passa o guard (a resposta é a do handler, não 409)
  expect((await call(owner, 'PUT', `/api/ebooks/${isbn}/metadata`, { client: 'A', body: meta })).status).not.toBe(409);
  // exceções ao lock: partilhas e presença
  expect((await call(owner, 'POST', `/api/ebooks/${isbn}/share`, { client: 'B', body: {} })).status).not.toBe(409);
  expect((await call(owner, 'POST', `/api/ebooks/${isbn}/presence`, { client: 'B' })).status).toBe(200);
  // leituras nunca são bloqueadas
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}`, { client: 'B' })).status).toBe(200);
});

test('sem ninguém presente não há lock', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(owner, 'PUT', `/api/ebooks/${isbn}/metadata`, { client: 'solo', body: { title: 'T' } })).status).not.toBe(409);
});

test('reciclagem: restaurar exige poder apagar (dono/admin); quem não pode recebe 404', async () => {
  const owner = makeUser(), other = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(other, 'POST', `/api/trash/${isbn}/restore`)).status).toBe(404);
  expect((await call(other, 'DELETE', `/api/trash/${isbn}`)).status).toBe(404);
  expect((await call(owner, 'POST', `/api/trash/${isbn}/restore`)).status).not.toBe(404);
});

test('rotas planas continuam a funcionar: lista de ebooks (com login), health (sem), e caminhos desconhecidos dão 404', async () => {
  const user = makeUser();
  expect((await call(user, 'GET', '/api/ebooks')).status).toBe(200);
  expect((await call(null, 'GET', '/api/ebooks')).status).toBe(401);
  expect((await call(null, 'GET', '/api/health')).status).toBe(200);
  const isbn = makeEbook(user);
  expect((await call(user, 'GET', `/api/ebooks/${isbn}/nao-existe`)).status).toBe(404);
  expect((await call(user, 'GET', `/api/ebooks/${isbn}/`)).status).toBe(404);
});

test('a tabela de rotas por-ebook: caminhos com parâmetros, imagens com segmento seguro e prefixo', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  // imageId inseguro → 404 antes do handler; seguro e inexistente → o handler responde (não é o 404 da tabela)
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}/images/a%20b`)).status).toBe(404);
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}/images`)).status).toBe(200);
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}/ai-changes`)).status).toBe(200);
});

test('relatório HTML: grava com login, abre sem token (só o último), com CSP; nomes inseguros são 404', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  expect((await call(null, 'POST', `/api/ebooks/${isbn}/report`, { body: 'x' })).status).toBe(401);
  const save = async (html) => {
    const res = await handleRequest(new Request(`http://x/api/ebooks/${isbn}/report`, { method: 'POST', headers: { authorization: `Bearer ${await token(owner)}` }, body: html }));
    return (await res.json()).url;
  };
  const first = await save('<p>um</p>');
  const second = await save('<p>dois</p>');
  const open = await call(null, 'GET', second);
  expect(open.status).toBe(200);
  expect(await open.text()).toBe('<p>dois</p>');
  expect(open.headers.get('content-security-policy')).toContain("default-src 'none'");
  expect((await call(null, 'GET', first)).status).toBe(404);
  expect((await call(null, 'GET', `/api/ebooks/${isbn}/report/..%2Fcontent.html`)).status).toBe(404);
});

// ---- limites de corpo (antes de ler) e entradas do login ----
const declared = (bytes) => ({ 'content-length': String(bytes), 'content-type': 'application/json' });
const send = async (user, method, path, headers, body = '{}') => {
  const h = { ...headers };
  if (user) h.authorization = `Bearer ${await token(user)}`;
  return handleRequest(new Request(`http://x${path}`, { method, headers: h, body }));
};

test('login: um corpo declarado grande é 413 sem ser lido; email e palavra-passe têm limite e tipo', async () => {
  expect((await send(null, 'POST', '/api/auth/login', declared(20_000))).status).toBe(413);
  const post = (body) => send(null, 'POST', '/api/auth/login', { 'content-type': 'application/json' }, JSON.stringify(body));
  expect((await post({ email: 'a'.repeat(300) + '@x.pt', password: 'p' })).status).toBe(400);
  expect((await post({ email: 'a@x.pt', password: 'p'.repeat(2000) })).status).toBe(400);
  expect((await post({ email: { $ne: 1 }, password: 'p' })).status).toBe(400);
});

test('limite de corpo por rota: o por omissão é 1 MiB, os uploads têm o seu e o resto da API também', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  const MB = 1024 * 1024;
  // por omissão
  expect((await send(owner, 'POST', `/api/ebooks/${isbn}/comments`, declared(2 * MB))).status).toBe(413);
  // o PDF aceita até 151 MB (o corpo real é pequeno: só o cabeçalho declarado conta para a verificação)
  expect((await send(owner, 'POST', `/api/ebooks/${isbn}/print-pdf`, declared(100 * MB), 'x')).status).not.toBe(413);
  expect((await send(owner, 'POST', `/api/ebooks/${isbn}/print-pdf`, declared(200 * MB), 'x')).status).toBe(413);
  // o conteúdo do livro: 55 MB
  expect((await send(owner, 'POST', `/api/ebooks/${isbn}/content`, declared(10 * MB))).status).not.toBe(413);
  expect((await send(owner, 'POST', `/api/ebooks/${isbn}/content`, declared(60 * MB))).status).toBe(413);
  // fora dos livros: 1 MiB
  expect((await send(owner, 'PUT', '/api/docs/x', declared(2 * MB))).status).toBe(413);
});

test('criar ebook grava a sinopse, a editora, a língua e a data do formulário (o editar dos metadados lê-as daí)', async () => {
  const owner = makeUser();
  const isbn = uid('isbn');
  const body = { ebook_isbn: isbn, physical_isbn: '', title: 'T', author: 'A', description: 'Sinopse.', publisher: 'Minotauro', language: 'en', pub_date: '2026-12-04' };
  expect((await call(owner, 'POST', '/api/ebooks', { body })).status).toBe(200);
  expect(stmt.getEbook.get(isbn)).toMatchObject({ description: 'Sinopse.', publisher: 'Minotauro', language: 'en', pub_date: '2026-12-04' });
  const bare = uid('isbn');
  await call(owner, 'POST', '/api/ebooks', { body: { ebook_isbn: bare, title: 'T', author: 'A' } });
  expect(stmt.getEbook.get(bare)).toMatchObject({ description: null, publisher: null, language: 'pt' }); // sem os campos: língua por omissão
});

test('um handler assíncrono que falha dá 500 com CORS, não uma promessa rejeitada', async () => {
  const res = await handleRequest(new Request('http://x/api/ebooks', {
    method: 'POST', headers: { authorization: `Bearer ${await token(makeUser())}` }, body: 'não é JSON',
  }));
  expect(res.status).toBe(500);
  expect(res.headers.get('Access-Control-Allow-Origin')).toBeTruthy();
});

test('um livro na reciclagem lê-se mas não aceita gravações (409 trashed); share e presence continuam', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  stmt.softDeleteEbook.run(isbn);
  const res = await call(owner, 'POST', `/api/ebooks/${isbn}/content`, { body: { content: 'x' } });
  expect([res.status, (await res.json()).error]).toEqual([409, 'trashed']);
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}`)).status).toBe(200);
  expect((await call(owner, 'POST', `/api/ebooks/${isbn}/presence`, { client: 'A' })).status).toBe(200);
  expect((await call(owner, 'GET', `/api/ebooks/${isbn}/share`)).status).toBe(200);
});

test('fechar o separador: a gravação da saída que chega depois de libertar o livro ainda entra; só essa, e nunca por cima de outra', async () => {
  const owner = makeUser();
  const isbn = makeEbook(owner);
  const as = (client) => (method, path, body) => call(owner, method, `/api/ebooks/${isbn}/${path}`, { client, body });
  const a = as('A'), b = as('B'), c = as('C');
  await a('POST', 'presence'); await b('POST', 'presence'); await c('POST', 'presence');
  const { filename: base } = await (await a('POST', 'content', { content: '<p>um</p>' })).json();

  await Bun.sleep(2); // o nome da versão é a hora em ms: duas no mesmo ms ficavam com o mesmo nome
  await a('DELETE', 'presence');
  expect((await a('POST', 'content', { content: '<p>dois</p>', base })).status).toBe(200);
  expect((await a('PUT', 'metadata', { title: 'T' })).status).toBe(409); // só o texto

  // B não chegou a carregar a versão nova: é avisado, não a apaga
  const old = await b('POST', 'content', { content: '<p>B sobre a antiga</p>', base });
  expect([old.status, (await old.json()).error]).toEqual([409, 'stale']);

  // C saiu sem nunca ter tido o lock: não ganha direito a gravar
  await c('DELETE', 'presence');
  expect((await (await c('POST', 'content', { content: '<p>C</p>' })).json()).error).toBe('locked');
});

test('o token só vale enquanto o utilizador existir, e com o papel que tem agora', async () => {
  const admin = makeUser({ role: 'admin' }), user = makeUser();
  const isbn = makeEbook(user);
  expect((await call(admin, 'DELETE', `/api/auth/users/${user.id}`)).status).toBe(204);
  expect((await call(user, 'GET', '/api/users')).status).toBe(401);
  expect((await call(user, 'POST', `/api/ebooks/${isbn}/content`, { body: { content: '<p>x</p>' } })).status).toBe(401);

  const former = makeUser({ role: 'admin' });
  expect((await call(former, 'GET', '/api/auth/users')).status).toBe(200);
  expect((await call(admin, 'PUT', `/api/auth/users/${former.id}`, { body: { role: 'user' } })).status).toBe(200);
  expect((await call(former, 'GET', '/api/auth/users')).status).toBe(403);
});

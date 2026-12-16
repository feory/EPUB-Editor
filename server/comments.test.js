import { test, expect } from 'bun:test';
import { db } from './database.js';
import { addComment, getComments } from './routes/comments.js';
import { makeUser, makeEbook, post } from './test-helpers.js';

test('comentários de um utilizador removido continuam visíveis, com as respostas', async () => {
  const owner = makeUser();
  const gone = makeUser();
  const isbn = makeEbook(owner);
  const { comment } = await (await addComment(post({ anchorId: 'a1', text: 'Rever' }), isbn, gone)).json();
  await addComment(post({ anchorId: 'a1', parentId: comment.id, text: 'Feito' }), isbn, owner);
  db.run('DELETE FROM users WHERE id = ?', [gone.id]);

  const { comments } = await getComments(isbn).json();
  expect(comments.map((c) => c.text)).toEqual(['Rever', 'Feito']);
  expect(comments[0].user_name).toBe('Utilizador removido');
});

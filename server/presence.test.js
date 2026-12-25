import { test, expect, setSystemTime } from 'bun:test';
import { touch, anyonePresent, release, justLeft } from './presence.js';

test('presença: aguenta um heartbeat por minuto (separador escondido) e expira sem ele', () => {
  const start = Date.now();
  try {
    setSystemTime(new Date(start));
    touch('isbn-presenca', 'a', 'a@t.pt');
    setSystemTime(new Date(start + 65_000));
    expect(touch('isbn-presenca', 'b', 'b@t.pt').canEdit).toBe(false);
    setSystemTime(new Date(start + 200_000));
    expect(anyonePresent('isbn-presenca')).toBe(false);
  } finally { setSystemTime(); }
});

test('quem tinha o lock e saiu pode acabar de gravar, mas só durante uns segundos', () => {
  const start = Date.now();
  try {
    setSystemTime(new Date(start));
    touch('isbn-saida', 'a', 'a@t.pt');
    release('isbn-saida', 'a');
    expect(justLeft('isbn-saida', 'a')).toBe(true);
    expect(justLeft('isbn-saida', 'b')).toBe(false);
    setSystemTime(new Date(start + 11_000));
    expect(justLeft('isbn-saida', 'a')).toBe(false);
  } finally { setSystemTime(); }
});

import { test, expect, setSystemTime } from 'bun:test';
import { touch, anyonePresent } from './presence.js';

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

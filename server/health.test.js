import { test, expect, spyOn } from 'bun:test';
import { healthCheck } from './routes/maintenance.js';

test('health: pedidos repetidos e em simultâneo arrancam o Java uma só vez', async () => {
  const spawn = spyOn(Bun, 'spawn').mockImplementation(() => ({ stdout: new Response('EPUBCheck v0\n').body, stderr: new Response('').body, signalCode: null, exited: Promise.resolve(0), exitCode: 0 }));
  try {
    const all = await Promise.all([healthCheck(), healthCheck()]);
    all.push(await healthCheck());
    for (const res of all) expect((await res.json()).deps.epubcheck).toBe('EPUBCheck v0');
    expect(spawn).toHaveBeenCalledTimes(1);
  } finally { spawn.mockRestore(); }
});

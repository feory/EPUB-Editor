import { expect, test } from 'bun:test';
import { rcloneSize, runDuration, runError, runTransfer } from './backup-run';

test('tamanhos e velocidades: a mesma unidade e uma casa em todas as linhas', () => {
    expect(['299.522 KiB', '7.353 MiB', '3.5 GiB', '695.604 KiB/s', '0 B'].map(rcloneSize)).toEqual(['0,3 MB', '7,4 MB', '3,5 GB', '0,7 MB/s', '0,0 MB']);
    expect(rcloneSize('outra coisa')).toBe('outra coisa');
});

test('duração', () => {
    const d = (finished_at: string | null) => runDuration({ started_at: '2026-12-25 03:25:40', finished_at });
    expect([d('2026-12-25 03:25:49'), d('2026-12-25 04:09:24'), d('2026-12-25 05:09:27'), d(null)]).toEqual(['9 s', '43 min 44 s', '1 h 43 min', '—']);
});

test('enviado: última linha do rclone, sem alterações, ou texto desconhecido', () => {
    expect(runTransfer('2026/12/25 04:09:24 INFO  :     7.353 MiB / 7.353 MiB, 100%, 1.050 MiB/s, ETA 0s')).toEqual({ sent: '7,4 MB', speed: '1,1 MB/s' });
    expect(runTransfer('INFO  :           0 B / 0 B, -, 0 B/s, ETA -')).toEqual({ sent: 'Sem alterações', speed: '—' });
    expect(runTransfer(null)).toEqual({ sent: '—', speed: '—' });
});

test('erro: falta de rede em português; o resto mostra a primeira linha', () => {
    expect(runError('rclone sync falhou (1): NOTICE\nCRITICAL: dial tcp: lookup x: no such host')).toBe('Sem ligação ao Backblaze B2');
    expect(runError('Interrompido: o servidor reiniciou a meio.\nmais')).toBe('Interrompido: o servidor reiniciou a meio.');
});

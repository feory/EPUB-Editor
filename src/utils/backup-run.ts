import type { BackupRun } from '../api/ebooks-api';

const UNIT_IN_MB: Record<string, number> = { B: 1 / 1024 ** 2, KiB: 1 / 1024, MiB: 1, GiB: 1024, TiB: 1024 ** 2 };

/** Tamanho ou velocidade do rclone ("299.522 KiB", "1.050 MiB/s") sempre em MB com uma casa ("0,3 MB", "1,1 MB/s"); GB a partir de 1024 MB. */
export function rcloneSize(size: string): string {
    const [, value, unit, perSecond = ''] = size.match(/^([\d.]+) (\w+)(\/s)?$/) ?? [];
    if (!(unit in UNIT_IN_MB)) return size;
    const mb = Number(value) * UNIT_IN_MB[unit];
    const [n, label] = mb >= 1024 ? [mb / 1024, 'GB'] : [mb, 'MB'];
    return `${n.toFixed(1).replace('.', ',')} ${label}${perSecond}`;
}

/** Datas do SQLite em UTC → "44 min 3 s", "1 h 43 min". */
export function runDuration(run: Pick<BackupRun, 'started_at' | 'finished_at'>): string {
    if (!run.finished_at) return '—';
    const ms = (iso: string) => Date.parse(iso.replace(' ', 'T') + 'Z');
    const s = Math.round((ms(run.finished_at) - ms(run.started_at)) / 1000);
    if (s < 60) return `${s} s`;
    if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
    return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** O que uma sincronização concluída enviou, a partir da última linha do rclone; sem percentagem = não havia nada para enviar. */
export function runTransfer(summary: string | null): { sent: string; speed: string } {
    const [, sent, speed] = summary?.match(/\/ ([\d.]+ \w+), \d+%, ([\d.]+ \w+\/s)/) ?? [];
    if (sent) return { sent: rcloneSize(sent), speed: rcloneSize(speed) };
    return { sent: summary?.includes('0 B / 0 B') ? 'Sem alterações' : '—', speed: '—' };
}

/** Motivo de uma falha numa linha curta; o texto completo fica na dica. */
export function runError(summary: string | null): string {
    if (!summary) return 'Erro sem detalhe';
    if (/no such host|dial tcp|network is unreachable/i.test(summary)) return 'Sem ligação ao Backblaze B2';
    return summary.split('\n')[0];
}

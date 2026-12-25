// Programas externos (EPUBCheck, Ace, Ghostscript, ImageMagick, rclone): o único sítio que os lança. O prazo é obrigatório: um
// programa pendurado prendia para sempre quem esperava por ele.
const GRACE_MS = 3000; // entre pedir para terminar (o rclone e o Ace arrumam o que têm a meio) e matar

/**
 * Corre `cmd` até ao fim ou até `timeoutMs`. Devolve { exitCode, stdout, stderr, interrupted }; `interrupted` = morreu antes de acabar
 * (prazo ou sinal de fora) e o que escreveu está incompleto. Programa inexistente rejeita ("Executable not found…").
 */
export async function runTool(cmd, timeoutMs) {
  const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
  // Lê sempre as duas saídas: por ler, enchem o buffer do sistema e o programa para.
  const output = Promise.all([Bun.readableStreamToText(proc.stdout), Bun.readableStreamToText(proc.stderr)]);
  let timedOut = false, kill;
  const stop = setTimeout(() => {
    timedOut = true;
    proc.kill();
    kill = setTimeout(() => proc.kill('SIGKILL'), GRACE_MS);
  }, timeoutMs);
  await proc.exited;
  clearTimeout(stop);
  clearTimeout(kill);
  const interrupted = timedOut || proc.signalCode !== null;
  // Um filho do programa morto pode ficar com a saída aberta: não se espera por ele.
  const [stdout, stderr] = await (interrupted ? Promise.race([output, Bun.sleep(500).then(() => ['', ''])]) : output);
  return { exitCode: proc.exitCode, stdout, stderr, interrupted };
}

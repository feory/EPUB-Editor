// Página local para aprovar o texto alternativo: mostra cada imagem com o texto sugerido, o utilizador edita e aprova,
// e só o aprovado é gravado. Serve apenas em 127.0.0.1, com um endereço secreto; nada sai da máquina.
import type { Alts, BookImage } from '../../../src/services/indesign/alt-texts';

const MAX_ALT = 300; // limite aceite (o aviso na página é aos 125, como no editor)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function page(title: string, images: BookImage[], suggestions: Alts, approvedBefore: Alts) {
    const cards = images.map((image, i) => {
        const s = suggestions[image.path] ?? { alt: image.alt, decorative: image.decorative };
        const old = approvedBefore[image.path]; // já aprovado e igual: vem marcado
        const same = old && old.alt === s.alt && !!old.decorative === !!s.decorative;
        return `<article data-path="${esc(image.path)}">
  <img src="img/${i}" alt="${esc(s.alt)}">
  <div>
    <h2>${esc(image.path)}</h2>
    <p class="meta">${esc(image.chapter)}${image.count > 1 ? ` · usada ${image.count} vezes` : ''}</p>
    ${image.before ? `<p class="ctx"><b>Antes:</b> ${esc(image.before)}</p>` : ''}
    ${image.after ? `<p class="ctx"><b>Depois:</b> ${esc(image.after)}</p>` : ''}
    <label for="alt${i}">Texto alternativo</label>
    <textarea id="alt${i}" rows="3" maxlength="${MAX_ALT}">${esc(s.alt)}</textarea>
    <p class="count" aria-live="polite"></p>
    <label class="check"><input type="checkbox" class="decorative"${s.decorative ? ' checked' : ''}> Decorativa (sem texto)</label>
    <label class="check approve"><input type="checkbox" class="approved"${same ? ' checked' : ''}> Aprovar</label>
  </div>
</article>`;
    }).join('\n');
    return `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Texto alternativo — ${esc(title)}</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 62rem; padding: 1.5rem 1.5rem 6rem; color: #1e293b; background: #f8fafc; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1rem; margin: 0; overflow-wrap: anywhere; }
  article { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 1.25rem; background: #fff; border: 2px solid #e2e8f0; border-radius: 12px; padding: 1rem; margin-bottom: 1rem; }
  article.ok { border-color: #059669; }
  img { max-width: 100%; max-height: 24rem; object-fit: contain; justify-self: center; }
  .meta, .ctx, .count { font-size: .85rem; color: #475569; margin: .25rem 0; } .count.long { color: #b45309; }
  label { display: block; font-weight: 600; margin-top: .5rem; } .check { font-weight: 400; } .approve { font-weight: 700; }
  textarea { box-sizing: border-box; width: 100%; font: inherit; padding: .5rem; border: 1px solid #94a3b8; border-radius: 8px; }
  textarea:disabled { background: #f1f5f9; }
  footer { position: fixed; inset: auto 0 0; display: flex; gap: 1rem; align-items: center; justify-content: center; background: #fff; border-top: 1px solid #e2e8f0; padding: .75rem; }
  button { font: inherit; font-weight: 700; background: #047857; color: #fff; border: 0; border-radius: 8px; padding: .6rem 1.4rem; cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  @media (max-width: 40rem) { article { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<h1>Texto alternativo — ${esc(title)}</h1>
<p>Reveja o texto sugerido de cada imagem, corrija o que for preciso e marque <b>Aprovar</b>. Só as imagens aprovadas são gravadas; as que já aprovou e não mudaram vêm marcadas.</p>
<main>
${cards}
</main>
<footer><span id="status" aria-live="polite"></span><button type="button" id="save">Guardar aprovadas</button></footer>
<script>
const cards = [...document.querySelectorAll('article')];
const status = document.getElementById('status'), save = document.getElementById('save');
function refresh() {
  for (const card of cards) {
    const text = card.querySelector('textarea'), decorative = card.querySelector('.decorative').checked, ok = card.querySelector('.approved');
    text.disabled = decorative;
    ok.disabled = !decorative && !text.value.trim();
    if (ok.disabled) ok.checked = false;
    card.classList.toggle('ok', ok.checked);
    const count = card.querySelector('.count');
    count.textContent = decorative ? '' : text.value.length + ' caracteres' + (text.value.length > 125 ? ' — convém ficar abaixo de 125' : '');
    count.classList.toggle('long', text.value.length > 125);
  }
  const n = cards.filter(c => c.querySelector('.approved').checked).length;
  status.textContent = n + ' de ' + cards.length + ' aprovadas';
  save.disabled = !n;
}
// editar o texto retira a aprovação: aprova-se o que se leu
document.addEventListener('input', e => { if (e.target.matches('textarea, .decorative')) e.target.closest('article').querySelector('.approved').checked = false; refresh(); });
save.addEventListener('click', async () => {
  save.disabled = true;
  const alts = {};
  for (const card of cards) {
    if (!card.querySelector('.approved').checked) continue;
    const decorative = card.querySelector('.decorative').checked;
    alts[card.dataset.path] = { alt: decorative ? '' : card.querySelector('textarea').value.trim(), decorative };
  }
  const response = await fetch('save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(alts) }).catch(() => null);
  if (!response || !response.ok) { status.textContent = 'Não foi possível guardar.'; save.disabled = false; return; }
  document.querySelector('main').inert = true;
  status.textContent = 'Guardado: ' + Object.keys(alts).length + ' imagens. Pode fechar esta página.';
});
refresh();
</script>
</body>
</html>`;
}

/** Aceita só imagens do livro, com texto ou marcadas como decorativas; null = pedido inválido. */
function approved(body: unknown, images: BookImage[]): Alts | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const out: Alts = {};
    for (const [path, value] of Object.entries(body as Record<string, { alt?: unknown; decorative?: unknown }>)) {
        const decorative = value?.decorative === true;
        const alt = typeof value?.alt === 'string' ? value.alt.replace(/\s+/g, ' ').trim() : '';
        if (!images.some(i => i.path === path) || alt.length > MAX_ALT || (!decorative && !alt)) return null;
        out[path] = { alt: decorative ? '' : alt, decorative };
    }
    return Object.keys(out).length ? out : null;
}

/** Abre o servidor da página; `done` resolve quando o utilizador guarda (depois de `save` gravar) e rejeita se ficar `idleMs` sem pedidos (separador fechado). */
export function reviewAlts(title: string, images: BookImage[], suggestions: Alts, save: (alts: Alts) => void, approvedBefore: Alts = {}, idleMs = 30 * 60_000) {
    const base = `/${crypto.randomUUID()}/`;
    let finish: (alts: Alts) => void, abort: (e: Error) => void;
    const done = new Promise<Alts>((resolve, reject) => { finish = resolve; abort = reject; });
    let idle: ReturnType<typeof setTimeout>;
    const touch = () => {
        clearTimeout(idle);
        idle = setTimeout(() => { server.stop(true); abort(new Error('sem atividade na página de aprovação: nada foi gravado')); }, idleMs);
    };
    const server = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        async fetch(request) {
            touch();
            const { pathname } = new URL(request.url);
            if (!pathname.startsWith(base)) return new Response('Não encontrado', { status: 404 });
            const route = pathname.slice(base.length);
            if (request.method === 'GET' && route === '') {
                return new Response(page(title, images, suggestions, approvedBefore), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
            }
            const image = request.method === 'GET' ? images[Number(route.match(/^img\/(\d+)$/)?.[1] ?? -1)] : undefined;
            if (image) return new Response(image.bytes as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': image.type } });
            if (request.method === 'POST' && route === 'save') {
                const alts = approved(await request.json().catch(() => null), images);
                if (!alts) return new Response('Pedido inválido', { status: 400 });
                save(alts);
                setTimeout(() => finish(alts), 100); // deixa a resposta sair antes de fechar
                return new Response('ok');
            }
            return new Response('Não encontrado', { status: 404 });
        },
    });
    touch();
    return { url: `http://127.0.0.1:${server.port}${base}`, done: done.then(alts => { clearTimeout(idle); server.stop(); return alts; }) };
}

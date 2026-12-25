// O IndesignApi no browser: o servidor (descrever imagens, EPUBCheck, ACE) e o canvas (reduzir as imagens antes de as enviar).
import { ebooksApi } from '../../api/ebooks-api';
import type { IndesignApi } from './tools';

const MAX_SIDE = 1024; // o mesmo do servidor para as imagens do livro (server/ai-images.js)

async function toBase64(blob: Blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

export const browserIndesignApi: IndesignApi = {
    async prepareImage(image) {
        try {
            const bitmap = await createImageBitmap(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.type }));
            const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
            const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
            const g = canvas.getContext('2d')!;
            g.fillStyle = '#fff'; // PNG transparente → fundo branco, como no servidor
            g.fillRect(0, 0, canvas.width, canvas.height);
            g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            return { media_type: 'image/jpeg', data: await toBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 })) };
        } catch { return null; } // TIFF, EPS…: o browser não as lê
    },
    describe: async (images, language, signal) => (await ebooksApi.aiIndesignAlt(images, language, signal)).data.results,
    reencode: async ({ bytes, type }, to) => {
        try {
            const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const g = canvas.getContext('2d')!;
            if (to === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
            g.drawImage(bitmap, 0, 0);
            bitmap.close();
            return new Uint8Array(await (await canvas.convertToBlob({ type: to, quality: 0.92 })).arrayBuffer());
        } catch { return null; }
    },
    readCover: async (image, signal) => (await ebooksApi.aiIndesignCover(image, signal)).data,
    validateEpub: async (file, signal) => { const fd = new FormData(); fd.append('epub', file); return (await ebooksApi.validateIndesign(fd, signal)).data; },
    validateAccessibility: async (file, signal) => { const fd = new FormData(); fd.append('epub', file); return (await ebooksApi.validateIndesignAccessibility(fd, signal)).data; },
};

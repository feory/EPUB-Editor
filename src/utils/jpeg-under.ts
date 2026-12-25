/** Reduz uma imagem no browser para um JPEG com no máximo `maxBytes` e `maxSide` px de lado (fundo branco onde era transparente). Rejeita se não conseguir. */
export async function jpegUnder(blob: Blob, maxBytes: number, maxSide: number): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.9, 0.8, 0.7]) {
        const jpeg = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', quality));
        if (jpeg && jpeg.size <= maxBytes) return jpeg;
    }
    throw new Error('imagem demasiado grande');
}

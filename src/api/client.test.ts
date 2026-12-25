import { test, expect, afterEach } from 'bun:test';
import { AxiosError, type AxiosResponse } from 'axios';
import apiClient, { getAccessToken, setAccessToken } from './client';

const originalAdapter = apiClient.defaults.adapter;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    setAccessToken(null);
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
});

/** Um pedido com o token expirado; a renovação responde `refreshStatus` (null = sem rede). */
async function expiredRequest(refreshStatus: number | null) {
    const location = { reloaded: false, reload() { this.reloaded = true; } };
    Object.defineProperty(globalThis, 'window', { value: { location }, configurable: true, writable: true });
    setAccessToken('expirado');
    apiClient.defaults.adapter = async (config) => {
        const status = config.url === '/auth/refresh' ? refreshStatus : 401;
        throw new AxiosError('falhou', undefined, config, null, status === null ? undefined : { status, data: {}, config, headers: {}, statusText: '' } as AxiosResponse);
    };
    await expect(apiClient.get('/ebooks')).rejects.toThrow('falhou');
    return { reloaded: location.reloaded, token: getAccessToken() };
}

test('renovação recusada (401): a sessão acabou, recarrega a página (que pede o login e volta ao mesmo endereço)', async () => {
    expect(await expiredRequest(401)).toEqual({ reloaded: true, token: null });
});

test('renovação com falha passageira (502 ou sem rede): fica na página, sem perder a sessão', async () => {
    expect(await expiredRequest(502)).toEqual({ reloaded: false, token: 'expirado' });
    expect(await expiredRequest(null)).toEqual({ reloaded: false, token: 'expirado' });
});

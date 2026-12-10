import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeServer } from './shutdown';

const servers: Server[] = [];

function listen(handler: Parameters<typeof createServer>[1]): Promise<{ server: Server; url: string }> {
    const server = createServer(handler);
    servers.push(server);
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address() as AddressInfo;
            resolve({ server, url: `http://127.0.0.1:${port}/` });
        });
    });
}

afterEach(() => {
    for (const server of servers.splice(0)) {
        server.closeAllConnections();
        server.close();
    }
});

describe('closeServer', () => {
    it('lets an in-flight request finish before resolving', async () => {
        let markStarted: () => void = () => {};
        const started = new Promise<void>((resolve) => {
            markStarted = resolve;
        });
        const { server, url } = await listen((_req, res) => {
            markStarted();
            setTimeout(() => res.end('done'), 200);
        });
        const response = fetch(url);
        await started;
        const closeAllSpy = vi.spyOn(server, 'closeAllConnections');

        await closeServer(server, 5_000);

        expect(closeAllSpy).not.toHaveBeenCalled();
        const res = await response;
        expect(res.status).toBe(200);
        expect(await res.text()).toBe('done');
    });

    it('calls closeAllConnections when a connection outlives the timeout', async () => {
        let markStarted: () => void = () => {};
        const started = new Promise<void>((resolve) => {
            markStarted = resolve;
        });
        const { server, url } = await listen(() => {
            markStarted(); // never responds
        });
        const response = fetch(url).catch((err: unknown) => err);
        await started;
        const closeAllSpy = vi.spyOn(server, 'closeAllConnections');

        await closeServer(server, 50);

        expect(closeAllSpy).toHaveBeenCalledTimes(1);
        expect(await response).toBeInstanceOf(Error);
    });

    it('rejects when the server is not running', async () => {
        const server = createServer();

        await expect(closeServer(server, 5_000)).rejects.toThrow();
    });
});

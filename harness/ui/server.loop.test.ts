import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { createMemoryKeyStore } from '../../src/api/auth/keyStore';
import { config } from '../../src/api/config';
import type { LogSink } from '../../src/api/logs/sink';
import { scenarios } from '../scenarios';
import type { LoopStatus } from './loop';
import { createHarnessUiServer } from './server';

const listen = (server: Server): Promise<number> =>
    new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

const close = (server: Server): Promise<void> =>
    new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function postJson(url: string, body: unknown): Promise<Response> {
    return fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
}

describe('harness UI keep-sending routes', () => {
    let apiServer: Server;
    let uiServer: Server;
    let apiUrl: string;
    let uiUrl: string;

    beforeAll(async () => {
        const sink: LogSink = { async push() {} };
        const app = createApp(sink, { ...config, keyStore: createMemoryKeyStore(config.apiKeys) });
        apiServer = http.createServer(app);
        apiUrl = `http://127.0.0.1:${await listen(apiServer)}`;
        uiServer = createHarnessUiServer({});
        uiUrl = `http://127.0.0.1:${await listen(uiServer)}`;
    });

    afterAll(async () => {
        // Stop the loop explicitly so no timer outlives the test, even when an assertion failed.
        await fetch(`${uiUrl}/api/loop/stop`, { method: 'POST' }).catch(() => undefined);
        await close(uiServer);
        await close(apiServer);
    });

    it('reports the loop as stopped before anything is started', async () => {
        const res = await fetch(`${uiUrl}/api/loop`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ running: false, busy: false, baseUrl: null, intervalMs: null, iterations: 0, lastRun: null });
    });

    it('rejects an interval below 1000 ms with 400', async () => {
        const res = await postJson(`${uiUrl}/api/loop/start`, { baseUrl: apiUrl, intervalMs: 999 });
        expect(res.status).toBe(400);
        const status = (await (await fetch(`${uiUrl}/api/loop`)).json()) as LoopStatus;
        expect(status.running).toBe(false);
    });

    it('rejects an invalid base URL on start with 400', async () => {
        const res = await postJson(`${uiUrl}/api/loop/start`, { baseUrl: 'not a url' });
        expect(res.status).toBe(400);
    });

    it('starts the loop, runs the suite, and records the last run', async () => {
        const start = await postJson(`${uiUrl}/api/loop/start`, { baseUrl: apiUrl, intervalMs: 1000 });
        expect(start.status).toBe(200);
        expect(await start.json()).toMatchObject({ running: true, baseUrl: apiUrl, intervalMs: 1000 });

        const deadline = Date.now() + 15_000;
        let status: LoopStatus | undefined;
        while (Date.now() < deadline) {
            status = (await (await fetch(`${uiUrl}/api/loop`)).json()) as LoopStatus;
            if (status.iterations >= 1) {
                break;
            }
            await sleep(250);
        }
        expect(status?.iterations).toBeGreaterThanOrEqual(1);
        expect(status?.lastRun?.summary.failed).toBe(0);
        expect(status?.lastRun?.summary.total).toBe(scenarios.length);
        expect(typeof status?.lastRun?.finishedAt).toBe('string');
    }, 20_000);

    it('refuses a manual run with 409 while the loop runs, before reading the body', async () => {
        const res = await postJson(`${uiUrl}/api/run`, { baseUrl: apiUrl, name: 'no such scenario' });
        expect(res.status).toBe(409);
        expect((await res.json()) as { error: string }).toMatchObject({ error: expect.stringMatching(/Keep sending is on/) });
    });

    it('stops the loop', async () => {
        const res = await fetch(`${uiUrl}/api/loop/stop`, { method: 'POST' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ running: false, baseUrl: null });
    });

    it('allows a manual run again once the loop has finished its last run', async () => {
        for (let i = 0; i < 40; i++) {
            const status = (await (await fetch(`${uiUrl}/api/loop`)).json()) as { busy: boolean };
            if (!status.busy) {
                break;
            }
            await sleep(250);
        }
        const res = await postJson(`${uiUrl}/api/run`, { baseUrl: apiUrl, name: 'no such scenario' });
        expect(res.status).toBe(400);
    });

    it('refuses to start the loop with 409 while a manual run is in flight', async () => {
        const manual = postJson(`${uiUrl}/api/run`, { baseUrl: apiUrl });
        await sleep(100);
        const res = await postJson(`${uiUrl}/api/loop/start`, { baseUrl: apiUrl, intervalMs: 1000 });
        expect(res.status).toBe(409);
        expect((await manual).status).toBe(200);
    }, 20_000);
});

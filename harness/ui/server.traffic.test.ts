import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { createMemoryKeyStore } from '../../src/api/auth/keyStore';
import { loadApiConfig } from '../../src/api/config';
import type { LogSink } from '../../src/api/logs/sink';
import { createHarnessUiServer } from './server';
import type { TrafficStatus } from './trafficController';

const config = loadApiConfig();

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

describe('harness UI traffic routes', () => {
    let apiServer: Server;
    let uiServer: Server;
    let apiUrl: string;
    let uiUrl: string;

    const getTraffic = async (): Promise<TrafficStatus> => (await fetch(`${uiUrl}/api/traffic`)).json() as Promise<TrafficStatus>;

    /** Polls GET /api/traffic until `done` holds or the timeout passes, and returns the last status seen. */
    async function pollTraffic(done: (status: TrafficStatus) => boolean, timeoutMs: number): Promise<TrafficStatus> {
        const deadline = Date.now() + timeoutMs;
        let status = await getTraffic();
        while (!done(status) && Date.now() < deadline) {
            await sleep(100);
            status = await getTraffic();
        }
        return status;
    }

    beforeAll(async () => {
        const sink: LogSink = { async push() {} };
        const app = createApp(sink, { ...config, keyStore: createMemoryKeyStore(config.apiKeys) });
        apiServer = http.createServer(app);
        apiUrl = `http://127.0.0.1:${await listen(apiServer)}`;
        uiServer = createHarnessUiServer({});
        uiUrl = `http://127.0.0.1:${await listen(uiServer)}`;
    });

    afterAll(async () => {
        // Stop the traffic explicitly so no timer outlives the test, even when an assertion failed.
        await fetch(`${uiUrl}/api/traffic/stop`, { method: 'POST' }).catch(() => undefined);
        await close(uiServer);
        await close(apiServer);
    });

    it('reports the traffic as stopped with no counters before anything is started', async () => {
        const res = await fetch(`${uiUrl}/api/traffic`);
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ running: false, busy: false, baseUrl: null, requests: 0, records: 0, noResponse: 0 });
    });

    it('rejects a rate outside 0.2 to 5 with 400', async () => {
        for (const ratePerSec of [0, 10]) {
            const res = await postJson(`${uiUrl}/api/traffic/start`, { baseUrl: apiUrl, ratePerSec });
            expect(res.status).toBe(400);
        }
        expect((await getTraffic()).running).toBe(false);
    });

    it('rejects an invalid base URL with 400', async () => {
        const res = await postJson(`${uiUrl}/api/traffic/start`, { baseUrl: 'not a url' });
        expect(res.status).toBe(400);
    });

    it('starts the traffic and the API accepts the batches it sends', async () => {
        const start = await postJson(`${uiUrl}/api/traffic/start`, { baseUrl: apiUrl, ratePerSec: 5 });
        expect(start.status).toBe(200);
        expect(await start.json()).toMatchObject({ running: true, baseUrl: apiUrl, ratePerSec: 5 });

        const status = await pollTraffic((s) => s.requests >= 5, 15_000);
        expect(status.requests).toBeGreaterThanOrEqual(5);
        expect(Object.keys(status.byStatus)).toEqual(['202']);
        expect(status.noResponse).toBe(0);
    }, 20_000);

    it('refuses a manual run with 409 while the traffic runs, before reading the body', async () => {
        const res = await postJson(`${uiUrl}/api/run`, { baseUrl: apiUrl, name: 'no such scenario' });
        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ error: expect.stringMatching(/Traffic simulation is on/) });
    });

    it('stops the traffic and waits until the in-flight request has finished', async () => {
        const res = await fetch(`${uiUrl}/api/traffic/stop`, { method: 'POST' });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ running: false, baseUrl: null });
        const status = await pollTraffic((s) => !s.busy, 15_000);
        expect(status.busy).toBe(false);
    });

    it('allows a manual run again once the traffic has stopped', async () => {
        const res = await postJson(`${uiUrl}/api/run`, { baseUrl: apiUrl, name: 'no such scenario' });
        expect(res.status).toBe(400);
    });
});

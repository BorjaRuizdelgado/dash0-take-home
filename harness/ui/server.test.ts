import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { createMemoryKeyStore } from '../../src/api/auth/keyStore';
import { loadApiConfig } from '../../src/api/config';
import type { LogSink } from '../../src/api/logs/sink';
import { DEFAULT_API_KEY, DEFAULT_BASE_URL, type ScenarioResult, type Summary } from '../run';
import { scenarios } from '../scenarios';
import { describeRequest, type RequestPreview } from './requestPreview';
import { createHarnessUiServer } from './server';

const config = loadApiConfig();

interface RunBody {
    results: ScenarioResult[];
    summary: Summary;
    durationMs: number;
}

const listen = (server: Server): Promise<number> =>
    new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

const close = (server: Server): Promise<void> =>
    new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

function acceptedScenarioName(): string {
    const scenario = scenarios.find((s) => s.expectStatus === 202 && !s.request.repeat);
    if (!scenario) {
        throw new Error('no scenario expects 202 without repeat');
    }
    return scenario.name;
}

function postRun(uiUrl: string, body: unknown): Promise<Response> {
    return fetch(`${uiUrl}/api/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
}

describe('harness UI server', () => {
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
        await close(uiServer);
        await close(apiServer);
    });

    it('lists every scenario as a request preview and the defaults', async () => {
        const res = await fetch(`${uiUrl}/api/scenarios`);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { scenarios: RequestPreview[]; defaults: unknown };
        expect(body.scenarios).toEqual(scenarios.map(describeRequest));
        expect(body.defaults).toEqual({ baseUrl: DEFAULT_BASE_URL, apiKey: DEFAULT_API_KEY });
        const byName = (name: string) => body.scenarios.find((s) => s.name === name);
        expect(byName('invalid API key')).toMatchObject({ sendsApiKey: false, headers: { Authorization: 'Bearer not-a-real-key' } });
        expect(byName('single record')?.sendsApiKey).toBe(true);
        expect(Object.keys(byName('single record')?.headers ?? {}).map((k) => k.toLowerCase())).not.toContain('authorization');
    });

    it('runs one named scenario against the base URL', async () => {
        const res = await postRun(uiUrl, { baseUrl: apiUrl, name: acceptedScenarioName() });
        expect(res.status).toBe(200);
        const body = (await res.json()) as RunBody;
        expect(body.results).toHaveLength(1);
        expect(body.results[0]).toMatchObject({ passed: true });
        expect(body.summary).toEqual({ total: 1, passed: 1, failed: 0 });
        expect(typeof body.durationMs).toBe('number');
    });

    it('uses the API key sent by the page', async () => {
        const res = await postRun(uiUrl, { baseUrl: apiUrl, name: acceptedScenarioName(), apiKey: 'wrong-key' });
        const body = (await res.json()) as RunBody;
        expect(body.results).toHaveLength(1);
        expect(body.results[0]).toMatchObject({ passed: false, actualStatus: 401 });
    });

    it('rejects an unknown scenario name before sending any request', async () => {
        const res = await postRun(uiUrl, { baseUrl: apiUrl, name: 'no such scenario' });
        expect(res.status).toBe(400);
        const body = (await res.json()) as { error: string; known: string[] };
        expect(body.error).toContain('no such scenario');
        expect(body.known).toEqual(scenarios.map((s) => s.name));
    });

    it('reports an unreachable base URL as a failed result', async () => {
        const probe = http.createServer();
        const port = await listen(probe);
        await close(probe);
        const res = await postRun(uiUrl, { baseUrl: `http://127.0.0.1:${port}`, name: acceptedScenarioName() });
        const body = (await res.json()) as RunBody;
        expect(body.results[0]).toMatchObject({ passed: false, actualStatus: null });
        expect(body.results[0].error?.length).toBeGreaterThan(0);
    });

    it('rejects an invalid base URL with 400', async () => {
        const res = await postRun(uiUrl, { baseUrl: 'not a url' });
        expect(res.status).toBe(400);
    });

    it('rejects an oversized body with 413', async () => {
        const res = await postRun(uiUrl, { baseUrl: apiUrl, name: 'x'.repeat(70 * 1024) });
        expect(res.status).toBe(413);
    });

    it('returns 404 for an unknown route', async () => {
        const res = await fetch(`${uiUrl}/no-such-route`);
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'Not found' });
    });
});

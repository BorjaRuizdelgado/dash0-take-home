import { describe, expect, it } from 'vitest';
import { LogRecordSchema } from '../../src/shared/logRecord';
import { seededRandom } from '../traffic';
import { createTrafficController, type TrafficController, type TrafficSettings, type TrafficStatus } from './trafficController';

interface Call {
    url: string;
    headers: Record<string, string>;
    body: string;
}

const BASE = 'http://api.test';
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const settings = (overrides: Partial<TrafficSettings> = {}): TrafficSettings => ({ baseUrl: BASE, ratePerSec: 5, ...overrides });

/** A fake fetch that answers 202 (or throws when `fail` is set) and records every request it receives. */
function fakeFetch(options: { fail?: boolean } = {}) {
    const calls: Call[] = [];
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: String(init?.body) });
        if (options.fail) {
            throw new TypeError('fetch failed');
        }
        return new Response('', { status: 202 });
    }) as typeof fetch;
    return { fetch: fetchFn, calls };
}

function controllerFor(fake: ReturnType<typeof fakeFetch>): TrafficController {
    return createTrafficController({ random: seededRandom(7), fetch: fake.fetch });
}

async function waitFor(check: () => boolean): Promise<void> {
    const deadline = Date.now() + 10_000;
    while (!check()) {
        if (Date.now() > deadline) {
            throw new Error('timed out waiting for traffic');
        }
        await sleep(5);
    }
}

/** Starts, waits until `count` requests were attempted, then stops and lets the in-flight request finish. */
async function sendRequests(ctl: TrafficController, count: number, overrides?: Partial<TrafficSettings>): Promise<TrafficStatus> {
    ctl.start(settings(overrides));
    try {
        await waitFor(() => ctl.status().requests >= count);
    } finally {
        ctl.stop();
        await ctl.idle();
    }
    return ctl.status();
}

const bodyOf = (call: Call): Array<{ level: string }> => JSON.parse(call.body) as Array<{ level: string }>;

describe('createTrafficController sends batches', () => {
    it('totals match the bodies the fake received', async () => {
        const fake = fakeFetch();
        const status = await sendRequests(controllerFor(fake), 4);
        const batches = fake.calls.map(bodyOf);
        const levels: Record<string, number> = { debug: 0, info: 0, warn: 0, error: 0 };
        for (const record of batches.flat()) {
            levels[record.level] += 1;
        }
        expect(status.requests).toBe(fake.calls.length);
        expect(status.records).toBe(batches.flat().length);
        expect(status.byStatus).toEqual({ '202': fake.calls.length });
        expect(status.noResponse).toBe(0);
        expect(status.levels).toEqual(levels);
    });

    it('every body is a JSON array of 1 to 20 records that pass LogRecordSchema', async () => {
        const fake = fakeFetch();
        await sendRequests(controllerFor(fake), 3);
        for (const call of fake.calls) {
            const batch: unknown = JSON.parse(call.body);
            expect(Array.isArray(batch)).toBe(true);
            const records = batch as unknown[];
            expect(records.length).toBeGreaterThanOrEqual(1);
            expect(records.length).toBeLessThanOrEqual(20);
            for (const record of records) {
                expect(LogRecordSchema.safeParse(record).success).toBe(true);
            }
        }
    });

    it('sends to the base URL without a trailing slash, with the given key as the bearer token', async () => {
        const fake = fakeFetch();
        await sendRequests(controllerFor(fake), 1, { baseUrl: `${BASE}/`, apiKey: 'secret-key' });
        expect(fake.calls[0].url).toBe(`${BASE}/logs/json`);
        expect(fake.calls[0].headers).toMatchObject({ 'content-type': 'application/json', Authorization: 'Bearer secret-key' });
    });

    it('a fetch that throws counts as no response and records its error', async () => {
        const fake = fakeFetch({ fail: true });
        const status = await sendRequests(controllerFor(fake), 2);
        expect(status.requests).toBeGreaterThanOrEqual(2);
        expect(status.noResponse).toBe(status.requests);
        expect(status.byStatus).toEqual({});
        expect(status.recent[0]).toMatchObject({ status: null, error: 'fetch failed' });
    });

    it('recent keeps the newest 20 first, and lastRequest describes the newest request', async () => {
        const fake = fakeFetch();
        // A high rate only so that 22 requests finish quickly; the controller does not validate the rate.
        const status = await sendRequests(controllerFor(fake), 22, { ratePerSec: 100 });
        const sizes = fake.calls.map((call) => bodyOf(call).length);
        expect(status.recent).toHaveLength(20);
        expect(status.recent.map((sent) => sent.records)).toEqual(sizes.slice(-20).reverse());
        expect(status.lastRequest).toMatchObject({ method: 'POST', url: `${BASE}/logs/json`, bodyTruncated: expect.any(Boolean) });
        expect(status.lastRequest?.headers.Authorization).toMatch(/^Bearer /);
        expect(status.lastRequest?.body.length).toBeLessThanOrEqual(2048);
    });
});

describe('createTrafficController start and stop', () => {
    it('a fresh start resets the totals, and nothing is sent after stop', async () => {
        const fake = fakeFetch();
        const ctl = controllerFor(fake);
        const first = await sendRequests(ctl, 2);
        expect(first.requests).toBeGreaterThanOrEqual(2);
        ctl.start(settings());
        expect(ctl.status()).toMatchObject({ running: true, requests: 0, records: 0, recent: [], lastRequest: null });
        expect(ctl.status().startedAt).not.toBeNull();
        ctl.stop();
        await ctl.idle();
        expect(ctl.status()).toMatchObject({ running: false, baseUrl: null, ratePerSec: null });
        const sent = fake.calls.length;
        await sleep(60);
        expect(fake.calls.length).toBe(sent);
    });

    it('start while running swaps the settings and keeps the totals', async () => {
        const fake = fakeFetch();
        const ctl = controllerFor(fake);
        ctl.start(settings());
        try {
            await waitFor(() => ctl.status().requests >= 2);
            ctl.start(settings({ baseUrl: 'http://other.test', ratePerSec: 4 }));
            expect(ctl.status()).toMatchObject({ baseUrl: 'http://other.test', ratePerSec: 4 });
            expect(ctl.status().requests).toBeGreaterThanOrEqual(2);
        } finally {
            ctl.stop();
            await ctl.idle();
        }
    });
});

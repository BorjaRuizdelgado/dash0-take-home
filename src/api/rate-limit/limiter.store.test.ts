import request from 'supertest';
import type { Options, Store } from 'express-rate-limit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createMemoryKeyStore } from '../auth/keyStore';
import type { LogRecord } from '../../shared/logRecord';
import type { LogSink } from '../logs/sink';

const keyStore = createMemoryKeyStore([
    { id: 'a', key: 'key-a' },
    { id: 'b', key: 'key-b' },
]);

const LONG_WINDOW_MS = 60_000;

const BATCH = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hi' }];

function fakeSink() {
    const pushed: LogRecord[][] = [];
    const sink: LogSink = {
        push: async (records) => {
            pushed.push(records);
        },
    };
    return { sink, pushed };
}

// One store object per app (express-rate-limit rejects a store instance reused by two limiters), all backed by the same counts.
function sharedMapStore(counts: Map<string, number>): Store {
    let windowMs = LONG_WINDOW_MS;
    return {
        init: (options: Options) => {
            windowMs = options.windowMs;
        },
        increment: (key: string) => {
            const totalHits = (counts.get(key) ?? 0) + 1;
            counts.set(key, totalHits);
            return { totalHits, resetTime: new Date(Date.now() + windowMs) };
        },
        decrement: (key: string) => {
            counts.set(key, Math.max(0, (counts.get(key) ?? 0) - 1));
        },
        resetKey: (key: string) => {
            counts.delete(key);
        },
    };
}

function failingStore(error: Error): Store {
    return {
        increment: () => Promise.reject(error),
        decrement: () => {},
        resetKey: () => {},
    };
}

function setup(limit: number, store?: Store) {
    const fake = fakeSink();
    const app = createApp(fake.sink, {
        bodyLimit: 1024 * 1024,
        maxBatchSize: 1000,
        keyStore,
        rateLimit: { limit, windowMs: LONG_WINDOW_MS },
        rateLimitStore: store,
    });
    return { app, pushed: fake.pushed };
}

function post(app: ReturnType<typeof createApp>, key: string) {
    return request(app).post('/logs/json').set('Authorization', `Bearer ${key}`).send(BATCH);
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('rate limit with a store shared across app instances', () => {
    it('limits a burst split across two apps to the limit in total', async () => {
        const counts = new Map<string, number>();
        const appA = setup(3, sharedMapStore(counts)).app;
        const appB = setup(3, sharedMapStore(counts)).app;

        const statuses: number[] = [];
        for (let i = 0; i < 6; i++) {
            const app = i % 2 === 0 ? appA : appB;
            statuses.push((await post(app, 'key-a')).status);
        }

        expect(statuses.filter((s) => s === 202)).toHaveLength(3);
        expect(statuses.filter((s) => s === 429)).toHaveLength(3);
        expect((await post(appB, 'key-b')).status).toBe(202);
    });
});

describe('rate limit when the store fails', () => {
    it('fails open with 202 and logs a JSON error when increment rejects', async () => {
        const stderrWrite = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        const { app, pushed } = setup(3, failingStore(new Error('redis down')));

        const res = await post(app, 'key-a');

        expect(res.status).toBe(202);
        expect(pushed).toHaveLength(1);

        expect(stderrWrite).toHaveBeenCalledTimes(1);
        const line = JSON.parse(String(stderrWrite.mock.calls[0][0]));
        expect(line.level).toBe('error');
        expect(line.error).toContain('redis down');
    });
});

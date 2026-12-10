import request from 'supertest';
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

function fakeSink() {
    const pushed: LogRecord[][] = [];
    const sink: LogSink = {
        push: async (records) => {
            pushed.push(records);
        },
    };
    return { sink, pushed };
}

function setup(limit: number, windowMs = LONG_WINDOW_MS) {
    const fake = fakeSink();
    const app = createApp(fake.sink, {
        bodyLimit: 1024 * 1024,
        maxBatchSize: 1000,
        keyStore,
        rateLimit: { limit, windowMs },
    });
    return { app, pushed: fake.pushed };
}

const BATCH = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hi' }];

function post(app: ReturnType<typeof createApp>, key: string) {
    return request(app).post('/logs/json').set('Authorization', `Bearer ${key}`).send(BATCH);
}

afterEach(() => {
    vi.useRealTimers();
});

describe('per-key rate limit on /logs', () => {
    it('returns 429 with Retry-After and a JSON error once the limit is exceeded', async () => {
        const { app } = setup(2);

        expect((await post(app, 'key-a')).status).toBe(202);
        expect((await post(app, 'key-a')).status).toBe(202);

        const res = await post(app, 'key-a');

        expect(res.status).toBe(429);
        expect(res.headers['retry-after']).toBeDefined();
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
        expect(res.body).toEqual({ error: expect.any(String) });
    });

    it('limits each key independently', async () => {
        const { app } = setup(2);

        await post(app, 'key-a');
        await post(app, 'key-a');
        expect((await post(app, 'key-a')).status).toBe(429);

        expect((await post(app, 'key-b')).status).toBe(202);
    });

    it('never returns 429 for an invalid-key flood and does not consume the valid key budget', async () => {
        const { app } = setup(2);

        const statuses: number[] = [];
        for (let i = 0; i < 10; i++) {
            statuses.push((await post(app, 'wrong-key')).status);
        }
        expect(statuses).toEqual(Array(10).fill(401));

        expect((await post(app, 'key-a')).status).toBe(202);
        expect((await post(app, 'key-a')).status).toBe(202);
    });

    it('accepts requests again after the window elapses', async () => {
        // Only Date is faked (timers stay real so supertest keeps working), which makes the window deterministic.
        vi.useFakeTimers({ toFake: ['Date'] });
        const { app } = setup(2, 1000);

        await post(app, 'key-a');
        await post(app, 'key-a');
        expect((await post(app, 'key-a')).status).toBe(429);

        vi.setSystemTime(Date.now() + 1001);

        expect((await post(app, 'key-a')).status).toBe(202);
    });

    it('honours a custom limit', async () => {
        const { app } = setup(3);

        await post(app, 'key-a');
        await post(app, 'key-a');
        await post(app, 'key-a');

        expect((await post(app, 'key-a')).status).toBe(429);
    });

    it('does not pass rejected requests to the sink', async () => {
        const { app, pushed } = setup(2);

        await post(app, 'key-a');
        await post(app, 'key-a');
        expect((await post(app, 'key-a')).status).toBe(429);
        expect((await post(app, 'key-a')).status).toBe(429);

        expect(pushed).toHaveLength(2);
        expect(pushed.every((batch) => batch.length === 1)).toBe(true);
    });
});

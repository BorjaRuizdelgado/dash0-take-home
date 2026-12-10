import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { counterTotal, installTestMetrics, type TestMetrics } from '../../shared/testMetrics';
import type { LogSink } from './sink';
import { createMemoryKeyStore } from '../auth/keyStore';
import { QueueUnavailableError } from '../queue/errors';

const AUTH = 'Bearer dev-key-change-me';
const keyStore = createMemoryKeyStore([{ id: 'demo', key: 'dev-key-change-me' }]);
const okSink: LogSink = { push: async () => {} };

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello', ...overrides };
}

function setup(sink: LogSink = okSink) {
    return createApp(sink, { bodyLimit: 1024 * 1024, maxBatchSize: 1000, keyStore, rateLimit: { limit: 1000, windowMs: 1000 } });
}

const rejecting = (error: unknown): LogSink => ({
    push: async () => {
        throw error;
    },
});

describe('records.accepted on POST /logs/json', () => {
    let testMetrics: TestMetrics;

    beforeAll(() => {
        testMetrics = installTestMetrics();
    });

    afterAll(async () => {
        await testMetrics.shutdown();
    });

    it('increments by the number of accepted records', async () => {
        const app = setup();

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send([record(), record(), record()]);

        expect(res.status).toBe(202);
        expect(counterTotal(await testMetrics.collect(), 'records.accepted')).toBe(3);
    });

    it('does not increment for a rejected (400) batch', async () => {
        const app = setup();

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send([record({ level: 'verbose' })]);

        expect(res.status).toBe(400);
        expect(counterTotal(await testMetrics.collect(), 'records.accepted')).toBe(0);
    });

    it('does not increment when the sink fails (503)', async () => {
        const app = setup(rejecting(new QueueUnavailableError('x')));

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send([record(), record()]);

        expect(res.status).toBe(503);
        expect(counterTotal(await testMetrics.collect(), 'records.accepted')).toBe(0);
    });
});

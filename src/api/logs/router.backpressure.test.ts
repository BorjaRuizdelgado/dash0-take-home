import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createMemoryKeyStore } from '../auth/keyStore';
import { createQueueSink, type QueueSinkQueue } from '../queue/queueSink';

const AUTH = 'Bearer dev-key-change-me';
const keyStore = createMemoryKeyStore([{ id: 'demo', key: 'dev-key-change-me' }]);

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello', ...overrides };
}

// A queue that reports 5 waiting jobs, against a limit of 5: full.
function fullQueueApp() {
    const addBulk = vi.fn();
    const getWaitingCount = vi.fn().mockResolvedValue(5);
    const sink = createQueueSink({ addBulk, getWaitingCount } as unknown as QueueSinkQueue, { maxDepth: 5 });
    const app = createApp(sink, { bodyLimit: 1024 * 1024, maxBatchSize: 1000, keyStore, rateLimit: { limit: 1000, windowMs: 1000 } });
    return { app, addBulk };
}

describe('queue-full backpressure on POST /logs/json', () => {
    it('answers an invalid batch with 400 and its details while the queue is full', async () => {
        const { app, addBulk } = fullQueueApp();

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send([record({ level: 'verbose' })]);

        expect(res.status).toBe(400);
        expect(res.body.details).toEqual([expect.objectContaining({ index: 0 })]);
        expect(res.headers['retry-after']).toBeUndefined();
        expect(addBulk).not.toHaveBeenCalled();
    });

    it('answers a valid batch with 503 and Retry-After while the queue is full', async () => {
        const { app, addBulk } = fullQueueApp();

        const res = await request(app).post('/logs/json').set('Authorization', AUTH).send([record()]);

        expect(res.status).toBe(503);
        expect(res.headers['retry-after']).toBe('5');
        expect(res.body).toEqual({ error: 'Queue full' });
        expect(addBulk).not.toHaveBeenCalled();
    });
});

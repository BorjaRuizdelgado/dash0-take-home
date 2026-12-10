import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import request from 'supertest';
import type { LogRecord } from '../shared/logRecord';
import { createApp } from './app';
import { createMemoryKeyStore } from './auth/keyStore';
import { createQueueSink } from './queue/queueSink';
import { createRedisStore } from './rate-limit/redisStore';

// Same options as the API's client in src/api/index.ts.
const REDIS_COMMAND_TIMEOUT_MS = 2_000;
// Longer than the 4 s worst case (two timed-out commands). With exactly 4 s the depth check's timer can fire just after
// the pause ends, so the request sometimes gets 202.
const PAUSE_MS = 6_000;
const TEST_TIMEOUT_MS = 20_000;
const API_KEY = 'key-redis-timeout';

const BATCH = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hi' }];

describe.skipIf(!process.env.REDIS_URL)('API answers 503 when Redis does not reply', () => {
    let queueName: string;
    let keyId: string;
    let client: IORedis;
    let admin: IORedis;
    let queue: Queue<LogRecord>;

    beforeEach(async () => {
        queueName = `logs-it-${randomUUID()}`;
        keyId = `rt-it-${randomUUID()}`;
        client = new IORedis(process.env.REDIS_URL ?? '', {
            maxRetriesPerRequest: null,
            enableOfflineQueue: false,
            commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
        });
        await once(client, 'ready');
        admin = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
        await admin.ping();
        queue = new Queue<LogRecord>(queueName, { connection: client });
    });

    afterEach(async () => {
        await queue.obliterate({ force: true });
        await queue.close();
        await admin.del(`rl:${keyId}`);
        admin.disconnect();
        client.disconnect();
    });

    it(
        'answers 503 JSON within 5 s while Redis is paused, then 202 once it resumes',
        async () => {
            const sink = createQueueSink(queue, { maxDepth: 1000 });
            const app = createApp(sink, {
                bodyLimit: 1024 * 1024,
                maxBatchSize: 1000,
                keyStore: createMemoryKeyStore([{ id: keyId, key: API_KEY }]),
                rateLimit: { limit: 1000, windowMs: 60_000 },
                rateLimitStore: createRedisStore(client),
            });

            const pausedAt = Date.now();
            await admin.call('CLIENT', 'PAUSE', String(PAUSE_MS), 'ALL');

            const started = performance.now();
            const blocked = await request(app).post('/logs/json').set('Authorization', `Bearer ${API_KEY}`).send(BATCH);
            const elapsedMs = performance.now() - started;

            expect(blocked.status).toBe(503);
            expect(blocked.body).toEqual({ error: 'Queue unavailable' });
            expect(elapsedMs).toBeLessThan(5_000);

            // Wait for the pause to end (admin's own commands are paused too).
            await new Promise((resolve) => setTimeout(resolve, Math.max(0, pausedAt + PAUSE_MS + 200 - Date.now())));

            const recovered = await request(app).post('/logs/json').set('Authorization', `Bearer ${API_KEY}`).send(BATCH);
            expect(recovered.status).toBe(202);
            expect(await queue.getWaitingCount()).toBe(BATCH.length);
        },
        TEST_TIMEOUT_MS,
    );
});

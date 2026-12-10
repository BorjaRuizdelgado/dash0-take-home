import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import IORedis from 'ioredis';
import request from 'supertest';
import { createApp } from '../app';
import { createMemoryKeyStore } from '../auth/keyStore';
import type { LogSink } from '../logs/sink';
import { createRedisStore } from './redisStore';

const LONG_WINDOW_MS = 60_000;
const LIMIT = 3;
const API_KEY = 'key-run';

const BATCH = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hi' }];

const noopSink: LogSink = {
    push: () => Promise.resolve(),
};

describe.skipIf(!process.env.REDIS_URL)('shared rate limit against real Redis', () => {
    let client: IORedis;
    let keyId: string;

    beforeEach(async () => {
        keyId = `rl-it-${randomUUID()}`;
        client = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
        await client.ping();
    });

    afterEach(async () => {
        await client.del(`rl:${keyId}`);
        await client.quit();
    });

    // Each replica gets its own store; the counter lives in Redis, so sharing one client here does not weaken the check.
    function createReplica(): ReturnType<typeof createApp> {
        return createApp(noopSink, {
            bodyLimit: 1024 * 1024,
            maxBatchSize: 1000,
            keyStore: createMemoryKeyStore([{ id: keyId, key: API_KEY }]),
            rateLimit: { limit: LIMIT, windowMs: LONG_WINDOW_MS },
            rateLimitStore: createRedisStore(client),
        });
    }

    it('limits a burst split across two replicas to the limit in total', async () => {
        const replicaA = createReplica();
        const replicaB = createReplica();

        const statuses: number[] = [];
        for (let i = 0; i < 6; i++) {
            const app = i % 2 === 0 ? replicaA : replicaB;
            const res = await request(app).post('/logs/json').set('Authorization', `Bearer ${API_KEY}`).send(BATCH);
            statuses.push(res.status);
        }

        expect(statuses.filter((s) => s === 202)).toHaveLength(LIMIT);
        expect(statuses.filter((s) => s === 429)).toHaveLength(statuses.length - LIMIT);
    });
});

// Must stay the FIRST import: it starts OpenTelemetry before express/http/ioredis are loaded. Do not reorder.
import { telemetry } from '../shared/instrument';
import { once } from 'node:events';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { createApp } from './app';
import { createMemoryKeyStore } from './auth/keyStore';
import { loadApiConfig } from './config';
import type { LogRecord } from '../shared/logRecord';
import { stdoutSink, type LogSink } from './logs/sink';
import { createQueueTelemetry, LOG_QUEUE_NAME } from '../shared/queue';
import { observeQueueDepth } from '../shared/metrics';
import { shutdownTelemetry } from '../shared/telemetry';
import { log } from '../shared/log';
import { createQueueSink } from './queue/queueSink';
import { createRedisStore } from './rate-limit/redisStore';

const REDIS_READY_TIMEOUT_MS = 10_000;

interface QueueResources {
    sink: LogSink;
    queue: Queue<LogRecord>;
    redis: IORedis;
}

function createQueueResources(redisUrl: string, maxQueueDepth: number): QueueResources {
    // enableOfflineQueue: false makes commands fail fast while Redis is down, so enqueue returns 503 instead of hanging.
    const redis = new IORedis(redisUrl, { maxRetriesPerRequest: null, enableOfflineQueue: false });
    const queue = new Queue<LogRecord>(LOG_QUEUE_NAME, { connection: redis, telemetry: createQueueTelemetry() });
    queue.on('error', (err) => {
        log('error', `Queue error: ${err.message}`, {}, process.stderr);
    });
    return { sink: createQueueSink(queue, { maxDepth: maxQueueDepth }), queue, redis };
}

// Resolves once the client is ready. Rejects on its first 'error' (fail fast) or after the timeout.
async function waitForRedis(redis: IORedis, timeoutMs: number): Promise<void> {
    if (redis.status === 'ready') {
        return;
    }
    await once(redis, 'ready', { signal: AbortSignal.timeout(timeoutMs) });
}

// Exits the process with code 1 if Redis is not ready in time. The URL is never logged: it may contain credentials.
async function waitForRedisOrExit(redis: IORedis): Promise<void> {
    try {
        await waitForRedis(redis, REDIS_READY_TIMEOUT_MS);
    } catch (err) {
        log(
            'error',
            `Cannot connect to Redis at startup: ${err instanceof Error ? err.message : String(err)}`,
            {},
            process.stderr,
        );
        redis.disconnect();
        await shutdownTelemetry(telemetry);
        process.exit(1);
    }
}

async function main(): Promise<void> {
    const config = loadApiConfig();
    const queueResources = config.redisUrl ? createQueueResources(config.redisUrl, config.maxQueueDepth) : undefined;
    if (queueResources) {
        // The rate-limit store is built on this client, and express-rate-limit loads its scripts at startup,
        // so the client must be ready before createApp runs.
        await waitForRedisOrExit(queueResources.redis);
        // Every API replica reports the same global queue depth, so aggregate across replicas with max, not sum.
        observeQueueDepth(() => queueResources.queue.getWaitingCount());
    }
    const sink: LogSink = queueResources ? queueResources.sink : stdoutSink;
    const rateLimitStore = queueResources ? createRedisStore(queueResources.redis) : undefined;
    const app = createApp(sink, { ...config, keyStore: createMemoryKeyStore(config.apiKeys), rateLimitStore });
    const server = app.listen(config.port, () => {
        log('info', 'Server started', { port: config.port, sink: queueResources ? 'queue' : 'stdout' });
    });

    async function shutdown(signal: string): Promise<void> {
        log('info', `Received ${signal}, shutting down`);
        server.close();
        if (queueResources) {
            try {
                await queueResources.queue.close();
            } catch (err) {
                log(
                    'error',
                    `Failed to close queue: ${err instanceof Error ? err.message : String(err)}`,
                    {},
                    process.stderr,
                );
            }
            queueResources.redis.disconnect();
        }
        await shutdownTelemetry(telemetry);
        process.exit(0);
    }

    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
    log('error', `Startup failed: ${err instanceof Error ? err.message : String(err)}`, {}, process.stderr);
    process.exit(1);
});

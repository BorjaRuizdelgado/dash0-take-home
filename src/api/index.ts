// Must stay the FIRST import: it starts OpenTelemetry before express/http/ioredis are loaded. Do not reorder.
import { telemetry } from '../shared/instrument';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { createApp } from './app';
import { createMemoryKeyStore } from './auth/keyStore';
import { config } from './config';
import type { LogRecord } from '../shared/logRecord';
import { stdoutSink, type LogSink } from './logs/sink';
import { createQueueTelemetry, LOG_QUEUE_NAME } from '../shared/queue';
import { observeQueueDepth } from '../shared/metrics';
import { shutdownTelemetry } from '../shared/telemetry';
import { createQueueSink } from './queue/queueSink';

function log(level: 'info' | 'error', message: string, stream: NodeJS.WriteStream = process.stdout): void {
    stream.write(JSON.stringify({ level, message }) + '\n');
}

interface QueueResources {
    sink: LogSink;
    queue: Queue<LogRecord>;
    redis: IORedis;
}

function createQueueResources(redisUrl: string): QueueResources {
    // enableOfflineQueue: false makes commands fail fast while Redis is down, so enqueue returns 503 instead of hanging.
    const redis = new IORedis(redisUrl, { maxRetriesPerRequest: null, enableOfflineQueue: false });
    const queue = new Queue<LogRecord>(LOG_QUEUE_NAME, { connection: redis, telemetry: createQueueTelemetry() });
    queue.on('error', (err) => {
        log('error', `Queue error: ${err.message}`, process.stderr);
    });
    return { sink: createQueueSink(queue), queue, redis };
}

const keyStore = createMemoryKeyStore(config.apiKeys);
const queueResources = config.redisUrl ? createQueueResources(config.redisUrl) : undefined;
if (queueResources) {
    // Every API replica reports the same global queue depth, so aggregate across replicas with max, not sum.
    observeQueueDepth(() => queueResources.queue.getWaitingCount());
}
const sink: LogSink = queueResources ? queueResources.sink : stdoutSink;
const sinkMode = queueResources ? 'queue' : 'stdout';
const app = createApp(sink, { ...config, keyStore });

const server = app.listen(config.port, () => {
    process.stdout.write(
        JSON.stringify({ level: 'info', message: 'Server started', port: config.port, sink: sinkMode }) + '\n',
    );
});

async function shutdown(signal: string): Promise<void> {
    log('info', `Received ${signal}, shutting down`);
    server.close();
    if (queueResources) {
        try {
            await queueResources.queue.close();
        } catch (err) {
            log('error', `Failed to close queue: ${err instanceof Error ? err.message : String(err)}`, process.stderr);
        }
        queueResources.redis.disconnect();
    }
    await shutdownTelemetry(telemetry);
    process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

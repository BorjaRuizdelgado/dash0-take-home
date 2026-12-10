// Must stay the FIRST import: it starts OpenTelemetry before express/http/ioredis are loaded. Do not reorder.
import { telemetry } from '../shared/instrument';
import IORedis from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { config } from './config';
import type { LogRecord } from '../shared/logRecord';
import { createQueueTelemetry, LOG_QUEUE_NAME } from '../shared/queue';
import { shutdownTelemetry } from '../shared/telemetry';
import { createProcessor } from './processor';

function log(level: 'info' | 'error', message: string, stream: NodeJS.WriteStream = process.stdout): void {
    stream.write(JSON.stringify({ level, message }) + '\n');
}

if (!config.redisUrl) {
    log('error', 'REDIS_URL is required to run the worker', process.stderr);
    process.exit(1);
}

// BullMQ workers need maxRetriesPerRequest: null so blocking commands are retried instead of failing.
const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
// Only used to read the queue depth for the log.process span; it does not consume jobs.
const depthQueue = new Queue<LogRecord>(LOG_QUEUE_NAME, { connection });
const worker = new Worker<LogRecord>(
    LOG_QUEUE_NAME,
    createProcessor({ getQueueDepth: () => depthQueue.getWaitingCount() }),
    {
        connection,
        concurrency: config.concurrency,
        telemetry: createQueueTelemetry(),
    },
);

// Handled so that transient Redis errors do not crash the process.
worker.on('error', (err) => {
    log('error', `Worker error: ${err.message}`, process.stderr);
});

depthQueue.on('error', (err) => {
    log('error', `Queue error: ${err.message}`, process.stderr);
});

worker.on('failed', (job, err) => {
    log(
        'error',
        `Job failed: ${JSON.stringify({ jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message })}`,
        process.stderr,
    );
});

process.stdout.write(
    JSON.stringify({ level: 'info', message: 'Worker started', concurrency: config.concurrency }) + '\n',
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) {
        return;
    }
    shuttingDown = true;
    log('info', `Received ${signal}, shutting down`);
    try {
        // Waits for in-flight jobs to finish before resolving.
        await worker.close();
        await depthQueue.close();
    } catch (err) {
        log('error', `Failed to close worker: ${err instanceof Error ? err.message : String(err)}`, process.stderr);
    }
    connection.disconnect();
    await shutdownTelemetry(telemetry);
    process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

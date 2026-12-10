import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SpanKind, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { MessagingSemconvExporter } from '../shared/messagingSemconv';
import type { LogRecord } from '../shared/logRecord';
import { createQueueTelemetry, JOB_OPTIONS } from '../shared/queue';

const TEST_TIMEOUT_MS = 15_000;
const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'messaging' };

const exporter = new InMemorySpanExporter();
const connections: IORedis[] = [];
let completedJobs = 0;

function createConnection(): IORedis {
    const connection = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
    connections.push(connection);
    return connection;
}

function findSpan(kind: SpanKind, operation: string): ReadableSpan | undefined {
    return exporter.getFinishedSpans().find((span) => span.kind === kind && span.attributes['bullmq.queue.operation'] === operation);
}

// Waits until the job completed and both its producer and consumer spans have been exported.
async function waitForSpans(): Promise<void> {
    const deadline = Date.now() + TEST_TIMEOUT_MS;
    while (completedJobs !== 1 || !findSpan(SpanKind.PRODUCER, 'addBulk') || !findSpan(SpanKind.CONSUMER, 'process')) {
        if (Date.now() > deadline) {
            throw new Error(`timed out after ${TEST_TIMEOUT_MS}ms waiting for the job and its spans`);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

describe.skipIf(!process.env.REDIS_URL)('messaging semantic conventions on BullMQ spans against real Redis', () => {
    let sdk: NodeSDK;
    let queueName: string;
    let queue: Queue<LogRecord>;
    let worker: Worker<LogRecord>;

    beforeAll(() => {
        // Another test in this worker may have registered the global provider; clear it so this SDK owns it.
        trace.disable();
        sdk = new NodeSDK({
            autoDetectResources: false,
            instrumentations: [],
            spanProcessors: [new SimpleSpanProcessor({ exporter: new MessagingSemconvExporter(exporter) })],
        });
        sdk.start();
    });

    afterAll(async () => {
        await sdk.shutdown();
    });

    beforeEach(async () => {
        queueName = `logs-messaging-test-${randomUUID()}`;
        completedJobs = 0;
        exporter.reset();
        queue = new Queue<LogRecord>(queueName, { connection: createConnection(), telemetry: createQueueTelemetry() });
        worker = new Worker<LogRecord>(queueName, async () => {}, {
            connection: createConnection(),
            telemetry: createQueueTelemetry(),
        });
        worker.on('completed', () => { completedJobs += 1; });
    });

    afterEach(async () => {
        await worker.close();
        await queue.obliterate({ force: true });
        await queue.close();
        for (const connection of connections.splice(0)) {
            connection.disconnect();
        }
    });

    it('gives the real addBulk and process spans the messaging attributes for the queue', async () => {
        await queue.addBulk([{ name: 'log', data: record, opts: JOB_OPTIONS }]);
        await waitForSpans();

        const producer = findSpan(SpanKind.PRODUCER, 'addBulk');
        const consumer = findSpan(SpanKind.CONSUMER, 'process');
        expect(producer?.attributes).toMatchObject({
            'messaging.system': 'bullmq',
            'messaging.destination.name': queueName,
            'messaging.operation.type': 'send',
            'messaging.operation.name': 'addBulk',
            'messaging.batch.message_count': 1,
        });
        expect(consumer?.attributes).toMatchObject({
            'messaging.system': 'bullmq',
            'messaging.destination.name': queueName,
            'messaging.operation.type': 'process',
            'messaging.operation.name': 'process',
        });
    }, TEST_TIMEOUT_MS);
});

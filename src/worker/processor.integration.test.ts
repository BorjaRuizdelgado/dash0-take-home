import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { LogRecord } from '../shared/logRecord';
import { createQueueTelemetry, JOB_OPTIONS } from '../shared/queue';
import { createProcessor } from './processor';

const TEST_TIMEOUT_MS = 15_000;
const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'processed' };
const exporter = new InMemorySpanExporter();

function operationOf(span: ReadableSpan): unknown {
    return span.attributes['bullmq.queue.operation'];
}

describe.skipIf(!process.env.REDIS_URL)('log.process span from a real worker against real Redis', () => {
    let sdk: NodeSDK;
    let connections: IORedis[];
    let queue: Queue<LogRecord>;
    let worker: Worker<LogRecord>;

    beforeAll(() => {
        sdk = new NodeSDK({
            autoDetectResources: false,
            instrumentations: [],
            spanProcessors: [new SimpleSpanProcessor({ exporter })],
        });
        sdk.start();
    });

    afterAll(async () => {
        await sdk.shutdown();
    });

    beforeEach(() => {
        exporter.reset();
        const queueName = `logs-process-test-${randomUUID()}`;
        connections = [new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null }), new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null })];
        queue = new Queue<LogRecord>(queueName, { connection: connections[0], telemetry: createQueueTelemetry() });
        worker = new Worker<LogRecord>(queueName, createProcessor({ sleep: async () => {}, write: () => {} }), {
            connection: connections[1],
            telemetry: createQueueTelemetry(),
        });
    });

    afterEach(async () => {
        await worker.close();
        await queue.obliterate({ force: true });
        await queue.close();
        connections.forEach((connection) => connection.disconnect());
    });

    it('nests the log.process span under the consumer span in the API request trace', async () => {
        const completed = new Promise<void>((resolve) => worker.once('completed', () => resolve()));
        let traceId: string | undefined;
        await trace.getTracer('tracing-test').startActiveSpan('api request', async (root) => {
            traceId = root.spanContext().traceId;
            await queue.addBulk([{ name: 'log', data: record, opts: JOB_OPTIONS }]).finally(() => root.end());
        });
        await completed;
        await worker.close();

        const spans = exporter.getFinishedSpans();
        const consumer = spans.find((span) => operationOf(span) === 'process');
        const processSpan = spans.find((span) => span.name === 'log.process');
        expect(consumer).toBeDefined();
        expect(processSpan).toBeDefined();
        expect(processSpan?.spanContext().traceId).toBe(traceId);
        expect(processSpan?.parentSpanContext?.spanId).toBe(consumer?.spanContext().spanId);
    }, TEST_TIMEOUT_MS);
});

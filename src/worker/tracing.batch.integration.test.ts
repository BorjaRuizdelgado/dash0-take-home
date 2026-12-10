import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SpanKind, trace, type SpanContext } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { LogRecord } from '../shared/logRecord';
import { createQueueTelemetry, JOB_OPTIONS } from '../shared/queue';
import { buildInstrumentations } from '../shared/telemetry';

// Companion to tracing.integration.test.ts: the same trace checks for a 50-record batch, run with the API's
// instrumentation list. Kept in its own file to stay under the max-lines limit.
// The ioredis instrumentation does not patch ioredis inside vitest (it is loaded before the SDK starts), so the
// "no ioredis spans" check here guards against regressions in the API's list only. The per-service split itself was
// checked against the compose stack's collector output (API: 0 ioredis spans per batch, worker: still recorded).
const TEST_TIMEOUT_MS = 15_000;
const BATCH_SIZE = 50;
const API_SPAN_NAME = 'api request';
const IOREDIS_SCOPE = '@opentelemetry/instrumentation-ioredis';
const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'traced' };

const exporter = new InMemorySpanExporter();
const connections: IORedis[] = [];
let completedJobs = 0;

function createConnection(): IORedis {
    const connection = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
    connections.push(connection);
    return connection;
}

function operationOf(span: ReadableSpan): unknown {
    return span.attributes['bullmq.queue.operation'];
}

function isRedisSpan(span: ReadableSpan): boolean {
    return span.instrumentationScope.name === IOREDIS_SCOPE || span.attributes['db.system'] === 'redis';
}

// True when the span's parent chain reaches the span with id `ancestorId`.
function isDescendantOf(span: ReadableSpan, ancestorId: string): boolean {
    const byId = new Map(exporter.getFinishedSpans().map((s) => [s.spanContext().spanId, s]));
    let parentId = span.parentSpanContext?.spanId;
    while (parentId) {
        if (parentId === ancestorId) {
            return true;
        }
        parentId = byId.get(parentId)?.parentSpanContext?.spanId;
    }
    return false;
}

// Waits until every job completed and its process and complete spans have been exported.
async function waitForJobSpans(queueName: string): Promise<void> {
    const deadline = Date.now() + TEST_TIMEOUT_MS;
    const ready = () => {
        const jobSpans = exporter.getFinishedSpans().filter((span) => span.attributes['bullmq.queue.name'] === queueName);
        const count = (operation: string) => jobSpans.filter((span) => operationOf(span) === operation).length;
        return completedJobs === BATCH_SIZE && count('process') === BATCH_SIZE && count('complete') === BATCH_SIZE;
    };
    while (!ready()) {
        if (Date.now() > deadline) {
            throw new Error(`timed out after ${TEST_TIMEOUT_MS}ms waiting for the batch and its spans`);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

describe.skipIf(!process.env.REDIS_URL)('trace of a 50-record batch against real Redis', () => {
    let sdk: NodeSDK;
    let queueName: string;
    let queue: Queue<LogRecord>;
    let worker: Worker<LogRecord> | undefined;

    beforeAll(() => {
        // The instrumentations are the API's list (src/api/instrument.ts, redisSpans: false), because the request
        // below enqueues the way the API does. The tracer provider and propagator come from NodeSDK as in the sibling file.
        sdk = new NodeSDK({
            autoDetectResources: false,
            instrumentations: buildInstrumentations({ redisSpans: false }),
            spanProcessors: [new SimpleSpanProcessor({ exporter })],
        });
        sdk.start();
    });

    afterAll(async () => {
        await sdk.shutdown();
    });

    beforeEach(() => {
        queueName = `logs-batch-trace-test-${randomUUID()}`;
        completedJobs = 0;
        exporter.reset();
        queue = new Queue<LogRecord>(queueName, { connection: createConnection(), telemetry: createQueueTelemetry() });
    });

    afterEach(async () => {
        await worker?.close();
        worker = undefined;
        await queue.obliterate({ force: true });
        await queue.close();
        for (const connection of connections.splice(0)) {
            connection.disconnect();
        }
    });

    it('adds no ioredis spans to a 50-record enqueue, keeps one addBulk span and joins every job to the request trace', async () => {
        worker = new Worker<LogRecord>(queueName, async () => {}, { connection: createConnection(), telemetry: createQueueTelemetry() });
        worker.on('completed', () => { completedJobs += 1; });
        let rootContext: SpanContext | undefined;
        await trace.getTracer('tracing-test').startActiveSpan(API_SPAN_NAME, async (root) => {
            rootContext = root.spanContext();
            const jobs = Array.from({ length: BATCH_SIZE }, () => ({ name: 'log', data: record, opts: JOB_OPTIONS }));
            await queue.addBulk(jobs).finally(() => root.end());
        });
        await waitForJobSpans(queueName);

        const traceId = rootContext?.traceId;
        const root = exporter.getFinishedSpans().find((span) => span.name === API_SPAN_NAME);
        expect(root?.spanContext().spanId).toBe(rootContext?.spanId);

        // The request's trace (API side, then the worker's job spans) has no Redis spans at all.
        const traceSpans = exporter.getFinishedSpans().filter((span) => span.spanContext().traceId === traceId);
        expect(traceSpans.filter(isRedisSpan)).toEqual([]);

        const producers = traceSpans.filter((span) => operationOf(span) === 'addBulk');
        expect(producers).toHaveLength(1);
        expect(producers[0].kind).toBe(SpanKind.PRODUCER);

        const consumers = traceSpans.filter((span) => operationOf(span) === 'process');
        expect(consumers).toHaveLength(BATCH_SIZE);
        for (const span of consumers) {
            expect(isDescendantOf(span, root?.spanContext().spanId ?? '')).toBe(true);
        }
    }, TEST_TIMEOUT_MS);
});

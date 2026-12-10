import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { context, propagation, ROOT_CONTEXT, SpanKind, trace, type SpanContext } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { LogRecord } from '../shared/logRecord';
import { createQueueTelemetry, JOB_OPTIONS } from '../shared/queue';

const TEST_TIMEOUT_MS = 15_000;
const API_SPAN_NAME = 'api request';
// BullMQ also starts background spans (stalled checks) in their own traces; only the job lifecycle is asserted.
const JOB_OPERATIONS = ['addBulk', 'process', 'complete'];
const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'traced' };

const exporter = new InMemorySpanExporter();
const connections: IORedis[] = [];
let completedJobs = 0;

function createConnection(): IORedis {
    const connection = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
    connections.push(connection);
    return connection;
}

function startWorker(queueName: string): Worker<LogRecord> {
    const worker = new Worker<LogRecord>(queueName, async () => {}, {
        connection: createConnection(),
        telemetry: createQueueTelemetry(),
    });
    worker.on('completed', () => { completedJobs += 1; });
    return worker;
}

function operationOf(span: ReadableSpan): unknown {
    return span.attributes['bullmq.queue.operation'];
}

function findJobSpans(queueName: string): ReadableSpan[] {
    return exporter
        .getFinishedSpans()
        .filter((span) => span.attributes['bullmq.queue.name'] === queueName && JOB_OPERATIONS.includes(operationOf(span) as string));
}

function findSpan(predicate: (span: ReadableSpan) => boolean, what: string): ReadableSpan {
    const span = exporter.getFinishedSpans().find(predicate);
    if (!span) {
        throw new Error(`no ${what} span was exported`);
    }
    return span;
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

// Waits until the job completed and its producer, consumer and completion spans have been exported.
async function waitForJobSpans(queueName: string): Promise<void> {
    const deadline = Date.now() + TEST_TIMEOUT_MS;
    const ready = () => {
        const names = findJobSpans(queueName).map(operationOf);
        return completedJobs === 1 && JOB_OPERATIONS.every((operation) => names.includes(operation));
    };
    while (!ready()) {
        if (Date.now() > deadline) {
            throw new Error(`timed out after ${TEST_TIMEOUT_MS}ms waiting for the job and its spans`);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

// Enqueues the way the API does (shared JOB_OPTIONS) without importing API code, as the other queue tests do: the
// worker project must not depend on the api project.
async function enqueue(queue: Queue<LogRecord>): Promise<void> {
    await queue.addBulk([{ name: 'log', data: record, opts: JOB_OPTIONS }]);
}

describe.skipIf(!process.env.REDIS_URL)('trace context across the log queue against real Redis', () => {
    let sdk: NodeSDK;
    let queueName: string;
    let queue: Queue<LogRecord>;
    let worker: Worker<LogRecord> | undefined;

    beforeAll(() => {
        // NodeSDK is the SDK wiring this repo already uses. It registers the global tracer provider, the
        // AsyncLocalStorage context manager and the default W3C trace-context propagator. Instrumentations are off.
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
        queueName = `logs-trace-test-${randomUUID()}`;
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

    it('links the API request, the enqueue and the worker job into one trace', async () => {
        worker = startWorker(queueName);
        let rootContext: SpanContext | undefined;
        await trace.getTracer('tracing-test').startActiveSpan(API_SPAN_NAME, async (root) => {
            rootContext = root.spanContext();
            await enqueue(queue).finally(() => root.end());
        });
        await waitForJobSpans(queueName);

        const root = findSpan((span) => span.name === API_SPAN_NAME, API_SPAN_NAME);
        const producer = findSpan((span) => operationOf(span) === 'addBulk', 'addBulk');
        const consumer = findSpan((span) => operationOf(span) === 'process', 'process');

        expect(root.spanContext().spanId).toBe(rootContext?.spanId);
        expect(root.parentSpanContext).toBeUndefined();
        expect(producer.kind).toBe(SpanKind.PRODUCER);
        expect(consumer.kind).toBe(SpanKind.CONSUMER);
        for (const span of [root, producer, consumer]) {
            expect(span.spanContext().traceId).toBe(rootContext?.traceId);
        }
        expect(isDescendantOf(consumer, root.spanContext().spanId)).toBe(true);
    }, TEST_TIMEOUT_MS);

    it('continues a trace that arrived in an incoming traceparent header', async () => {
        worker = startWorker(queueName);
        const incomingTraceId = '4bf92f3577b34da6a3ce929d0e0e4736';
        const incomingSpanId = '00f067aa0ba902b7';
        const incomingContext = propagation.extract(ROOT_CONTEXT, {
            traceparent: `00-${incomingTraceId}-${incomingSpanId}-01`,
        });
        await context.with(incomingContext, () =>
            trace
                .getTracer('tracing-test')
                .startActiveSpan(API_SPAN_NAME, async (root) => enqueue(queue).finally(() => root.end())),
        );
        await waitForJobSpans(queueName);

        const root = findSpan((span) => span.name === API_SPAN_NAME, API_SPAN_NAME);
        expect(root.spanContext().traceId).toBe(incomingTraceId);
        expect(root.parentSpanContext?.spanId).toBe(incomingSpanId);

        const jobSpans = findJobSpans(queueName);
        expect(jobSpans.map(operationOf).sort()).toEqual([...JOB_OPERATIONS].sort());
        for (const span of jobSpans) {
            expect(span.spanContext().traceId).toBe(incomingTraceId);
        }
    }, TEST_TIMEOUT_MS);
});

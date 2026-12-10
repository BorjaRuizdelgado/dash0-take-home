import { SpanStatusCode } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LogRecord } from '../shared/logRecord';
import { createProcessor, type ProcessorDeps } from './processor';

const SPAN_NAME = 'log.process';
const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'error', message: 'disk full', meta: { service: 'disk-monitor' } };

const exporter = new InMemorySpanExporter();
let sdk: NodeSDK;

function fakes(overrides: ProcessorDeps = {}): ProcessorDeps {
    return { sleep: async () => {}, write: () => {}, random: () => 0, ...overrides };
}

async function runProcessor(data: LogRecord, attemptsMade: number, deps: ProcessorDeps): Promise<void> {
    await createProcessor(deps)({ data, attemptsMade, opts: {} });
}

function onlySpan(): ReadableSpan {
    const spans = exporter.getFinishedSpans().filter((span) => span.name === SPAN_NAME);
    expect(spans).toHaveLength(1);
    return spans[0];
}

describe('createProcessor log.process span', () => {
    beforeAll(() => {
        // Same SDK wiring as the other tracing tests, with an in-memory exporter and no instrumentations.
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
    });

    it('records level, service, queue depth and retry count', async () => {
        await runProcessor(record, 0, fakes({ getQueueDepth: async () => 7 }));

        const span = onlySpan();
        expect(span.attributes['log.level']).toBe('error');
        expect(span.attributes['log.service']).toBe('disk-monitor');
        expect(span.attributes['queue.depth']).toBe(7);
        expect(span.attributes['worker.retry_count']).toBe(0);
    });

    it('sets log.service to unknown when the record has no meta.service', async () => {
        const withoutMeta: LogRecord = { timestamp: record.timestamp, level: record.level, message: record.message };
        await runProcessor(withoutMeta, 0, fakes({ getQueueDepth: async () => 0 }));

        const span = onlySpan();
        expect(span.attributes['log.level']).toBe('error');
        expect(span.attributes['log.service']).toBe('unknown');
    });

    it('records the concurrency limit and the jobs in flight when each job starts', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const process = createProcessor(fakes({ concurrency: 5, sleep: () => gate }));
        const runs = [process({ data: record, attemptsMade: 0, opts: {} }), process({ data: record, attemptsMade: 0, opts: {} })];
        release();
        await Promise.all(runs);
        await process({ data: record, attemptsMade: 0, opts: {} });

        const spans = exporter.getFinishedSpans().filter((span) => span.name === SPAN_NAME);
        expect(spans.map((span) => span.attributes['worker.in_flight'])).toEqual([1, 2, 1]);
        expect(spans.every((span) => span.attributes['worker.concurrency'] === 5)).toBe(true);
    });

    it('marks the span as failed with a SimulatedFailureError for meta.simulateFailure', async () => {
        const failing: LogRecord = { ...record, meta: { service: 'disk-monitor', simulateFailure: true } };
        await expect(runProcessor(failing, 2, fakes())).rejects.toThrow('meta.simulateFailure');

        const span = onlySpan();
        expect(span.status.code).toBe(SpanStatusCode.ERROR);
        expect(span.attributes['worker.retry_count']).toBe(2);
        const exception = span.events.find((event) => event.name === 'exception');
        expect(exception?.attributes?.['exception.type']).toBe('SimulatedFailureError');
    });

    it('reports the attempt number as worker.retry_count on a retry', async () => {
        await runProcessor(record, 1, fakes());

        expect(onlySpan().attributes['worker.retry_count']).toBe(1);
    });

    it('marks the span as failed, records the exception and rethrows when write throws', async () => {
        const error = new Error('stdout closed');
        const processing = runProcessor(record, 0, fakes({
            write: () => {
                throw error;
            },
        }));

        await expect(processing).rejects.toBe(error);
        const span = onlySpan();
        expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: 'stdout closed' });
        expect(span.events.map((event) => event.name)).toContain('exception');
    });

    it('still succeeds and omits queue.depth when getQueueDepth rejects', async () => {
        await expect(runProcessor(record, 0, fakes({ getQueueDepth: () => Promise.reject(new Error('redis down')) }))).resolves.toBeUndefined();

        const span = onlySpan();
        expect(span.attributes).not.toHaveProperty('queue.depth');
        expect(span.status.code).not.toBe(SpanStatusCode.ERROR);
    });
});

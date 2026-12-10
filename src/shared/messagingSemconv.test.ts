import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SpanKind, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { MessagingSemconvExporter } from './messagingSemconv';

const exporter = new InMemorySpanExporter();
let sdk: NodeSDK;

// Creates a span the way bullmq-otel does: start it, then set the bullmq.* attributes, then end it.
function bullmqSpan(name: string, kind: SpanKind, attributes: Record<string, string | number>): void {
    const span = trace.getTracer('messaging-test').startSpan(name, { kind });
    span.setAttributes(attributes);
    span.end();
}

function exported(name: string): ReadableSpan {
    const span = exporter.getFinishedSpans().find((s) => s.name === name);
    if (!span) {
        throw new Error(`no span named ${name} was exported`);
    }
    return span;
}

describe('MessagingSemconvExporter', () => {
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

    beforeEach(() => {
        exporter.reset();
    });

    it('adds the messaging attributes to a PRODUCER addBulk span', () => {
        bullmqSpan('addBulk logs', SpanKind.PRODUCER, {
            'bullmq.queue.name': 'logs',
            'bullmq.queue.operation': 'addBulk',
            'bullmq.job.bulk.count': 2,
        });

        const span = exported('addBulk logs');
        expect(span.attributes).toMatchObject({
            'messaging.system': 'bullmq',
            'messaging.destination.name': 'logs',
            'messaging.operation.type': 'send',
            'messaging.operation.name': 'addBulk',
            'messaging.batch.message_count': 2,
        });
    });

    it('marks a CONSUMER process span as process and omits the batch count', () => {
        bullmqSpan('process logs', SpanKind.CONSUMER, {
            'bullmq.queue.name': 'logs',
            'bullmq.queue.operation': 'process',
        });

        const span = exported('process logs');
        expect(span.attributes['messaging.operation.type']).toBe('process');
        expect(span.attributes['messaging.destination.name']).toBe('logs');
        expect(span.attributes['messaging.operation.name']).toBe('process');
        expect(span.attributes).not.toHaveProperty('messaging.batch.message_count');
    });

    it('leaves an INTERNAL span with bullmq attributes unchanged', () => {
        bullmqSpan('internal logs', SpanKind.INTERNAL, {
            'bullmq.queue.name': 'logs',
            'bullmq.queue.operation': 'stalledCheck',
        });

        const span = exported('internal logs');
        expect(Object.keys(span.attributes).filter((key) => key.startsWith('messaging.'))).toEqual([]);
        expect(span.attributes['bullmq.queue.name']).toBe('logs');
    });

    it('leaves a PRODUCER span without bullmq attributes unchanged', () => {
        bullmqSpan('GET /logs', SpanKind.PRODUCER, { 'http.method': 'GET' });

        const span = exported('GET /logs');
        expect(span.attributes).toEqual({ 'http.method': 'GET' });
    });
});

import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { log } from './log';

const exporter = new InMemorySpanExporter();
let sdk: NodeSDK;

function fakeStream() {
    const write = vi.fn().mockReturnValue(true);
    return { stream: { write } as unknown as NodeJS.WriteStream, write };
}

function parsedLine(write: ReturnType<typeof vi.fn>): Record<string, unknown> {
    expect(write).toHaveBeenCalledTimes(1);
    const line = String(write.mock.calls[0][0]);
    expect(line.endsWith('\n')).toBe(true);
    return JSON.parse(line);
}

describe('log', () => {
    beforeAll(() => {
        // Same SDK wiring as processor.tracing.test.ts: in-memory exporter, no instrumentations. It also
        // registers the global context manager, so startActiveSpan makes the span active.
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

    it('adds trace_id and span_id equal to the active span context', () => {
        const tracer = trace.getTracer('log-test');
        const { stream, write } = fakeStream();

        tracer.startActiveSpan('request', (span) => {
            const { traceId, spanId } = span.spanContext();
            log('info', 'inside span', {}, stream);
            span.end();

            const line = parsedLine(write);
            expect(line.trace_id).toBe(traceId);
            expect(line.span_id).toBe(spanId);
        });
    });

    it('omits trace_id and span_id outside any span', () => {
        const { stream, write } = fakeStream();

        log('info', 'outside span', {}, stream);

        const line = parsedLine(write);
        expect(line).not.toHaveProperty('trace_id');
        expect(line).not.toHaveProperty('span_id');
        expect(line).toEqual({ level: 'info', message: 'outside span' });
    });

    it('merges fields after level and message, then trace ids', () => {
        const tracer = trace.getTracer('log-test');
        const { stream, write } = fakeStream();

        tracer.startActiveSpan('request', (span) => {
            log('error', 'Request failed', { status: 500, error: 'boom' }, stream);
            span.end();
        });

        const line = parsedLine(write);
        expect(line).toMatchObject({ level: 'error', message: 'Request failed', status: 500, error: 'boom' });
        expect(Object.keys(line)).toEqual(['level', 'message', 'status', 'error', 'trace_id', 'span_id']);
    });

    it('writes to the given stream and not to process.stdout by default', () => {
        const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
        const { stream, write } = fakeStream();

        log('info', 'custom stream', {}, stream);

        expect(write).toHaveBeenCalledTimes(1);
        expect(stdout).not.toHaveBeenCalled();
        stdout.mockRestore();
    });

    it('never throws, even when the stream fails', () => {
        const stream = {
            write: () => {
                throw new Error('stream closed');
            },
        } as unknown as NodeJS.WriteStream;

        expect(() => log('info', 'still fine', {}, stream)).not.toThrow();
    });

    it('never throws when fields cannot be serialized', () => {
        const { stream, write } = fakeStream();
        const circular: Record<string, unknown> = {};
        circular.self = circular;

        expect(() => log('error', 'circular', { payload: circular }, stream)).not.toThrow();
        expect(write).not.toHaveBeenCalled();
    });
});

import { describe, expect, it } from 'vitest';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { buildInstrumentations, shutdownTelemetry, startTelemetry } from './telemetry';

const ENDPOINT = 'http://localhost:4317';

describe('startTelemetry', () => {
    it('returns undefined when OTEL_SDK_DISABLED=true, even if an endpoint is set', () => {
        const sdk = startTelemetry({ OTEL_SDK_DISABLED: 'true', OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }, { redisSpans: false });

        expect(sdk).toBeUndefined();
    });

    it('returns undefined when no endpoint variable is set', () => {
        expect(startTelemetry({}, { redisSpans: false })).toBeUndefined();
    });

    it('returns undefined when the endpoint variables are empty strings', () => {
        const sdk = startTelemetry(
            {
                OTEL_EXPORTER_OTLP_ENDPOINT: '',
                OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '',
                OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: '',
            },
            { redisSpans: false },
        );

        expect(sdk).toBeUndefined();
    });

    it.each([true, false])('starts an SDK when an endpoint is set (redisSpans: %s), and shuts it down cleanly', async (redisSpans) => {
        const sdk = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }, { redisSpans });
        try {
            expect(sdk).toBeInstanceOf(NodeSDK);
        } finally {
            await expect(shutdownTelemetry(sdk)).resolves.toBeUndefined();
        }
    });
});

describe('buildInstrumentations', () => {
    it('registers ioredis when redisSpans is true', () => {
        const instrumentations = buildInstrumentations({ redisSpans: true });

        expect(instrumentations.some((instrumentation) => instrumentation instanceof IORedisInstrumentation)).toBe(true);
        expect(instrumentations.map((instrumentation) => instrumentation.instrumentationName)).toEqual(
            expect.arrayContaining(['@opentelemetry/instrumentation-http', '@opentelemetry/instrumentation-express']),
        );
    });

    it('leaves ioredis out when redisSpans is false, but keeps http and express', () => {
        const instrumentations = buildInstrumentations({ redisSpans: false });

        expect(instrumentations.some((instrumentation) => instrumentation instanceof IORedisInstrumentation)).toBe(false);
        expect(instrumentations.map((instrumentation) => instrumentation.instrumentationName).sort()).toEqual([
            '@opentelemetry/instrumentation-express',
            '@opentelemetry/instrumentation-http',
        ]);
    });
});

describe('shutdownTelemetry', () => {
    it('resolves when there is no SDK', async () => {
        await expect(shutdownTelemetry(undefined)).resolves.toBeUndefined();
    });
});

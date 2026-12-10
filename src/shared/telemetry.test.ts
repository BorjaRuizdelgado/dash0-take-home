import { describe, expect, it } from 'vitest';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { shutdownTelemetry, startTelemetry } from './telemetry';

const ENDPOINT = 'http://localhost:4317';

describe('startTelemetry', () => {
    it('returns undefined when OTEL_SDK_DISABLED=true, even if an endpoint is set', () => {
        const sdk = startTelemetry({ OTEL_SDK_DISABLED: 'true', OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT });

        expect(sdk).toBeUndefined();
    });

    it('returns undefined when no endpoint variable is set', () => {
        expect(startTelemetry({})).toBeUndefined();
    });

    it('returns undefined when the endpoint variables are empty strings', () => {
        const sdk = startTelemetry({
            OTEL_EXPORTER_OTLP_ENDPOINT: '',
            OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '',
            OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: '',
        });

        expect(sdk).toBeUndefined();
    });

    it('starts an SDK when an endpoint is set, and shuts it down cleanly', async () => {
        const sdk = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT });
        try {
            expect(sdk).toBeInstanceOf(NodeSDK);
        } finally {
            await expect(shutdownTelemetry(sdk)).resolves.toBeUndefined();
        }
    });
});

describe('shutdownTelemetry', () => {
    it('resolves when there is no SDK', async () => {
        await expect(shutdownTelemetry(undefined)).resolves.toBeUndefined();
    });
});

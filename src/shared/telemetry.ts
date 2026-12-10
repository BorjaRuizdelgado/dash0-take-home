import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { MessagingSemconvExporter } from './messagingSemconv';

// Any of these being set turns telemetry on. Everything else (endpoint, headers, service name) is read by the
// exporters and NodeSDK from the standard OTEL_* environment variables.
const ENDPOINT_VARS = [
    'OTEL_EXPORTER_OTLP_ENDPOINT',
    'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
    'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
] as const;

function logError(message: string): void {
    process.stderr.write(JSON.stringify({ level: 'error', message }) + '\n');
}

function isEnabled(env: NodeJS.ProcessEnv): boolean {
    if (env.OTEL_SDK_DISABLED === 'true') {
        return false;
    }
    return ENDPOINT_VARS.some((name) => Boolean(env[name]));
}

/**
 * Starts the OpenTelemetry SDK when an OTLP endpoint is configured. Returns undefined (and registers nothing)
 * otherwise. Startup failures are logged and swallowed so telemetry can never stop the app from running.
 */
export function startTelemetry(env: NodeJS.ProcessEnv = process.env): NodeSDK | undefined {
    if (!isEnabled(env)) {
        return undefined;
    }

    try {
        const sdk = new NodeSDK({
            traceExporter: new MessagingSemconvExporter(new OTLPTraceExporter()),
            metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
            instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation(), new IORedisInstrumentation()],
        });
        sdk.start();
        return sdk;
    } catch (err) {
        logError(`Failed to start telemetry: ${err instanceof Error ? err.message : String(err)}`);
        return undefined;
    }
}

/** Flushes pending telemetry and stops the SDK. Never throws; failures are logged to stderr. */
export async function shutdownTelemetry(sdk: NodeSDK | undefined): Promise<void> {
    if (!sdk) {
        return;
    }
    try {
        await sdk.shutdown();
    } catch (err) {
        logError(`Failed to shut down telemetry: ${err instanceof Error ? err.message : String(err)}`);
    }
}

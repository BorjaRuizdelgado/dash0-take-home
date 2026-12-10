import { metrics } from '@opentelemetry/api';
import {
    AggregationTemporality,
    InMemoryMetricExporter,
    MeterProvider,
    PeriodicExportingMetricReader,
    type DataPoint,
    type MetricData,
} from '@opentelemetry/sdk-metrics';

export interface TestMetrics {
    /** Returns the metrics recorded since the previous call (delta temporality), flattened across scopes. */
    collect(): Promise<MetricData[]>;
    shutdown(): Promise<void>;
}

/**
 * Registers a global MeterProvider backed by an in-memory exporter. Call once per test file, before any instrument is
 * used. The reader never exports on its own; each collect() forces one collection.
 */
export function installTestMetrics(): TestMetrics {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.DELTA);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 });
    const provider = new MeterProvider({ readers: [reader] });
    metrics.setGlobalMeterProvider(provider);

    return {
        async collect() {
            exporter.reset();
            await reader.forceFlush();
            return exporter.getMetrics().flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics));
        },
        shutdown: () => provider.shutdown(),
    };
}

/** Total of a counter's data points, or 0 when the counter did not change in this collection. */
export function counterTotal(collected: MetricData[], name: string): number {
    return dataPointsOf<number>(collected, name).reduce((total, point) => total + point.value, 0);
}

/** Data points of the named metric. The caller states the value type: number for counters and gauges, Histogram for histograms. */
export function dataPointsOf<T>(collected: MetricData[], name: string): DataPoint<T>[] {
    return collected
        .filter((metric) => metric.descriptor.name === name)
        .flatMap((metric) => metric.dataPoints as DataPoint<T>[]);
}

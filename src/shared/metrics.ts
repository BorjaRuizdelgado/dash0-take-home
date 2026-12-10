import {
    type Attributes,
    type Counter,
    type Histogram,
    type ObservableGauge,
    type UpDownCounter,
    metrics,
} from '@opentelemetry/api';

// The single place where service instrument names are defined. All instruments are no-ops until a MeterProvider is
// registered (the SDK is off by default). They are created on first use rather than at import time, because the
// API (1.x) hands out a no-op meter for getMeter() calls made before a provider is registered.

const METER_NAME = 'log-ingestion-service';

interface Instruments {
    recordsAccepted: Counter;
    jobDuration: Histogram;
    jobsFailed: Counter;
    recordsFailed: Counter;
    jobsProcessed: Counter;
    jobsInFlight: UpDownCounter;
    queueDepth: ObservableGauge;
}

let instruments: Instruments | undefined;

function getInstruments(): Instruments {
    if (!instruments) {
        const meter = metrics.getMeter(METER_NAME);
        instruments = {
            recordsAccepted: meter.createCounter('records.accepted', {
                unit: '{record}',
                description: 'Log records accepted by the API and handed to the sink',
            }),
            jobDuration: meter.createHistogram('job.duration', {
                unit: 's',
                description: 'Wall time to process one job',
            }),
            jobsFailed: meter.createCounter('jobs.failed', {
                unit: '{job}',
                description: 'Job attempts that failed',
            }),
            recordsFailed: meter.createCounter('records.failed', {
                unit: '{record}',
                description: 'Log records that failed their last allowed attempt',
            }),
            jobsProcessed: meter.createCounter('jobs.processed', {
                unit: '{job}',
                description: 'Job attempts that completed successfully',
            }),
            jobsInFlight: meter.createUpDownCounter('jobs.in_flight', {
                unit: '{job}',
                description: 'Jobs currently being processed',
            }),
            queueDepth: meter.createObservableGauge('queue.depth', {
                unit: '{job}',
                description: 'Jobs waiting in the log queue',
            }),
        };
    }
    return instruments;
}

export const recordsAccepted = {
    add: (count: number): void => getInstruments().recordsAccepted.add(count),
};

export const jobDuration = {
    record: (seconds: number, attributes?: Attributes): void => getInstruments().jobDuration.record(seconds, attributes),
};

export const jobsFailed = {
    add: (count: number, attributes?: Attributes): void => getInstruments().jobsFailed.add(count, attributes),
};

export const recordsFailed = {
    add: (count: number, attributes?: Attributes): void => getInstruments().recordsFailed.add(count, attributes),
};

export const jobsProcessed = {
    add: (count: number, attributes?: Attributes): void => getInstruments().jobsProcessed.add(count, attributes),
};

export const jobsInFlight = {
    add: (delta: number): void => getInstruments().jobsInFlight.add(delta),
};

/**
 * Reports the queue depth on each collection. A failed lookup observes nothing for that collection, so the gauge
 * simply has no data point rather than a wrong one.
 */
export function observeQueueDepth(getDepth: () => Promise<number>): void {
    getInstruments().queueDepth.addCallback(async (result) => {
        try {
            result.observe(await getDepth());
        } catch {
            // Observe nothing: a failed lookup must not break metric collection.
        }
    });
}

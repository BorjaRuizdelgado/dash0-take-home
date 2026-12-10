import type { JobsOptions } from 'bullmq';
import { BullMQOtel } from 'bullmq-otel';

/** The queue contract shared by the API (producer) and the worker (consumer). */
export const LOG_QUEUE_NAME = 'logs';

export const JOB_OPTIONS: JobsOptions = {
    // The brief says "retried up to 3 times": 1 try plus 3 retries, so worker.retry_count reaches 3.
    attempts: 4,
    backoff: { type: 'fixed', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: 1000,
};

/**
 * Telemetry for the Queue and Worker, so trace context propagates from the API request through the job to the
 * worker. A no-op when the OpenTelemetry SDK is not started.
 */
export function createQueueTelemetry(): BullMQOtel {
    return new BullMQOtel({ tracerName: 'log-ingestion-service' });
}

import type { JobsOptions } from 'bullmq';

/** The queue contract shared by the API (producer) and the worker (consumer). */
export const LOG_QUEUE_NAME = 'logs';

export const JOB_OPTIONS: JobsOptions = {
    attempts: 3,
    backoff: { type: 'fixed', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: 1000,
};

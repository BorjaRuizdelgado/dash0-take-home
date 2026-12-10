import type { JobsOptions, Queue } from 'bullmq';
import type { LogSink } from '../logs/sink';
import type { LogRecord } from '../logs/schema';
import { QueueUnavailableError } from './errors';

export const LOG_QUEUE_NAME = 'logs';

export const JOB_OPTIONS: JobsOptions = {
    attempts: 3,
    backoff: { type: 'fixed', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: 1000,
};

export function createQueueSink(queue: Pick<Queue<LogRecord>, 'addBulk'>): LogSink {
    return {
        async push(records) {
            if (records.length === 0) {
                return;
            }
            try {
                await queue.addBulk(records.map((data) => ({ name: 'log', data, opts: JOB_OPTIONS })));
            } catch (err) {
                throw new QueueUnavailableError('Queue unavailable', { cause: err });
            }
        },
    };
}

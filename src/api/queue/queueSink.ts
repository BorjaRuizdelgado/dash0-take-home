import type { Queue } from 'bullmq';
import type { LogSink } from '../logs/sink';
import type { LogRecord } from '../../shared/logRecord';
import { JOB_OPTIONS } from '../../shared/queue';
import { QueueUnavailableError } from './errors';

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

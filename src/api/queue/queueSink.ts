import type { Queue } from 'bullmq';
import type { LogSink } from '../logs/sink';
import type { LogRecord } from '../../shared/logRecord';
import { JOB_OPTIONS } from '../../shared/queue';
import { QueueFullError, QueueUnavailableError } from './errors';

export type QueueSinkQueue = Pick<Queue<LogRecord>, 'addBulk' | 'getWaitingCount'>;

// Waiting jobs only, the same count as the queue.depth metric. The check is not atomic across replicas.
async function assertNotFull(queue: QueueSinkQueue, maxDepth: number): Promise<void> {
    let depth: number;
    try {
        depth = await queue.getWaitingCount();
    } catch (err) {
        throw new QueueUnavailableError('Queue unavailable', { cause: err });
    }
    if (depth >= maxDepth) {
        throw new QueueFullError('Queue full');
    }
}

export function createQueueSink(queue: QueueSinkQueue, { maxDepth }: { maxDepth: number }): LogSink {
    return {
        async push(records) {
            if (records.length === 0) {
                return;
            }
            if (maxDepth > 0) {
                await assertNotFull(queue, maxDepth);
            }
            try {
                await queue.addBulk(records.map((data) => ({ name: 'log', data, opts: JOB_OPTIONS })));
            } catch (err) {
                throw new QueueUnavailableError('Queue unavailable', { cause: err });
            }
        },
    };
}

import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import type { LogRecord } from '../../shared/logRecord';
import { QueueUnavailableError } from './errors';
import { JOB_OPTIONS } from '../../shared/queue';
import { createQueueSink } from './queueSink';

function stubQueue() {
    const addBulk = vi.fn();
    return { queue: { addBulk } as unknown as Pick<Queue<LogRecord>, 'addBulk'>, addBulk };
}

const records: LogRecord[] = [
    { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello' },
    { timestamp: '2024-11-01T12:00:01Z', level: 'error', message: 'boom', meta: { service: 'api' } },
];

describe('JOB_OPTIONS', () => {
    it('allows 4 attempts (1 try plus 3 retries) with a fixed 1000ms backoff', () => {
        expect(JOB_OPTIONS.attempts).toBe(4);
        expect(JOB_OPTIONS.backoff).toEqual({ type: 'fixed', delay: 1000 });
    });
});

describe('createQueueSink', () => {
    it('enqueues one job per record in a single addBulk call', async () => {
        const { queue, addBulk } = stubQueue();
        addBulk.mockResolvedValue([]);
        const sink = createQueueSink(queue);

        await sink.push(records);

        expect(addBulk).toHaveBeenCalledTimes(1);
        const jobs = addBulk.mock.calls[0][0];
        expect(jobs).toHaveLength(records.length);
        jobs.forEach((job: { name: string; data: LogRecord; opts: unknown }, i: number) => {
            expect(job.name).toBe('log');
            expect(job.data).toEqual(records[i]);
            expect(job.opts).toEqual(JOB_OPTIONS);
        });
    });

    it('does not call addBulk for an empty batch', async () => {
        const { queue, addBulk } = stubQueue();
        const sink = createQueueSink(queue);

        await sink.push([]);

        expect(addBulk).not.toHaveBeenCalled();
    });

    it('wraps an addBulk failure in QueueUnavailableError with the original as cause', async () => {
        const { queue, addBulk } = stubQueue();
        const original = new Error('redis down');
        addBulk.mockRejectedValue(original);
        const sink = createQueueSink(queue);

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueUnavailableError);
        expect((err as QueueUnavailableError).cause).toBe(original);
    });
});

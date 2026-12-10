import { describe, expect, it, vi } from 'vitest';
import type { LogRecord } from '../../shared/logRecord';
import { QueueFullError, QueueUnavailableError } from './errors';
import { JOB_OPTIONS } from '../../shared/queue';
import { createQueueSink, type QueueSinkQueue } from './queueSink';

function stubQueue(waiting = 0) {
    const addBulk = vi.fn();
    const getWaitingCount = vi.fn().mockResolvedValue(waiting);
    return { queue: { addBulk, getWaitingCount } as unknown as QueueSinkQueue, addBulk, getWaitingCount };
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
        const sink = createQueueSink(queue, { maxDepth: 0 });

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
        const sink = createQueueSink(queue, { maxDepth: 0 });

        await sink.push([]);

        expect(addBulk).not.toHaveBeenCalled();
    });

    it('wraps an addBulk failure in QueueUnavailableError with the original as cause', async () => {
        const { queue, addBulk } = stubQueue();
        const original = new Error('redis down');
        addBulk.mockRejectedValue(original);
        const sink = createQueueSink(queue, { maxDepth: 0 });

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueUnavailableError);
        expect((err as QueueUnavailableError).cause).toBe(original);
    });

    it('turns a timed-out addBulk into QueueUnavailableError', async () => {
        const { queue, addBulk } = stubQueue();
        const original = new Error('Command timed out');
        addBulk.mockRejectedValue(original);
        const sink = createQueueSink(queue, { maxDepth: 0 });

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueUnavailableError);
        expect((err as QueueUnavailableError).cause).toBe(original);
    });
});

describe('createQueueSink backpressure', () => {
    it('enqueues when the waiting depth is below the limit', async () => {
        const { queue, addBulk, getWaitingCount } = stubQueue(4);
        addBulk.mockResolvedValue([]);
        const sink = createQueueSink(queue, { maxDepth: 5 });

        await sink.push(records);

        expect(getWaitingCount).toHaveBeenCalledTimes(1);
        expect(addBulk).toHaveBeenCalledTimes(1);
    });

    it('throws QueueFullError at the limit without calling addBulk', async () => {
        const { queue, addBulk } = stubQueue(5);
        const sink = createQueueSink(queue, { maxDepth: 5 });

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueFullError);
        expect(addBulk).not.toHaveBeenCalled();
    });

    it('throws QueueFullError above the limit without calling addBulk', async () => {
        const { queue, addBulk } = stubQueue(50);
        const sink = createQueueSink(queue, { maxDepth: 5 });

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueFullError);
        expect(addBulk).not.toHaveBeenCalled();
    });

    it('skips the depth check entirely when maxDepth is 0', async () => {
        const { queue, addBulk, getWaitingCount } = stubQueue(1_000_000);
        addBulk.mockResolvedValue([]);
        const sink = createQueueSink(queue, { maxDepth: 0 });

        await sink.push(records);

        expect(getWaitingCount).not.toHaveBeenCalled();
        expect(addBulk).toHaveBeenCalledTimes(1);
    });

    it('turns a timed-out depth count into QueueUnavailableError without calling addBulk', async () => {
        const { queue, addBulk, getWaitingCount } = stubQueue();
        const original = new Error('Command timed out');
        getWaitingCount.mockRejectedValue(original);
        const sink = createQueueSink(queue, { maxDepth: 5 });

        const err = await sink.push(records).catch((e: unknown) => e);

        expect(err).toBeInstanceOf(QueueUnavailableError);
        expect((err as QueueUnavailableError).cause).toBe(original);
        expect(addBulk).not.toHaveBeenCalled();
    });
});

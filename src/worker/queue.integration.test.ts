import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import type { LogRecord } from '../shared/logRecord';
import { JOB_OPTIONS } from '../shared/queue';
import { counterTotal, installTestMetrics, type TestMetrics } from '../shared/testMetrics';
import { createProcessor } from './processor';

const TEST_TIMEOUT_MS = 15_000;

const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello' };

function makeRecords(count: number): LogRecord[] {
    return Array.from({ length: count }, (_, i) => ({ ...record, message: `message ${i}` }));
}

// Enqueues the way the API does (one job per record, shared JOB_OPTIONS) without importing API code.
async function enqueue(queue: Queue<LogRecord>, records: LogRecord[]): Promise<void> {
    await queue.addBulk(records.map((data) => ({ name: 'log', data, opts: JOB_OPTIONS })));
}

function waitForWorkerEvent(
    worker: Worker<LogRecord>,
    event: 'completed' | 'failed',
    predicate: (job: Job<LogRecord> | undefined) => boolean,
): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            worker.off(event, listener);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`timed out after ${TEST_TIMEOUT_MS}ms waiting for worker '${event}'`));
        }, TEST_TIMEOUT_MS);
        const listener = (job: Job<LogRecord> | undefined) => {
            if (predicate(job)) {
                cleanup();
                resolve();
            }
        };
        worker.on(event, listener);
    });
}

describe.skipIf(!process.env.REDIS_URL)('log queue against real Redis', () => {
    let queueName: string;
    let queue: Queue<LogRecord>;
    let worker: Worker<LogRecord> | undefined;
    let connections: IORedis[];

    function createConnection(): IORedis {
        const connection = new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null });
        connections.push(connection);
        return connection;
    }

    function startWorker(processor: (job: Job<LogRecord>) => Promise<void>, concurrency = 1): Worker<LogRecord> {
        worker = new Worker<LogRecord>(queueName, processor, { connection: createConnection(), concurrency });
        return worker;
    }

    beforeEach(() => {
        queueName = `logs-test-${randomUUID()}`;
        connections = [];
        queue = new Queue<LogRecord>(queueName, { connection: createConnection() });
    });

    afterEach(async () => {
        await worker?.close();
        worker = undefined;
        await queue.obliterate({ force: true });
        await queue.close();
        for (const connection of connections) {
            connection.disconnect();
        }
    });

    describe('retries', () => {
        it('retries a flaky processor until it succeeds on attempt 4', async () => {
            const attemptsSeen: number[] = [];
            const written: LogRecord[] = [];
            const w = startWorker(async (job) => {
                attemptsSeen.push(job.attemptsMade);
                if (job.attemptsMade < 3) {
                    throw new Error(`flaky failure on attempt ${job.attemptsMade + 1}`);
                }
                written.push(job.data);
            });
            const completed = waitForWorkerEvent(w, 'completed', () => true);

            await enqueue(queue, [record]);
            await completed;

            expect(attemptsSeen).toEqual([0, 1, 2, 3]);
            expect(written).toEqual([record]);
        }, TEST_TIMEOUT_MS);

        it('moves an always-failing job to the failed set after 4 attempts and stops retrying', async () => {
            const processor = vi.fn(async (): Promise<void> => {
                throw new Error('always failing');
            });
            const w = startWorker(processor);
            const failedFinal = waitForWorkerEvent(w, 'failed', (job) => job?.attemptsMade === 4);

            await enqueue(queue, [record]);
            await failedFinal;

            expect(processor).toHaveBeenCalledTimes(4);
            expect(await queue.getFailedCount()).toBe(1);

            await new Promise((resolve) => setTimeout(resolve, 1500));
            expect(processor).toHaveBeenCalledTimes(4);
        }, TEST_TIMEOUT_MS);
    });

    describe('concurrency', () => {
        it('processes 20 jobs in parallel with at most 5 in flight', async () => {
            const jobCount = 20;
            let inFlight = 0;
            let maxInFlight = 0;
            let processed = 0;
            const w = startWorker(async () => {
                inFlight += 1;
                maxInFlight = Math.max(maxInFlight, inFlight);
                await new Promise((resolve) => setTimeout(resolve, 50));
                inFlight -= 1;
                processed += 1;
            }, 5);
            const allCompleted = waitForWorkerEvent(w, 'completed', () => processed === jobCount);

            await enqueue(queue, makeRecords(jobCount));
            await allCompleted;

            expect(processed).toBe(jobCount);
            expect(maxInFlight).toBeLessThanOrEqual(5);
            expect(maxInFlight).toBeGreaterThan(1);
        }, TEST_TIMEOUT_MS);
    });

});

describe.skipIf(!process.env.REDIS_URL)('failed-records counter against real Redis', () => {
    let testMetrics: TestMetrics;

    beforeAll(() => {
        testMetrics = installTestMetrics();
    });

    afterAll(async () => {
        await testMetrics.shutdown();
    });

    it('a simulateFailure record moves records.failed by 1 and jobs.failed by 4', async () => {
        const queueName = `logs-records-failed-${randomUUID()}`;
        const connections = [0, 1].map(() => new IORedis(process.env.REDIS_URL ?? '', { maxRetriesPerRequest: null }));
        const queue = new Queue<LogRecord>(queueName, { connection: connections[0] });
        const worker = new Worker<LogRecord>(queueName, createProcessor({ sleep: async () => {}, write: () => {} }), {
            connection: connections[1],
        });
        try {
            const failedFinal = waitForWorkerEvent(worker, 'failed', (job) => job?.attemptsMade === 4);
            await enqueue(queue, [{ ...record, meta: { simulateFailure: true } }]);
            await failedFinal;

            const collected = await testMetrics.collect();
            expect(counterTotal(collected, 'records.failed')).toBe(1);
            expect(counterTotal(collected, 'jobs.failed')).toBe(4);
        } finally {
            await worker.close();
            await queue.obliterate({ force: true });
            await queue.close();
            connections.forEach((connection) => connection.disconnect());
        }
    }, TEST_TIMEOUT_MS);
});

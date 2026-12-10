import type { Histogram } from '@opentelemetry/sdk-metrics';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LogRecord } from '../shared/logRecord';
import { counterTotal, dataPointsOf, installTestMetrics, type TestMetrics } from '../shared/testMetrics';
import { createProcessor, type ProcessorDeps } from './processor';

const record: LogRecord = {
    timestamp: '2024-11-01T12:00:00Z',
    level: 'error',
    message: 'disk full',
};

function fakes(overrides: ProcessorDeps = {}): ProcessorDeps {
    return {
        sleep: async () => {},
        write: () => {},
        random: () => 0,
        ...overrides,
    };
}

describe('processor metrics', () => {
    let testMetrics: TestMetrics;

    beforeAll(() => {
        testMetrics = installTestMetrics();
    });

    afterAll(async () => {
        await testMetrics.shutdown();
    });

    beforeEach(async () => {
        // Discard anything recorded by a previous test.
        await testMetrics.collect();
    });

    it('records one job.duration data point and no failure on success', async () => {
        await createProcessor(fakes())({ data: record, attemptsMade: 0, opts: {} });

        const collected = await testMetrics.collect();
        const points = dataPointsOf<Histogram>(collected, 'job.duration');
        expect(points).toHaveLength(1);
        expect(points[0].value.count).toBe(1);
        expect(points[0].attributes).toEqual({ 'log.level': 'error' });
        expect(counterTotal(collected, 'jobs.failed')).toBe(0);
        expect(counterTotal(collected, 'jobs.processed')).toBe(1);
    });

    it('raises jobs.in_flight while a job runs and lowers it when the job ends', async () => {
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const running = createProcessor(fakes({ sleep: () => gate }))({
            data: record,
            attemptsMade: 0,
            opts: {},
        });

        expect(counterTotal(await testMetrics.collect(), 'jobs.in_flight')).toBe(1);
        release();
        await running;
        expect(counterTotal(await testMetrics.collect(), 'jobs.in_flight')).toBe(-1);
    });

    it('records the duration including the processing delay', async () => {
        const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
        await createProcessor(fakes({ sleep }))({
            data: record,
            attemptsMade: 0,
            opts: {},
        });

        const [point] = dataPointsOf<Histogram>(await testMetrics.collect(), 'job.duration');
        expect(point.value.sum).toBeGreaterThanOrEqual(0.015);
    });

    it.each([
        { case: 'the final attempt', attemptsMade: 3, opts: { attempts: 4 }, expected: 1 },
        { case: 'an earlier attempt', attemptsMade: 2, opts: { attempts: 4 }, expected: 0 },
        { case: 'a job without attempts (single try)', attemptsMade: 0, opts: {}, expected: 1 },
    ])('records.failed is $expected for $case', async ({ attemptsMade, opts, expected }) => {
        const write = () => {
            throw new Error('stdout closed');
        };
        const processing = createProcessor(fakes({ write }))({ data: record, attemptsMade, opts });

        await expect(processing).rejects.toThrow('stdout closed');
        const collected = await testMetrics.collect();
        expect(counterTotal(collected, 'records.failed')).toBe(expected);
        expect(counterTotal(collected, 'jobs.failed')).toBe(1);
    });

    it('increments jobs.failed by 1 and still records the duration when write throws', async () => {
        const processing = createProcessor(
            fakes({
                write: () => {
                    throw new Error('stdout closed');
                },
            }),
        )({ data: record, attemptsMade: 0, opts: {} });

        await expect(processing).rejects.toThrow('stdout closed');
        const collected = await testMetrics.collect();
        expect(counterTotal(collected, 'jobs.failed')).toBe(1);
        expect(counterTotal(collected, 'jobs.processed')).toBe(0);
        expect(dataPointsOf<Histogram>(collected, 'job.duration')).toHaveLength(1);
    });
});

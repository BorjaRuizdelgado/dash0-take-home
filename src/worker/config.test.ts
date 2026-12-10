import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config';

describe('loadWorkerConfig', () => {
    it('defaults to concurrency 5 and no simulated failures', () => {
        expect(loadWorkerConfig({})).toEqual({ redisUrl: undefined, concurrency: 5, failureRate: 0 });
    });

    it.each([
        ['0', 0],
        ['0.25', 0.25],
        ['1', 1],
        ['', 0],
    ])('reads WORKER_FAILURE_RATE=%j as %s', (raw, expected) => {
        expect(loadWorkerConfig({ WORKER_FAILURE_RATE: raw }).failureRate).toBe(expected);
    });

    it.each(['-0.1', '1.5', 'often', 'NaN'])('rejects WORKER_FAILURE_RATE=%j', (raw) => {
        expect(() => loadWorkerConfig({ WORKER_FAILURE_RATE: raw })).toThrow(/WORKER_FAILURE_RATE/);
    });

    it.each(['abc', '0'])('rejects WORKER_CONCURRENCY=%j', (raw) => {
        expect(() => loadWorkerConfig({ WORKER_CONCURRENCY: raw })).toThrow(/WORKER_CONCURRENCY/);
    });
});

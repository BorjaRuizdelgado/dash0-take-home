import { describe, expect, it, vi } from 'vitest';
import type { LogRecord } from '../shared/logRecord';
import { createProcessor } from './processor';

const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello' };

function fakes(overrides: Parameters<typeof createProcessor>[0] = {}) {
    const sleep = vi.fn<[ms: number], Promise<void>>(() => Promise.resolve());
    const write = vi.fn<[line: string], void>();
    return { sleep, write, deps: { sleep, write, ...overrides } };
}

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

describe('createProcessor delay', () => {
    it.each([
        [0, 1000],
        [0.5, 3000],
        [0.999999, 4999.996],
    ])('with default bounds and random()=%s sleeps %s ms', async (r, expected) => {
        const { sleep, deps } = fakes({ random: () => r });
        await createProcessor(deps)({ data: record, attemptsMade: 0, opts: {} });

        expect(sleep).toHaveBeenCalledTimes(1);
        expect(sleep.mock.calls[0][0]).toBeCloseTo(expected, 2);
    });

    it('respects custom minDelayMs and maxDelayMs', async () => {
        const { sleep, deps } = fakes({ minDelayMs: 200, maxDelayMs: 400, random: () => 0.25 });
        await createProcessor(deps)({ data: record, attemptsMade: 0, opts: {} });

        expect(sleep).toHaveBeenCalledWith(250);
    });
});

describe('createProcessor write', () => {
    it('writes exactly one JSON line of job.data after sleep resolves', async () => {
        const gate = deferred();
        const sleep = vi.fn<[ms: number], Promise<void>>(() => gate.promise);
        const write = vi.fn<[line: string], void>();
        const run = createProcessor({ sleep, write, random: () => 0 })({ data: record, attemptsMade: 0, opts: {} });

        await Promise.resolve();
        expect(write).not.toHaveBeenCalled();

        gate.resolve();
        await run;

        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(JSON.stringify(record) + '\n');
        expect(sleep.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0]);
    });
});

describe('createProcessor errors', () => {
    it('rejects with the error thrown by write', async () => {
        const error = new Error('stdout closed');
        const { deps } = fakes({
            write: () => {
                throw error;
            },
        });

        await expect(createProcessor(deps)({ data: record, attemptsMade: 0, opts: {} })).rejects.toBe(error);
    });

    it('rejects when sleep rejects and writes nothing', async () => {
        const error = new Error('timer aborted');
        const { write, deps } = fakes({ sleep: () => Promise.reject(error) });

        await expect(createProcessor(deps)({ data: record, attemptsMade: 0, opts: {} })).rejects.toBe(error);
        expect(write).not.toHaveBeenCalled();
    });
});

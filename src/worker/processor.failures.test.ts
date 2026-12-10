import { describe, expect, it, vi } from 'vitest';
import type { LogRecord } from '../shared/logRecord';
import { createProcessor, type ProcessorDeps, SimulatedFailureError } from './processor';

const record: LogRecord = { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello' };

function run(data: LogRecord, overrides: ProcessorDeps = {}) {
    const write = vi.fn<[line: string], void>();
    const random = vi.fn(() => 0.5);
    const processing = createProcessor({ sleep: async () => {}, write, random, ...overrides })({ data, attemptsMade: 0, opts: {} });
    return { processing, write, random };
}

describe('createProcessor simulated failures', () => {
    it('fails every attempt and writes nothing when meta.simulateFailure is true', async () => {
        const { processing, write } = run({ ...record, meta: { simulateFailure: true } });

        await expect(processing).rejects.toBeInstanceOf(SimulatedFailureError);
        expect(write).not.toHaveBeenCalled();
    });

    it('processes normally when meta.simulateFailure is false', async () => {
        const { processing, write } = run({ ...record, meta: { simulateFailure: false } });

        await expect(processing).resolves.toBeUndefined();
        expect(write).toHaveBeenCalledTimes(1);
    });

    it.each([
        [0.3, 0.29, true],
        [0.3, 0.3, false],
        [1, 0.999, true],
    ])('with failureRate %s and random()=%s fails: %s', async (failureRate, draw, fails) => {
        const { processing, write } = run(record, { failureRate, random: () => draw });

        if (fails) {
            await expect(processing).rejects.toThrow('WORKER_FAILURE_RATE');
            expect(write).not.toHaveBeenCalled();
        } else {
            await expect(processing).resolves.toBeUndefined();
        }
    });

    it('draws only the delay random number when failureRate is 0', async () => {
        const { processing, random } = run(record);

        await processing;
        expect(random).toHaveBeenCalledTimes(1);
    });
});

import { describe, expect, it } from 'vitest';
import { createLoop, type LoopSettings, type RunReport } from './loop';

const report: RunReport = { results: [], summary: { total: 0, passed: 0, failed: 0 }, durationMs: 1 };
const settings = (overrides: Partial<LoopSettings> = {}): LoopSettings => ({ baseUrl: 'http://a', intervalMs: 10, ...overrides });
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A runOnce that takes `delayMs`, records each call, and tracks the most runs in flight at once. */
function fakeRun(delayMs = 5, failTimes = 0) {
    const calls: LoopSettings[] = [];
    const starts: number[] = [];
    const ends: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    let failures = failTimes;
    const runOnce = async (s: LoopSettings): Promise<RunReport> => {
        calls.push(s);
        starts.push(Date.now());
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
            await sleep(delayMs);
            if (failures > 0) {
                failures -= 1;
                throw new Error('boom');
            }
            return report;
        } finally {
            inFlight -= 1;
            ends.push(Date.now());
        }
    };
    return { runOnce, calls, starts, ends, maxInFlight: () => maxInFlight };
}

describe('createLoop', () => {
    it('runs repeatedly and counts each recorded iteration', async () => {
        const fake = fakeRun(2);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings());
        await sleep(80);
        loop.stop();
        await loop.idle();
        const { iterations, lastRun } = loop.status();
        expect(iterations).toBeGreaterThanOrEqual(3);
        expect(iterations).toBe(fake.calls.length);
        expect(lastRun).toMatchObject({ summary: report.summary, durationMs: 1 });
    });

    it('waits the interval between runs', async () => {
        const fake = fakeRun(2);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings({ intervalMs: 50 }));
        await sleep(180);
        loop.stop();
        await loop.idle();
        expect(fake.starts.length).toBeGreaterThanOrEqual(2);
        for (let i = 1; i < fake.starts.length; i++) {
            expect(fake.starts[i] - fake.ends[i - 1]).toBeGreaterThanOrEqual(45);
        }
    });

});

describe('createLoop stop and restart', () => {
    it('stop during the wait ends the loop promptly', async () => {
        const fake = fakeRun(1);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings({ intervalMs: 10_000 }));
        await sleep(20);
        const stoppedAt = Date.now();
        loop.stop();
        await loop.idle();
        expect(Date.now() - stoppedAt).toBeLessThan(1000);
        expect(loop.status()).toMatchObject({ running: false, baseUrl: null, iterations: 1 });
    });

    it('stop during a run records that run, then exits', async () => {
        const fake = fakeRun(100);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings());
        await sleep(20);
        loop.stop();
        expect(loop.isRunning()).toBe(false);
        expect(loop.isBusy()).toBe(true);
        await loop.idle();
        expect(loop.isBusy()).toBe(false);
        expect(loop.status()).toMatchObject({ running: false, iterations: 1 });
        expect(fake.calls).toHaveLength(1);
    });

    it('start while running replaces the settings without a second loop', async () => {
        const fake = fakeRun(5);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings({ baseUrl: 'http://a' }));
        await sleep(15);
        loop.start(settings({ baseUrl: 'http://b' }));
        await sleep(60);
        loop.stop();
        await loop.idle();
        expect(fake.calls.at(-1)?.baseUrl).toBe('http://b');
        expect(fake.calls.some((c) => c.baseUrl === 'http://b')).toBe(true);
        expect(fake.maxInFlight()).toBe(1);
    });

    it('a throwing run records nothing and the loop keeps going', async () => {
        const fake = fakeRun(2, 2);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings({ intervalMs: 5 }));
        await sleep(80);
        loop.stop();
        await loop.idle();
        expect(fake.calls.length).toBeGreaterThanOrEqual(3);
        expect(loop.status().iterations).toBe(fake.calls.length - 2);
        expect(loop.status().lastRun).not.toBeNull();
    });

    it('a restart after stop resets the iterations', async () => {
        const fake = fakeRun(1);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings());
        await sleep(30);
        loop.stop();
        await loop.idle();
        expect(loop.status().iterations).toBeGreaterThan(0);
        loop.start(settings());
        expect(loop.status()).toMatchObject({ running: true, iterations: 0, lastRun: null });
        loop.stop();
        await loop.idle();
    });

    it('a run from before a stop and restart is discarded, never overlapping the new loop', async () => {
        const fake = fakeRun(50);
        const loop = createLoop({ runOnce: fake.runOnce });
        loop.start(settings({ intervalMs: 10_000 }));
        await sleep(10);
        loop.stop();
        loop.start(settings({ intervalMs: 10_000 }));
        await sleep(120);
        loop.stop();
        await loop.idle();
        expect(fake.calls).toHaveLength(2);
        expect(loop.status().iterations).toBe(1);
        expect(fake.maxInFlight()).toBe(1);
    });

    it('status returns a copy', async () => {
        const loop = createLoop({ runOnce: fakeRun(1).runOnce });
        loop.start(settings());
        await sleep(20);
        const status = loop.status();
        status.lastRun?.results.push({ name: 'x', expectStatus: 200, actualStatus: 200, passed: true });
        expect(loop.status().lastRun?.results).toEqual([]);
        loop.stop();
        await loop.idle();
    });
});

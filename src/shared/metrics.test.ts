import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeQueueDepth } from './metrics';
import { dataPointsOf, installTestMetrics, type TestMetrics } from './testMetrics';

describe('observeQueueDepth', () => {
    let testMetrics: TestMetrics;
    // Registered once: callbacks cannot be removed, so every test changes behaviour through this mock.
    const getDepth = vi.fn<[], Promise<number>>();

    beforeAll(() => {
        testMetrics = installTestMetrics();
        observeQueueDepth(getDepth);
    });

    afterAll(async () => {
        await testMetrics.shutdown();
    });

    beforeEach(() => {
        getDepth.mockReset();
    });

    it('reports the depth returned by getDepth', async () => {
        getDepth.mockResolvedValue(7);

        const points = dataPointsOf<number>(await testMetrics.collect(), 'queue.depth');

        expect(points).toHaveLength(1);
        expect(points[0].value).toBe(7);
    });

    it('reports nothing and does not throw when getDepth rejects', async () => {
        getDepth.mockRejectedValue(new Error('redis down'));

        const collected = await testMetrics.collect();

        expect(dataPointsOf<number>(collected, 'queue.depth')).toHaveLength(0);
    });
});

import { describe, expect, it } from 'vitest';
import { createLoop } from './loop';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('createLoop delayMs', () => {
    it('gets the last result (undefined after a throw) and a negative delay is clamped to 0', async () => {
        const seen: Array<{ tags: string[] } | undefined> = [];
        let calls = 0;
        const loop = createLoop<{ baseUrl: string }, { tags: string[] }>({
            runOnce: async () => {
                calls += 1;
                if (calls === 1) {
                    throw new Error('boom');
                }
                return { tags: [] };
            },
            delayMs: (_s, result) => {
                seen.push(result);
                return -100;
            },
        });
        loop.start({ baseUrl: 'http://a' });
        await sleep(30);
        loop.stop();
        await loop.idle();
        expect(seen[0]).toBeUndefined();
        expect(seen[1]).toEqual({ tags: [] });
    });
});

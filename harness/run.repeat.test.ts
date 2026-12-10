import { afterEach, describe, expect, it, vi } from 'vitest';
import { runScenario } from './run';
import type { Scenario } from './scenarios';

function burst(repeat: number): Scenario {
    return { name: 'burst', request: { method: 'POST', path: '/x', repeat }, expectStatus: 429 };
}

function stubFetch(statuses: number[]) {
    const fetchMock = vi.fn();
    statuses.forEach((status) => fetchMock.mockResolvedValueOnce(new Response('', { status })));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

describe('runScenario with repeat', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('passes when any response has the expected status', async () => {
        const fetchMock = stubFetch([202, 429, 202]);

        expect(await runScenario('http://h', burst(3))).toMatchObject({ passed: true, actualStatus: 429 });
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('fails when no response has the expected status, reporting the last one sent', async () => {
        stubFetch([202, 404, 202]);

        expect(await runScenario('http://h', burst(3))).toMatchObject({ passed: false, actualStatus: 202 });
    });

    it('sends the requests concurrently', async () => {
        // Each send resolves only once all four have started; sequential sends would never finish.
        const pending: Array<() => void> = [];
        const fetchMock = vi.fn(
            () =>
                new Promise<Response>((resolve) => {
                    if (pending.push(() => resolve(new Response('', { status: 429 }))) === 4) {
                        pending.forEach((send) => send());
                    }
                }),
        );
        vi.stubGlobal('fetch', fetchMock);

        expect(await runScenario('http://h', burst(4))).toMatchObject({ passed: true, actualStatus: 429 });
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('fails with the error text when a send throws', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(new Response('', { status: 429 }));
        fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'));
        vi.stubGlobal('fetch', fetchMock);

        expect(await runScenario('http://h', burst(2))).toMatchObject({ passed: false, actualStatus: null, error: 'ECONNRESET' });
    });
});

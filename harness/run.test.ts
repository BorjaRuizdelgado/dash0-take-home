import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHeaders, compareStatus, formatResult, formatSummary, runScenario, runScenarios, selectScenarios, summarize, type ScenarioResult } from './run';
import type { Scenario } from './scenarios';

const scenario: Scenario = { name: 'bad level', request: { method: 'POST', path: '/logs/json' }, expectStatus: 400 };
const other: Scenario = { name: 'unknown route', request: { method: 'GET', path: '/x' }, expectStatus: 404 };

describe('compareStatus', () => {
    it('passes when the status matches the expectation', () => {
        expect(compareStatus(scenario, 400)).toEqual({ name: 'bad level', expectStatus: 400, actualStatus: 400, passed: true });
    });

    it('fails when the status differs', () => {
        expect(compareStatus(scenario, 202).passed).toBe(false);
    });

    it('fails with no response and keeps the error text', () => {
        const result = compareStatus(scenario, null, 'ECONNREFUSED');
        expect(result).toMatchObject({ actualStatus: null, passed: false, error: 'ECONNREFUSED' });
    });
});

describe('summarize', () => {
    it('counts passes and failures', () => {
        const results = [compareStatus(scenario, 400), compareStatus(other, 500)];
        expect(summarize(results)).toEqual({ total: 2, passed: 1, failed: 1 });
    });

    it('handles an empty run', () => {
        expect(summarize([])).toEqual({ total: 0, passed: 0, failed: 0 });
    });
});

describe('formatting', () => {
    it('prints PASS with the status', () => {
        expect(formatResult(compareStatus(scenario, 400))).toBe('PASS  bad level (400)');
    });

    it('prints expected and actual status on FAIL', () => {
        const line = formatResult(compareStatus(scenario, 202));
        expect(line).toBe('FAIL  bad level (expected 400, got 202)');
    });

    it('reports a missing response on FAIL', () => {
        const result: ScenarioResult = compareStatus(scenario, null, 'socket hang up');
        expect(formatResult(result)).toBe('FAIL  bad level (expected 400, got no response) - socket hang up');
    });

    it('formats the summary line', () => {
        expect(formatSummary({ total: 3, passed: 2, failed: 1 })).toBe('2/3 scenarios passed, 1 failed');
    });
});

describe('selectScenarios', () => {
    it('returns every scenario when no name is given', () => {
        expect(selectScenarios([scenario, other])).toEqual([scenario, other]);
    });

    it('returns only the named scenario', () => {
        expect(selectScenarios([scenario, other], 'unknown route')).toEqual([other]);
    });

    it('throws for an unknown name and lists the known ones', () => {
        expect(() => selectScenarios([scenario, other], 'nope')).toThrow(/Unknown scenario "nope".*bad level, unknown route/);
    });
});

describe('buildHeaders', () => {
    it('adds the API key as a bearer token by default', () => {
        expect(buildHeaders(scenario, 'k1')).toEqual({ Authorization: 'Bearer k1' });
    });

    it('keeps scenario headers and adds the key alongside them', () => {
        const own: Scenario = { ...scenario, request: { ...scenario.request, headers: { 'x-a': '1' } } };
        expect(buildHeaders(own, 'k1')).toEqual({ 'x-a': '1', Authorization: 'Bearer k1' });
    });

    it('omits Authorization when auth is false', () => {
        expect(buildHeaders({ ...scenario, auth: false }, 'k1')).toEqual({});
    });

    it('keeps a scenario-supplied Authorization header, whatever its case', () => {
        const own: Scenario = { ...scenario, request: { ...scenario.request, headers: { authorization: 'Bearer other' } } };
        expect(buildHeaders(own, 'k1')).toEqual({ authorization: 'Bearer other' });
    });
});

describe('runScenario', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    function stubFetch(statuses: number[]) {
        const fetchMock = vi.fn();
        statuses.forEach((status) => fetchMock.mockResolvedValueOnce(new Response('', { status })));
        vi.stubGlobal('fetch', fetchMock);
        return fetchMock;
    }

    it('sends a single request by default', async () => {
        const fetchMock = stubFetch([400]);
        expect(await runScenario('http://h', scenario)).toMatchObject({ passed: true, actualStatus: 400 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('sends repeat requests and compares only the final status', async () => {
        const fetchMock = stubFetch([202, 202, 429]);
        const burst: Scenario = { name: 'burst', request: { method: 'POST', path: '/x', repeat: 3 }, expectStatus: 429 };
        expect(await runScenario('http://h', burst)).toMatchObject({ passed: true, actualStatus: 429 });
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('fails when only an earlier repeat had the expected status', async () => {
        stubFetch([429, 202]);
        const burst: Scenario = { name: 'burst', request: { method: 'POST', path: '/x', repeat: 2 }, expectStatus: 429 };
        expect(await runScenario('http://h', burst)).toMatchObject({ passed: false, actualStatus: 202 });
    });

    it('uses the API_KEY env var, or the dev key when it is unset', async () => {
        const fetchMock = stubFetch([400, 400]);
        vi.stubEnv('API_KEY', 'env-key');
        await runScenario('http://h', scenario);
        vi.stubEnv('API_KEY', '');
        await runScenario('http://h', scenario);
        expect(fetchMock.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer env-key' });
        expect(fetchMock.mock.calls[1][1].headers).toEqual({ Authorization: 'Bearer dev-key-change-me' });
    });

    it('sends no Authorization for auth: false', async () => {
        const fetchMock = stubFetch([400]);
        await runScenario('http://h', { ...scenario, auth: false });
        expect(fetchMock.mock.calls[0][1].headers).toEqual({});
    });
});

describe('runScenarios pacing', () => {
    const plain = (name: string): Scenario => ({ name, request: { method: 'GET', path: '/' }, expectStatus: 404 });
    const burst: Scenario = { name: 'burst', request: { method: 'GET', path: '/', repeat: 5 }, expectStatus: 429 };

    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('sleeps paceMs between scenarios, not before the first or after the last', async () => {
        const sleep = vi.fn(async () => undefined);
        await runScenarios('http://h', [plain('a'), plain('b'), plain('c')], { paceMs: 150, sleep });
        expect(sleep.mock.calls).toEqual([[150], [150]]);
    });

    it('waits windowMs plus a margin before a repeat scenario', async () => {
        const sleep = vi.fn(async () => undefined);
        await runScenarios('http://h', [plain('a'), burst], { paceMs: 0, windowMs: 1000, sleep });
        expect(sleep.mock.calls).toEqual([[0], [1100]]);
    });

    it('uses the default pacing and window when no options are given', async () => {
        const sleep = vi.fn(async () => undefined);
        await runScenarios('http://h', [burst, plain('a')], { sleep });
        expect(sleep.mock.calls).toEqual([[1100], [150]]);
    });

    it('does not wait the window for scenarios with repeat 1', async () => {
        const sleep = vi.fn(async () => undefined);
        await runScenarios('http://h', [plain('a'), plain('b')], { sleep });
        expect(sleep.mock.calls).toEqual([[150]]);
    });
});

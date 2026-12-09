import { describe, expect, it } from 'vitest';
import { compareStatus, formatResult, formatSummary, selectScenarios, summarize, type ScenarioResult } from './run';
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

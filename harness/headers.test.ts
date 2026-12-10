import { describe, expect, it } from 'vitest';
import { buildHeaders, sendsApiKey } from './headers';
import type { Scenario } from './scenarios';

const scenario: Scenario = { name: 'bad level', request: { method: 'POST', path: '/logs/json' }, expectStatus: 400 };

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

describe('sendsApiKey', () => {
    it('is true by default', () => {
        expect(sendsApiKey(scenario)).toBe(true);
    });

    it('is false when auth is false', () => {
        expect(sendsApiKey({ ...scenario, auth: false })).toBe(false);
    });

    it.each(['Authorization', 'authorization', 'AUTHORIZATION'])('is false when the scenario sets its own %s header', (name) => {
        const own: Scenario = { ...scenario, request: { ...scenario.request, headers: { [name]: 'Bearer other' } } };
        expect(sendsApiKey(own)).toBe(false);
    });
});

import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/api/config';
import { OVERSIZE_BODY_BYTES, scenarios } from './scenarios';

const config = loadApiConfig();

describe('scenario data', () => {
    it('has unique names', () => {
        const names = scenarios.map((s) => s.name);
        expect(new Set(names).size).toBe(names.length);
    });

    it('gives every scenario a status expectation', () => {
        for (const scenario of scenarios) {
            expect(scenario.expectStatus).toBeGreaterThanOrEqual(100);
        }
    });

    it('ends with the rate-limit burst, which repeats more than the configured limit', () => {
        const burst = scenarios[scenarios.length - 1];
        expect(burst.name).toBe('rate limit burst');
        expect(burst.request.repeat).toBeGreaterThan(config.rateLimit.limit);
    });

    it('sends an oversize body larger than the configured body limit', () => {
        const oversize = scenarios.find((s) => s.name === 'oversize body');
        expect(oversize).toBeDefined();
        expect(Buffer.byteLength(oversize?.request.body ?? '')).toBeGreaterThan(config.bodyLimit);
        expect(OVERSIZE_BODY_BYTES).toBeGreaterThan(config.bodyLimit);
    });
});

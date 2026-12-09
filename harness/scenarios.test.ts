import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { OVERSIZE_BODY_BYTES, scenarios } from './scenarios';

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

    it('sends an oversize body larger than the configured body limit', () => {
        const oversize = scenarios.find((s) => s.name === 'oversize body');
        expect(oversize).toBeDefined();
        expect(Buffer.byteLength(oversize?.request.body ?? '')).toBeGreaterThan(config.bodyLimit);
        expect(OVERSIZE_BODY_BYTES).toBeGreaterThan(config.bodyLimit);
    });
});

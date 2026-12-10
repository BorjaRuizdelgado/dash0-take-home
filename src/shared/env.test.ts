import { describe, expect, it } from 'vitest';
import { parseIntEnv } from './env';

const range = { default: 7, min: 1, max: 100 };

describe('parseIntEnv', () => {
    it('returns the default when the variable is unset', () => {
        expect(parseIntEnv({}, 'LIMIT', range)).toBe(7);
    });

    it.each(['', '   '])('returns the default for the blank value %j', (raw) => {
        expect(parseIntEnv({ LIMIT: raw }, 'LIMIT', range)).toBe(7);
    });

    it.each([
        ['42', 42],
        [' 42 ', 42],
        ['1', 1],
        ['100', 100],
        ['0', 0],
    ])('parses %j as %s when the range allows it', (raw, expected) => {
        expect(parseIntEnv({ LIMIT: raw }, 'LIMIT', { default: 7, min: 0, max: 100 })).toBe(expected);
    });

    it.each(['abc', '10kb', '-1', '1.5', '1e3', '0x10', '+5', '1 2'])('rejects %j', (raw) => {
        expect(() => parseIntEnv({ LIMIT: raw }, 'LIMIT', range)).toThrow(
            `LIMIT must be an integer between 1 and 100, got "${raw}"`,
        );
    });

    it('rejects a value below min', () => {
        expect(() => parseIntEnv({ LIMIT: '0' }, 'LIMIT', range)).toThrow(/LIMIT must be an integer between 1 and 100, got "0"/);
    });

    it('rejects a value above max', () => {
        expect(() => parseIntEnv({ LIMIT: '101' }, 'LIMIT', range)).toThrow(/LIMIT must be an integer between 1 and 100, got "101"/);
    });

    it('rejects an integer too large to represent exactly', () => {
        expect(() => parseIntEnv({ LIMIT: '99999999999999999999' }, 'LIMIT', { default: 1, min: 1 })).toThrow(/LIMIT/);
    });

    it('describes only the lower bound when there is no max', () => {
        expect(() => parseIntEnv({ LIMIT: '0' }, 'LIMIT', { default: 5, min: 1 })).toThrow(
            'LIMIT must be an integer of at least 1, got "0"',
        );
    });

    it('accepts any size at or above min when there is no max', () => {
        expect(parseIntEnv({ LIMIT: '5000000' }, 'LIMIT', { default: 5, min: 1 })).toBe(5000000);
    });
});

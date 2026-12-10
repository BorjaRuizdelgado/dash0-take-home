import { describe, expect, it } from 'vitest';
import { describeError } from './errors';

describe('describeError', () => {
    it('adds the cause code that fetch hides behind "fetch failed"', () => {
        const cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' });
        expect(describeError(new TypeError('fetch failed', { cause }))).toBe('fetch failed (ECONNREFUSED)');
    });

    it('falls back to the message when there is no cause', () => {
        expect(describeError(new Error('boom'))).toBe('boom');
        expect(describeError('plain')).toBe('plain');
    });
});

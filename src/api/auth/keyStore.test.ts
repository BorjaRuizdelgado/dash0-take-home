import { describe, expect, it } from 'vitest';
import { createMemoryKeyStore } from './keyStore';

const store = createMemoryKeyStore([
    { id: 'demo', key: 'dev-key-change-me' },
    { id: 'other', key: 'second-key' },
]);

describe('createMemoryKeyStore', () => {
    it('resolves a known key to its id', () => {
        expect(store.resolve('dev-key-change-me')).toBe('demo');
    });

    it('returns undefined for an unknown key', () => {
        expect(store.resolve('not-a-key')).toBeUndefined();
    });

    it('returns undefined for an empty string', () => {
        expect(store.resolve('')).toBeUndefined();
    });

    it('resolves each of multiple keys to its own id', () => {
        expect(store.resolve('dev-key-change-me')).toBe('demo');
        expect(store.resolve('second-key')).toBe('other');
    });
});

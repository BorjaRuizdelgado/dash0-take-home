import { createHash } from 'node:crypto';

/** Resolves a presented API key to its key id, or nothing if unknown. */
export interface KeyStore {
    resolve(token: string): string | undefined;
}

function digest(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * In-memory KeyStore that keeps only SHA-256 digests of the keys, so raw keys are
 * never held in memory. Lookup hashes the presented token and finds the digest in a
 * Map. That is not a constant-time comparison.
 */
export function createMemoryKeyStore(keys: { id: string; key: string }[]): KeyStore {
    const idByDigest = new Map<string, string>();
    for (const { id, key } of keys) {
        idByDigest.set(digest(key), id);
    }

    return {
        resolve(token: string): string | undefined {
            if (token === '') {
                return undefined;
            }
            return idByDigest.get(digest(token));
        },
    };
}

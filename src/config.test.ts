import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServiceConfig } from './config';

let dir: string;

beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'service-config-'));
});

afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
});

function writeConfig(name: string, content: unknown): string {
    const path = join(dir, name);
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
}

const valid = {
    rateLimit: { limit: 10, windowMs: 1000 },
    apiKeys: [
        { id: 'demo', key: 'dev-key-change-me' },
        { id: 'other', key: 'second-key' },
    ],
};

describe('loadServiceConfig', () => {
    it('loads a valid file', () => {
        const cfg = loadServiceConfig(writeConfig('valid.json', valid));

        expect(cfg).toEqual(valid);
    });

    it('loads the committed default config file', () => {
        const cfg = loadServiceConfig('config/service.json');

        expect(cfg.apiKeys).toContainEqual({ id: 'demo', key: 'dev-key-change-me' });
        expect(cfg.rateLimit).toEqual({ limit: 10, windowMs: 1000 });
    });

    it('throws naming the file when it is missing', () => {
        const path = join(dir, 'missing.json');

        expect(() => loadServiceConfig(path)).toThrow(/Cannot load config file .*missing\.json/);
    });

    it('throws on malformed JSON', () => {
        const path = writeConfig('malformed.json', '{"rateLimit": ');

        expect(() => loadServiceConfig(path)).toThrow(/Cannot load config file/);
    });

    it('throws when there are no API keys', () => {
        const path = writeConfig('no-keys.json', { ...valid, apiKeys: [] });

        expect(() => loadServiceConfig(path)).toThrow(/apiKeys: at least one API key/);
    });

    it('throws when API key ids are duplicated', () => {
        const path = writeConfig('dup.json', {
            ...valid,
            apiKeys: [
                { id: 'demo', key: 'a' },
                { id: 'demo', key: 'b' },
            ],
        });

        expect(() => loadServiceConfig(path)).toThrow(/duplicate API key id "demo"/);
    });

    it('throws when a key is empty', () => {
        const path = writeConfig('empty-key.json', { ...valid, apiKeys: [{ id: 'demo', key: '' }] });

        expect(() => loadServiceConfig(path)).toThrow(/apiKeys\.0\.key/);
    });

    it.each([
        ['zero limit', { limit: 0, windowMs: 1000 }],
        ['negative window', { limit: 10, windowMs: -1 }],
        ['fractional limit', { limit: 1.5, windowMs: 1000 }],
        ['string window', { limit: 10, windowMs: '1000' }],
    ])('throws on rateLimit with %s', (_name, rateLimit) => {
        const path = writeConfig(`rate-${_name.replace(/\s+/g, '-')}.json`, { ...valid, rateLimit });

        expect(() => loadServiceConfig(path)).toThrow(/Invalid config file .*rateLimit\./);
    });

    it('throws when rateLimit is missing', () => {
        const withoutRate: Record<string, unknown> = { ...valid };
        delete withoutRate.rateLimit;
        const path = writeConfig('no-rate.json', withoutRate);

        expect(() => loadServiceConfig(path)).toThrow(/rateLimit/);
    });
});

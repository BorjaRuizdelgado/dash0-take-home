import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadApiConfig, loadServiceConfig } from './config';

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

describe('loadApiConfig', () => {
    const load = (env: Record<string, string> = {}) =>
        loadApiConfig({ CONFIG_FILE: writeConfig('api-env.json', valid), ...env });

    it('uses the defaults when the variables are unset', () => {
        expect(load()).toEqual({
            port: 3003,
            bodyLimit: 1048576,
            maxBatchSize: 1000,
            maxQueueDepth: 10000,
            redisUrl: undefined,
            rateLimit: valid.rateLimit,
            apiKeys: valid.apiKeys,
        });
    });

    it('reads the variables that are set', () => {
        const cfg = load({
            PORT: '8080',
            BODY_LIMIT_BYTES: '2048',
            MAX_BATCH_SIZE: '50',
            MAX_QUEUE_DEPTH: '200',
            REDIS_URL: 'redis://redis:6379',
        });

        expect(cfg).toMatchObject({
            port: 8080,
            bodyLimit: 2048,
            maxBatchSize: 50,
            maxQueueDepth: 200,
            redisUrl: 'redis://redis:6379',
        });
    });

    it('allows MAX_QUEUE_DEPTH=0', () => {
        expect(load({ MAX_QUEUE_DEPTH: '0' }).maxQueueDepth).toBe(0);
    });

    it.each([
        ['MAX_BATCH_SIZE', 'abc'],
        ['MAX_BATCH_SIZE', '0'],
        ['MAX_QUEUE_DEPTH', '-1'],
        ['BODY_LIMIT_BYTES', '10kb'],
        ['BODY_LIMIT_BYTES', '0'],
        ['PORT', '70000'],
        ['PORT', '0'],
        ['PORT', '3000.5'],
    ])('rejects %s=%j naming the variable and value', (name, raw) => {
        expect(() => load({ [name]: raw })).toThrow(new RegExp(`${name} must be an integer .*got "${raw}"`));
    });

    it('still reports a missing service config file', () => {
        expect(() => loadApiConfig({ CONFIG_FILE: join(dir, 'absent.json') })).toThrow(/Cannot load config file/);
    });
});

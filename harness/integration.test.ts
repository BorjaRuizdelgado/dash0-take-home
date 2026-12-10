import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app';
import { createMemoryKeyStore } from '../src/api/auth/keyStore';
import { loadApiConfig } from '../src/api/config';
import type { LogSink } from '../src/api/logs/sink';
import { runScenarios, type ScenarioResult } from './run';
import { scenarios } from './scenarios';

const config = loadApiConfig();

describe('harness against createApp()', () => {
    let server: Server;
    const results = new Map<string, ScenarioResult>();
    const accepted: unknown[] = [];
    const sink: LogSink = {
        async push(records) {
            accepted.push(...records);
        },
    };

    beforeAll(async () => {
        const app = createApp(sink, {
            ...config,
            keyStore: createMemoryKeyStore(config.apiKeys),
        });
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => server.once('listening', () => resolve()));
        const { port } = server.address() as AddressInfo;
        // Same pacing as the real runner, so the real limit is never hit by the earlier scenarios.
        const run = await runScenarios(`http://127.0.0.1:${port}`, scenarios, { windowMs: config.rateLimit.windowMs });
        for (const result of run) {
            results.set(result.name, result);
        }
    }, 30_000);

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    });

    it.each(scenarios)('scenario "$name" passes', (scenario) => {
        const result = results.get(scenario.name);
        expect(result).toMatchObject({ passed: true, actualStatus: scenario.expectStatus });
    });

    it('does not sink records from rejected batches', () => {
        // Accepted scenarios: single (1) + without meta (1) + batch of three (3) + simulated failure (1, it fails
        // later in the worker) + valid API key (1), plus the burst's first `limit` requests, which are accepted before the limiter returns 429.
        expect(accepted).toHaveLength(1 + 1 + 3 + 1 + 1 + config.rateLimit.limit);
    });
});

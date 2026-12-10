import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createMemoryKeyStore } from '../src/auth/keyStore';
import { config } from '../src/config';
import type { LogSink } from '../src/logs/sink';
import { runScenario } from './run';
import { scenarios } from './scenarios';

describe('harness against createApp()', () => {
    let server: Server;
    let baseUrl: string;
    const accepted: unknown[] = [];
    const sink: LogSink = {
        push(records) {
            accepted.push(...records);
        },
    };

    beforeAll(async () => {
        const app = createApp(sink, {
            ...config,
            keyStore: createMemoryKeyStore(config.apiKeys),
            rateLimit: { limit: 1000, windowMs: 1000 },
        });
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => server.once('listening', () => resolve()));
        const { port } = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    });

    it.each(scenarios)('scenario "$name" passes', async (scenario) => {
        const result = await runScenario(baseUrl, scenario);
        expect(result).toMatchObject({ passed: true, actualStatus: scenario.expectStatus });
    });

    it('does not sink records from rejected batches', () => {
        // Only the three accepted scenarios contribute records: 1 + 1 + 3.
        expect(accepted).toHaveLength(5);
    });
});

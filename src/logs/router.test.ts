import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { LogRecord } from './schema';
import type { LogSink } from './sink';

function fakeSink() {
    const pushed: LogRecord[][] = [];
    const sink: LogSink = { push: (records) => pushed.push(records) };
    return { sink, pushed };
}

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello', ...overrides };
}

function setup(maxBatchSize = 1000) {
    const fake = fakeSink();
    const app = createApp(fake.sink, { bodyLimit: 1024 * 1024, maxBatchSize });
    return { app, pushed: fake.pushed };
}

describe('POST /logs/json', () => {
    it('accepts a valid batch with 202 and pushes it to the sink', async () => {
        const { app, pushed } = setup();
        const body = [record({ meta: { service: 'api' } }), record({ level: 'error' })];

        const res = await request(app).post('/logs/json').send(body);

        expect(res.status).toBe(202);
        expect(res.body).toEqual({ accepted: 2 });
        expect(pushed).toHaveLength(1);
        expect(pushed[0]).toEqual(body);
    });

    it('accepts a single-record batch with accepted: 1', async () => {
        const { app, pushed } = setup();

        const res = await request(app).post('/logs/json').send([record()]);

        expect(res.status).toBe(202);
        expect(res.body).toEqual({ accepted: 1 });
        expect(pushed[0]).toHaveLength(1);
    });

    it('accepts records without meta', async () => {
        const { app, pushed } = setup();

        const res = await request(app).post('/logs/json').send([record()]);

        expect(res.status).toBe(202);
        expect(pushed[0][0]).not.toHaveProperty('meta');
    });

    it('rejects the whole batch when one record is invalid, reporting its index', async () => {
        const { app, pushed } = setup();
        const body = [record(), record({ level: 'verbose' }), record()];

        const res = await request(app).post('/logs/json').send(body);

        expect(res.status).toBe(400);
        expect(res.body.error).toEqual(expect.any(String));
        expect(res.body.details).toEqual([expect.objectContaining({ index: 1 })]);
        expect(pushed).toHaveLength(0);
    });

    it('reports a field path in the detail message', async () => {
        const { app } = setup();

        const res = await request(app).post('/logs/json').send([record({ timestamp: 'yesterday' })]);

        expect(res.status).toBe(400);
        expect(res.body.details[0].index).toBe(0);
        expect(res.body.details[0].message).toMatch(/^timestamp: /);
    });

    it('rejects a JSON object body with a null index', async () => {
        const { app, pushed } = setup();

        const res = await request(app).post('/logs/json').send(record());

        expect(res.status).toBe(400);
        expect(res.body.details).toEqual([expect.objectContaining({ index: null })]);
        expect(pushed).toHaveLength(0);
    });

    it('rejects a string body', async () => {
        const { app, pushed } = setup();

        const res = await request(app).post('/logs/json').set('Content-Type', 'application/json').send('"text"');

        expect(res.status).toBe(400);
        expect(pushed).toHaveLength(0);
    });

    it('rejects an empty array', async () => {
        const { app, pushed } = setup();

        const res = await request(app).post('/logs/json').send([]);

        expect(res.status).toBe(400);
        expect(pushed).toHaveLength(0);
    });

    it('rejects a batch larger than the maximum batch size', async () => {
        const { app, pushed } = setup(2);

        const res = await request(app).post('/logs/json').send([record(), record(), record()]);

        expect(res.status).toBe(400);
        expect(res.body.details).toEqual([expect.objectContaining({ index: null })]);
        expect(pushed).toHaveLength(0);
    });

    it('accepts a batch exactly at the maximum batch size', async () => {
        const { app } = setup(2);

        const res = await request(app).post('/logs/json').send([record(), record()]);

        expect(res.status).toBe(202);
    });
});

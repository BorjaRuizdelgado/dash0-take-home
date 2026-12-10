import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { LogSink } from '../logs/sink';

const sink: LogSink = { push: () => undefined };

function setup(bodyLimit = 1024 * 1024) {
    return createApp(sink, { bodyLimit, maxBatchSize: 1000 });
}

describe('JSON error responses', () => {
    it('returns a JSON 404 for an unknown route', async () => {
        const res = await request(setup()).get('/does-not-exist');

        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toContain('/does-not-exist');
    });

    it('returns a JSON 404 for a known path with the wrong method', async () => {
        const res = await request(setup()).get('/logs/json');

        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/application\/json/);
    });

    it('returns a JSON 400 for a malformed JSON body', async () => {
        const res = await request(setup())
            .post('/logs/json')
            .set('Content-Type', 'application/json')
            .send('{"not": valid');

        expect(res.status).toBe(400);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toEqual(expect.any(String));
    });

    it('returns a JSON 413 for a body over the configured limit', async () => {
        const app = setup(100);
        const big = [{ timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'x'.repeat(500) }];

        const res = await request(app).post('/logs/json').send(big);

        expect(res.status).toBe(413);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.error).toEqual(expect.any(String));
    });
});

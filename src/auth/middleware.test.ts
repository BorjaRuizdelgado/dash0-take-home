import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAuthMiddleware } from './middleware';
import { createMemoryKeyStore } from './keyStore';

const keyStore = createMemoryKeyStore([{ id: 'demo', key: 'dev-key-change-me' }]);

function setup() {
    const app = express();
    app.get('/protected', createAuthMiddleware(keyStore), (_req, res) => {
        res.json({ apiKeyId: res.locals.apiKeyId });
    });
    return app;
}

describe('createAuthMiddleware', () => {
    it('accepts a valid key and exposes its id to the handler', async () => {
        const res = await request(setup())
            .get('/protected')
            .set('Authorization', 'Bearer dev-key-change-me');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ apiKeyId: 'demo' });
    });

    it('accepts the Bearer scheme case-insensitively', async () => {
        const res = await request(setup())
            .get('/protected')
            .set('Authorization', 'bearer dev-key-change-me');

        expect(res.status).toBe(200);
    });

    it('rejects a missing Authorization header with 401 JSON', async () => {
        const res = await request(setup()).get('/protected');

        expect(res.status).toBe(401);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.headers['www-authenticate']).toBe('Bearer');
        expect(res.body).toEqual({ error: 'Unauthorized' });
    });

    it('rejects a non-Bearer scheme with 401', async () => {
        const res = await request(setup())
            .get('/protected')
            .set('Authorization', 'Basic ZGVtbzpkZXYta2V5LWNoYW5nZS1tZQ==');

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'Unauthorized' });
    });

    it('rejects an unknown key with 401 and does not echo it', async () => {
        const res = await request(setup())
            .get('/protected')
            .set('Authorization', 'Bearer not-a-real-key');

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'Unauthorized' });
        expect(JSON.stringify(res.body)).not.toContain('not-a-real-key');
    });

    it('rejects a Bearer header with an empty token with 401', async () => {
        const res = await request(setup())
            .get('/protected')
            .set('Authorization', 'Bearer ');

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'Unauthorized' });
    });
});

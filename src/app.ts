import express from 'express';
import { createAuthMiddleware } from './auth/middleware';
import type { KeyStore } from './auth/keyStore';
import { errorHandler, notFoundHandler } from './http/errors';
import { createLogsRouter } from './logs/router';
import type { LogSink } from './logs/sink';

export interface AppOptions {
    bodyLimit: number;
    maxBatchSize: number;
    keyStore: KeyStore;
}

export function createApp(sink: LogSink, options: AppOptions) {
    const app = express();

    // Auth runs before body parsing so unauthenticated requests are rejected cheaply.
    app.use(
        '/logs',
        createAuthMiddleware(options.keyStore),
        express.json({ limit: options.bodyLimit }),
        createLogsRouter(sink, options.maxBatchSize),
    );
    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}

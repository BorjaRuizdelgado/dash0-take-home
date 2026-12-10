import express from 'express';
import type { Store } from 'express-rate-limit';
import { createAuthMiddleware } from './auth/middleware';
import type { KeyStore } from './auth/keyStore';
import { errorHandler, notFoundHandler } from './http/errors';
import { createLogsRouter } from './logs/router';
import type { LogSink } from './logs/sink';
import { createRateLimiter, type RateLimitOptions } from './rate-limit/limiter';

export interface AppOptions {
    bodyLimit: number;
    maxBatchSize: number;
    keyStore: KeyStore;
    rateLimit: RateLimitOptions;
    rateLimitStore?: Store;
}

export function createApp(sink: LogSink, options: AppOptions) {
    const app = express();

    // Auth runs before rate limiting and body parsing so unauthenticated requests are rejected cheaply.
    app.use(
        '/logs',
        createAuthMiddleware(options.keyStore),
        createRateLimiter(options.rateLimit, options.rateLimitStore),
        express.json({ limit: options.bodyLimit }),
        createLogsRouter(sink, options.maxBatchSize),
    );
    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}

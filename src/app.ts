import express from 'express';
import { config } from './config';
import { errorHandler, notFoundHandler } from './http/errors';
import { createLogsRouter } from './logs/router';
import type { LogSink } from './logs/sink';

export interface Limits {
    bodyLimit: number;
    maxBatchSize: number;
}

export function createApp(sink: LogSink, limits: Limits = config) {
    const app = express();

    app.use(express.json({ limit: limits.bodyLimit }));
    app.use('/logs', createLogsRouter(sink, limits.maxBatchSize));
    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}

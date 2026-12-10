import { Router } from 'express';
import { z } from 'zod';
import { recordsAccepted } from '../../shared/metrics';
import { createBatchSchema } from './schema';
import type { LogSink } from './sink';

type ErrorDetail = { index: number | null; message: string };

function toDetails(issues: z.ZodError['issues']): ErrorDetail[] {
    return issues.map((issue) => {
        const [index, ...field] = issue.path;
        const fieldPath = field.join('.');
        return {
            index: typeof index === 'number' ? index : null,
            message: fieldPath ? `${fieldPath}: ${issue.message}` : issue.message,
        };
    });
}

export function createLogsRouter(sink: LogSink, maxBatchSize: number): Router {
    const router = Router();
    const batchSchema = createBatchSchema(maxBatchSize);

    router.post('/json', async (req, res, next) => {
        const parsed = batchSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Invalid log batch', details: toDetails(parsed.error.issues) });
            return;
        }
        try {
            await sink.push(parsed.data);
        } catch (err) {
            next(err);
            return;
        }
        recordsAccepted.add(parsed.data.length);
        res.status(202).json({ accepted: parsed.data.length });
    });

    return router;
}

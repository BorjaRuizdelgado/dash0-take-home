import { z } from 'zod';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

export const LogRecordSchema = z.strictObject({
    timestamp: z.iso.datetime({ offset: true }),
    level: z.enum(LOG_LEVELS),
    message: z.string().min(1),
    meta: z
        .looseObject({
            service: z.string().optional(),
        })
        .optional(),
});

export type LogRecord = z.infer<typeof LogRecordSchema>;

export function createBatchSchema(maxBatchSize: number) {
    return z.array(LogRecordSchema).min(1).max(maxBatchSize);
}

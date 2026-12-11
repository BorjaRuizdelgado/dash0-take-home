import { z } from 'zod';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

export const LogRecordSchema = z.strictObject({
    timestamp: z.iso.datetime({ offset: true }),
    level: z.enum(LOG_LEVELS),
    message: z.string().min(1),
    meta: z
        .looseObject({
            service: z.string().optional(),
            // Test hook: the worker fails every attempt for this record (see README.md, Queue and worker).
            simulateFailure: z.boolean().optional(),
        })
        .optional(),
});

export type LogRecord = z.infer<typeof LogRecordSchema>;

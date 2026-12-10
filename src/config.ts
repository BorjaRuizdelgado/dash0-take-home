import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const serviceConfigSchema = z
    .object({
        rateLimit: z.object({
            limit: z.number().int().positive(),
            windowMs: z.number().int().positive(),
        }),
        apiKeys: z
            .array(
                z.object({
                    id: z.string().min(1),
                    key: z.string().min(1),
                }),
            )
            .min(1, 'at least one API key is required')
            .superRefine((keys, ctx) => {
                const seen = new Set<string>();
                keys.forEach((entry, index) => {
                    if (seen.has(entry.id)) {
                        ctx.addIssue({
                            code: 'custom',
                            path: [index, 'id'],
                            message: `duplicate API key id "${entry.id}"`,
                        });
                    }
                    seen.add(entry.id);
                });
            }),
    });

export type ServiceConfig = z.infer<typeof serviceConfigSchema>;

export const DEFAULT_CONFIG_FILE = 'config/service.json';

/**
 * Reads and validates the service config file. Throws with a message naming
 * the file and every problem found, so startup fails fast.
 */
export function loadServiceConfig(path: string): ServiceConfig {
    let raw: unknown;
    try {
        raw = JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(`Cannot load config file "${path}": ${reason}`);
    }

    const result = serviceConfigSchema.safeParse(raw);
    if (!result.success) {
        const problems = result.error.issues
            .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
            .join('; ');
        throw new Error(`Invalid config file "${path}": ${problems}`);
    }

    return result.data;
}

const service = loadServiceConfig(resolve(process.env.CONFIG_FILE ?? DEFAULT_CONFIG_FILE));

export const config = {
    port: parseInt(process.env.PORT ?? '3003', 10),
    bodyLimit: parseInt(process.env.BODY_LIMIT_BYTES ?? '1048576', 10),
    maxBatchSize: parseInt(process.env.MAX_BATCH_SIZE ?? '1000', 10),
    redisUrl: process.env.REDIS_URL || undefined,
    workerConcurrency: parseInt(process.env.WORKER_CONCURRENCY ?? '5', 10),
    rateLimit: service.rateLimit,
    apiKeys: service.apiKeys,
};

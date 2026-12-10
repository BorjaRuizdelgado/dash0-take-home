import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { parseIntEnv } from '../shared/env';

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

export interface ApiConfig {
    port: number;
    bodyLimit: number;
    maxBatchSize: number;
    maxQueueDepth: number;
    redisUrl: string | undefined;
    rateLimit: ServiceConfig['rateLimit'];
    apiKeys: ServiceConfig['apiKeys'];
}

/**
 * Builds the API config from the environment and the service config file. Throws on the first invalid value,
 * so startup fails fast. Called from main(), not at import time.
 */
export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
    const service = loadServiceConfig(resolve(env.CONFIG_FILE ?? DEFAULT_CONFIG_FILE));

    return {
        port: parseIntEnv(env, 'PORT', { default: 3003, min: 1, max: 65535 }),
        bodyLimit: parseIntEnv(env, 'BODY_LIMIT_BYTES', { default: 1048576, min: 1 }),
        maxBatchSize: parseIntEnv(env, 'MAX_BATCH_SIZE', { default: 1000, min: 1 }),
        // Not enforced yet: queue-full backpressure reads this value.
        maxQueueDepth: parseIntEnv(env, 'MAX_QUEUE_DEPTH', { default: 10000, min: 0 }),
        redisUrl: env.REDIS_URL || undefined,
        rateLimit: service.rateLimit,
        apiKeys: service.apiKeys,
    };
}

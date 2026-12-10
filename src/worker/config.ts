export const config = {
    redisUrl: process.env.REDIS_URL || undefined,
    concurrency: parseInt(process.env.WORKER_CONCURRENCY ?? '5', 10),
};

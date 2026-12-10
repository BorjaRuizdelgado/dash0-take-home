export const config = {
    port: parseInt(process.env.PORT ?? '3003', 10),
    bodyLimit: parseInt(process.env.BODY_LIMIT_BYTES ?? '1048576', 10),
    maxBatchSize: parseInt(process.env.MAX_BATCH_SIZE ?? '1000', 10),
};

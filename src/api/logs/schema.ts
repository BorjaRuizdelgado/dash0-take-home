import { z } from 'zod';
import { LogRecordSchema } from '../../shared/logRecord';

export function createBatchSchema(maxBatchSize: number) {
    return z.array(LogRecordSchema).min(1).max(maxBatchSize);
}

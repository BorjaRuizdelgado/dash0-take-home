import { describe, expect, it } from 'vitest';
import { LogRecordSchema } from '../../shared/logRecord';
import { createBatchSchema } from './schema';

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { timestamp: '2024-11-01T12:00:00Z', level: 'info', message: 'hello', ...overrides };
}

describe('LogRecordSchema accepts', () => {
    it('a record with a valid timestamp, level and message and no meta', () => {
        expect(LogRecordSchema.safeParse(record()).success).toBe(true);
    });

    it('a record with meta.service', () => {
        expect(LogRecordSchema.safeParse(record({ meta: { service: 'api' } })).success).toBe(true);
    });

    it('a record with extra meta fields (meta is open)', () => {
        expect(LogRecordSchema.safeParse(record({ meta: { host: 'prod-1', service: 'disk' } })).success).toBe(true);
    });

    it('a record with meta.simulateFailure as a boolean', () => {
        expect(LogRecordSchema.safeParse(record({ meta: { simulateFailure: true } })).success).toBe(true);
    });

    it('rejects meta.simulateFailure that is not a boolean', () => {
        expect(LogRecordSchema.safeParse(record({ meta: { simulateFailure: 'yes' } })).success).toBe(false);
    });

    it.each(['debug', 'info', 'warn', 'error'])('level %s', (level) => {
        expect(LogRecordSchema.safeParse(record({ level })).success).toBe(true);
    });

    it('an ISO timestamp with a numeric offset', () => {
        expect(LogRecordSchema.safeParse(record({ timestamp: '2024-11-01T12:00:00.123+02:00' })).success).toBe(true);
    });
});

describe('LogRecordSchema rejects', () => {
    it.each([
        ['unknown level', { level: 'verbose' }],
        ['malformed timestamp', { timestamp: 'yesterday' }],
        ['timestamp without time part', { timestamp: '2024-11-01' }],
        ['missing timestamp', { timestamp: undefined }],
        ['missing level', { level: undefined }],
        ['missing message', { message: undefined }],
        ['empty message', { message: '' }],
        ['non-string message', { message: 42 }],
        ['extra top-level field', { host: 'prod-1' }],
        ['non-string meta.service', { meta: { service: 7 } }],
        ['meta that is not an object', { meta: 'nope' }],
    ])('%s', (_name, overrides) => {
        expect(LogRecordSchema.safeParse(record(overrides)).success).toBe(false);
    });

    it('a non-object record', () => {
        expect(LogRecordSchema.safeParse('not a record').success).toBe(false);
        expect(LogRecordSchema.safeParse(null).success).toBe(false);
    });
});

describe('createBatchSchema', () => {
    const batch = createBatchSchema(3);

    it('accepts between 1 and max records', () => {
        expect(batch.safeParse([record()]).success).toBe(true);
        expect(batch.safeParse([record(), record(), record()]).success).toBe(true);
    });

    it('rejects an empty array', () => {
        expect(batch.safeParse([]).success).toBe(false);
    });

    it('rejects more than max records', () => {
        expect(batch.safeParse([record(), record(), record(), record()]).success).toBe(false);
    });

    it('rejects a non-array body', () => {
        expect(batch.safeParse(record()).success).toBe(false);
        expect(batch.safeParse('[]').success).toBe(false);
    });

    it('rejects the batch when any single record is invalid', () => {
        expect(batch.safeParse([record(), record({ level: 'verbose' })]).success).toBe(false);
    });
});

import { describe, expect, it } from 'vitest';
import { LogRecordSchema } from '../src/shared/logRecord';
import {
    LEVEL_WEIGHTS,
    MAX_BATCH,
    MIN_BATCH,
    jitteredDelayMs,
    randomBatch,
    randomRecord,
    seededRandom,
    type Random,
    type TrafficRecord,
} from './traffic';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const META_KEYS = ['service', 'env', 'region', 'host', 'requestId', 'durationMs', 'httpStatus'];

function records(seed: number, count: number): TrafficRecord[] {
    const random = seededRandom(seed);
    return Array.from({ length: count }, () => randomRecord(random, NOW));
}

function batches(seed: number, count: number): TrafficRecord[][] {
    const random = seededRandom(seed);
    return Array.from({ length: count }, () => randomBatch(random, NOW));
}

function jitterDraws(ratePerSec: number, random: Random, count: number): number[] {
    return Array.from({ length: count }, () => jitteredDelayMs(ratePerSec, random));
}

describe('randomRecord', () => {
    it('produces schema-valid records with filled messages and complete meta', () => {
        const all = records(42, 2000);
        const invalid = all.filter((r) => !LogRecordSchema.safeParse(r).success);
        expect(invalid).toEqual([]);
        for (const record of all) {
            expect(record.message).not.toMatch(/\{\w+\}/);
            for (const key of META_KEYS) {
                expect(record.meta).toHaveProperty(key);
            }
            expect(new Date(record.timestamp).getTime()).toBeLessThanOrEqual(NOW.getTime());
        }
    });

    it('matches level frequencies to LEVEL_WEIGHTS within 0.03', () => {
        const all = records(42, 10000);
        for (const [level, weight] of Object.entries(LEVEL_WEIGHTS)) {
            const share = all.filter((r) => r.level === level).length / all.length;
            expect(Math.abs(share - weight)).toBeLessThanOrEqual(0.03);
        }
    });

    it('sets simulateFailure on roughly FAILURE_RATE of records', () => {
        const all = records(42, 10000);
        const share = all.filter((r) => r.meta.simulateFailure === true).length / all.length;
        expect(share).toBeGreaterThan(0.003);
        expect(share).toBeLessThan(0.02);
    });
});

describe('randomBatch', () => {
    it('keeps batch sizes within MIN_BATCH..MAX_BATCH, hits both bounds, and skews small', () => {
        const sizes = batches(7, 1000).map((b) => b.length);
        expect(Math.min(...sizes)).toBe(MIN_BATCH);
        expect(Math.max(...sizes)).toBe(MAX_BATCH);
        expect(sizes.reduce((sum, n) => sum + n, 0) / sizes.length).toBeLessThan(10);
    });

    it('is identical for the same seed and differs across seeds', () => {
        expect(batches(42, 20)).toEqual(batches(42, 20));
        expect(JSON.stringify(batches(1, 20))).not.toBe(JSON.stringify(batches(2, 20)));
    });

    it('serializes a full batch far under 1 MB', () => {
        const json = JSON.stringify(records(7, MAX_BATCH));
        expect(Buffer.byteLength(json)).toBeLessThan(1_000_000 / 10);
    });
});

describe('jitteredDelayMs', () => {
    it('stays within 300–700 ms at 2 requests per second', () => {
        const draws = jitterDraws(2, seededRandom(3), 5000);
        expect(Math.min(...draws)).toBeGreaterThanOrEqual(300);
        expect(Math.max(...draws)).toBeLessThanOrEqual(700);
    });

    it('stays within 120–280 ms at 5 requests per second', () => {
        const draws = jitterDraws(5, seededRandom(4), 5000);
        expect(Math.min(...draws)).toBeGreaterThanOrEqual(120);
        expect(Math.max(...draws)).toBeLessThanOrEqual(280);
    });
});

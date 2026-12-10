// Production-like log batches for the harness UI's simulated traffic. Pure: all randomness comes from `random`.

export type Random = () => number;
export type Level = 'debug' | 'info' | 'warn' | 'error';

export interface TrafficRecord {
    timestamp: string;
    level: Level;
    message: string;
    meta: Record<string, unknown>;
}

export const MIN_BATCH = 1;
export const MAX_BATCH = 20;
export const FAILURE_RATE = 0.01;
export const LEVEL_WEIGHTS = { debug: 0.1, info: 0.65, warn: 0.17, error: 0.08 } as const;

const LEVELS = Object.keys(LEVEL_WEIGHTS) as Level[];
const REGIONS = ['eu-west-1', 'us-east-1', 'ap-southeast-2'];
const HEX = '0123456789abcdef'.split('');

/** Per-level response shape: errors are slower, warnings are 4xx, errors are 5xx or 402. */
const LEVEL_PROFILE: Record<Level, { durationMs: [number, number]; httpStatus: number[] }> = {
    debug: { durationMs: [1, 60], httpStatus: [200, 201] },
    info: { durationMs: [5, 300], httpStatus: [200, 201] },
    warn: { durationMs: [80, 900], httpStatus: [400, 401, 403, 404, 409, 422, 429] },
    error: { durationMs: [900, 6000], httpStatus: [402, 500, 502, 503, 504] },
};

/** Message templates per service and level. Placeholders are filled from `randomValues`. */
const SERVICES: Record<string, Record<Level, string[]>> = {
    checkout: {
        debug: ['Cart {cartId} updated ({items} items)'],
        info: ['Order {orderId} placed ({items} items, €{amount})', 'Checkout completed for user {userId}'],
        warn: ['Cart {cartId} idle for {ms} ms'],
        error: ['Order {orderId} failed: could not reserve {sku}'],
    },
    payments: {
        debug: ['Idempotency key reused for order {orderId}'],
        info: ['Payment captured for order {orderId} (€{amount})', 'Refund issued for order {orderId} (€{amount})'],
        warn: ['Provider latency {ms} ms for order {orderId}'],
        error: ['Charge declined by provider for order {orderId}: insufficient_funds', 'Provider timeout after {ms} ms for order {orderId}'],
    },
    auth: {
        debug: ['Session token validated for user {userId}'],
        info: ['User {userId} signed in', 'Password changed for user {userId}'],
        warn: ['Repeated failed login for user {userId} ({attempts} attempts)'],
        error: ['Session store unavailable for user {userId}'],
    },
    search: {
        debug: ['Cache miss for query hash {hash}'],
        info: ['Query {hash} returned {items} results in {ms} ms', 'Index refreshed ({items} documents)'],
        warn: ['Slow query {hash} ({ms} ms)'],
        error: ['Upstream index returned 503 for query {hash}'],
    },
    inventory: {
        debug: ['Stock level checked for {sku}'],
        info: ['Replenished {sku} by {items} units', 'Stock for {sku} now {items} units'],
        warn: ['Low stock for {sku}: {items} units left'],
        error: ['Stock sync failed for {sku}: conflicting update'],
    },
    notifications: {
        debug: ['Queued notification {hash} for user {userId}'],
        info: ['Email delivered to user {userId}', 'Push sent to user {userId}'],
        warn: ['Email to user {userId} bounced (retry {attempts})'],
        error: ['SMTP timeout sending to user {userId}', 'Push gateway rejected token for user {userId}'],
    },
};
const SERVICE_NAMES = Object.keys(SERVICES);

/** Deterministic PRNG for tests (mulberry32). */
export function seededRandom(seed: number): Random {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function pick<T>(random: Random, items: readonly T[]): T {
    return items[Math.floor(random() * items.length)];
}

function intBetween(random: Random, min: number, max: number): number {
    return min + Math.floor(random() * (max - min + 1));
}

function hex(random: Random, length: number): string {
    return Array.from({ length }, () => pick(random, HEX)).join('');
}

function randomLevel(random: Random): Level {
    let roll = random();
    for (const level of LEVELS) {
        roll -= LEVEL_WEIGHTS[level];
        if (roll < 0) {
            return level;
        }
    }
    return LEVELS[LEVELS.length - 1];
}

function randomValues(random: Random): Record<string, string> {
    return {
        orderId: `ord_${hex(random, 6)}`,
        cartId: `cart_${hex(random, 6)}`,
        userId: `usr_${intBetween(random, 1000, 9999)}`,
        items: String(intBetween(random, 1, 8)),
        amount: (intBetween(random, 500, 49999) / 100).toFixed(2),
        attempts: String(intBetween(random, 3, 12)),
        hash: hex(random, 8),
        sku: `SKU-${intBetween(random, 1000, 9999)}`,
        ms: String(intBetween(random, 120, 4000)),
    };
}

function fill(template: string, values: Record<string, string>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** One log record for a random service and level, with pod-like meta. */
export function randomRecord(random: Random, now: Date): TrafficRecord {
    const level = randomLevel(random);
    const service = pick(random, SERVICE_NAMES);
    const template = pick(random, SERVICES[service][level]);
    const values = randomValues(random);
    const profile = LEVEL_PROFILE[level];
    const meta: Record<string, unknown> = {
        service,
        env: 'production',
        region: pick(random, REGIONS),
        host: `${service}-${hex(random, 5)}`,
        requestId: `req_${hex(random, 12)}`,
        durationMs: intBetween(random, ...profile.durationMs),
        httpStatus: pick(random, profile.httpStatus),
    };
    if (template.includes('{userId}')) {
        meta.userId = values.userId;
    }
    if (random() < FAILURE_RATE) {
        meta.simulateFailure = true;
    }
    return { timestamp: now.toISOString(), level, message: fill(template, values), meta };
}

/** 1–20 records, skewed towards small batches. Each record is stamped up to 50 ms before `now`. */
export function randomBatch(random: Random, now: Date): TrafficRecord[] {
    const size = MIN_BATCH + Math.floor(random() ** 2 * (MAX_BATCH - MIN_BATCH + 1));
    return Array.from({ length: size }, () => randomRecord(random, new Date(now.getTime() - Math.floor(random() * 50))));
}

/** Delay before the next request: 1000/ratePerSec ms with ±40% uniform jitter, rounded. */
export function jitteredDelayMs(ratePerSec: number, random: Random): number {
    const base = 1000 / ratePerSec;
    return Math.round(base * (1 + (random() * 2 - 1) * 0.4));
}

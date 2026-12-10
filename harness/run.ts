import { describeError } from './errors';
import { scenarios as allScenarios, type Scenario } from './scenarios';

export const DEFAULT_BASE_URL = 'http://localhost:8080';

export interface ScenarioResult {
    name: string;
    expectStatus: number;
    /** null when no response was received (for example, connection refused). */
    actualStatus: number | null;
    passed: boolean;
    error?: string;
}

export interface Summary {
    total: number;
    passed: number;
    failed: number;
}

/** Pure: compares a received status with the scenario's expectation. */
export function compareStatus(scenario: Scenario, actualStatus: number | null, error?: string): ScenarioResult {
    return {
        name: scenario.name,
        expectStatus: scenario.expectStatus,
        actualStatus,
        passed: actualStatus === scenario.expectStatus,
        ...(error === undefined ? {} : { error }),
    };
}

/** Pure: counts passes and failures. */
export function summarize(results: ScenarioResult[]): Summary {
    const passed = results.filter((r) => r.passed).length;
    return { total: results.length, passed, failed: results.length - passed };
}

/** Pure: one output line per scenario. */
export function formatResult(result: ScenarioResult): string {
    if (result.passed) {
        return `PASS  ${result.name} (${result.actualStatus})`;
    }
    const actual = result.actualStatus === null ? 'no response' : String(result.actualStatus);
    const detail = result.error ? ` - ${result.error}` : '';
    return `FAIL  ${result.name} (expected ${result.expectStatus}, got ${actual})${detail}`;
}

/** Pure: final summary line. */
export function formatSummary(summary: Summary): string {
    return `${summary.passed}/${summary.total} scenarios passed, ${summary.failed} failed`;
}

/** Pure: picks one scenario by name, or all of them when no name is given. */
export function selectScenarios(all: Scenario[], name?: string): Scenario[] {
    if (name === undefined || name === '') {
        return all;
    }
    const match = all.filter((s) => s.name === name);
    if (match.length === 0) {
        throw new Error(`Unknown scenario "${name}". Known: ${all.map((s) => s.name).join(', ')}`);
    }
    return match;
}

export const DEFAULT_API_KEY = 'dev-key-change-me';
export const DEFAULT_PACE_MS = 150;
export const DEFAULT_WINDOW_MS = 1000;
/** Extra wait after the rate-limit window so a burst starts with an empty budget. */
const BURST_MARGIN_MS = 100;

function hasAuthorization(headers: Record<string, string> | undefined): boolean {
    return Object.keys(headers ?? {}).some((name) => name.toLowerCase() === 'authorization');
}

/** Pure: request headers for a scenario. Adds the API key unless auth is off or the scenario sets its own. */
export function buildHeaders(scenario: Scenario, apiKey: string): Record<string, string> {
    const ownHeaders = scenario.request.headers ?? {};
    if (scenario.auth === false || hasAuthorization(ownHeaders)) {
        return { ...ownHeaders };
    }
    return { ...ownHeaders, Authorization: `Bearer ${apiKey}` };
}

export async function runScenario(
    baseUrl: string,
    scenario: Scenario,
    apiKey: string = process.env.API_KEY || DEFAULT_API_KEY,
): Promise<ScenarioResult> {
    const { method, path, body, repeat = 1 } = scenario.request;
    const headers = buildHeaders(scenario, apiKey);
    const url = baseUrl.replace(/\/$/, '') + path;
    try {
        if (repeat > 1) {
            // Concurrent, so a slow request cannot spread the burst across two rate-limit windows.
            const statuses = await Promise.all(
                Array.from({ length: repeat }, async () => {
                    const response = await fetch(url, { method, headers, body });
                    await response.arrayBuffer();
                    return response.status;
                }),
            );
            const matched = statuses.find((status) => status === scenario.expectStatus);
            return compareStatus(scenario, matched ?? statuses[statuses.length - 1]);
        }
        const response = await fetch(url, { method, headers, body });
        await response.arrayBuffer();
        return compareStatus(scenario, response.status);
    } catch (err) {
        return compareStatus(scenario, null, describeError(err));
    }
}

export interface PaceOptions {
    /** Pause between consecutive scenarios. */
    paceMs?: number;
    /** Length of the service's rate-limit window; a burst waits this long first. */
    windowMs?: number;
    /** Injectable for tests. */
    sleep?: (ms: number) => Promise<void>;
    /** API key sent as a bearer token; defaults to API_KEY env or the dev key. */
    apiKey?: string;
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function runScenarios(
    baseUrl: string,
    scenarios: Scenario[],
    options: PaceOptions = {},
): Promise<ScenarioResult[]> {
    const paceMs = options.paceMs ?? DEFAULT_PACE_MS;
    const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    const sleep = options.sleep ?? delay;
    const results: ScenarioResult[] = [];
    for (const [index, scenario] of scenarios.entries()) {
        if (index > 0) {
            await sleep(paceMs);
        }
        if ((scenario.request.repeat ?? 1) > 1) {
            await sleep(windowMs + BURST_MARGIN_MS);
        }
        results.push(await runScenario(baseUrl, scenario, options.apiKey));
    }
    return results;
}

function write(line: string): void {
    process.stdout.write(line + '\n');
}

/** Returns the process exit code: 0 when every scenario passes, 1 on failure, 2 on bad usage. */
export async function main(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
    const baseUrl = env.BASE_URL || DEFAULT_BASE_URL;
    let selected: Scenario[];
    try {
        selected = selectScenarios(allScenarios, argv[0]);
    } catch (err) {
        write(err instanceof Error ? err.message : String(err));
        return 2;
    }
    write(`Running ${selected.length} scenario(s) against ${baseUrl}`);
    const results = await runScenarios(baseUrl, selected);
    results.forEach((result) => write(formatResult(result)));
    const summary = summarize(results);
    write(formatSummary(summary));
    return summary.failed === 0 ? 0 : 1;
}

if (require.main === module) {
    main(process.argv.slice(2), process.env).then(
        (code) => {
            process.exitCode = code;
        },
        (err: unknown) => {
            write(err instanceof Error ? err.message : String(err));
            process.exitCode = 2;
        },
    );
}

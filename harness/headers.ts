import type { Scenario } from './scenarios';

function hasAuthorization(headers: Record<string, string> | undefined): boolean {
    return Object.keys(headers ?? {}).some((name) => name.toLowerCase() === 'authorization');
}

/** Pure: whether the runner adds `Authorization: Bearer <API key>` to this scenario. */
export function sendsApiKey(scenario: Scenario): boolean {
    return scenario.auth !== false && !hasAuthorization(scenario.request.headers);
}

/** Pure: request headers for a scenario. Adds the API key unless auth is off or the scenario sets its own. */
export function buildHeaders(scenario: Scenario, apiKey: string): Record<string, string> {
    const ownHeaders = scenario.request.headers ?? {};
    if (sendsApiKey(scenario)) {
        return { ...ownHeaders, Authorization: `Bearer ${apiKey}` };
    }
    return { ...ownHeaders };
}

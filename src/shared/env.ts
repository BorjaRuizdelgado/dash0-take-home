export interface IntEnvOptions {
    default: number;
    min: number;
    max?: number;
}

/**
 * Reads an integer environment variable. Unset or blank values return the default. Anything other than
 * plain decimal digits (after trimming), or a value outside [min, max], throws naming the variable and value.
 */
export function parseIntEnv(env: NodeJS.ProcessEnv, name: string, options: IntEnvOptions): number {
    const raw = env[name];
    const value = raw?.trim() ?? '';
    if (value === '') {
        return options.default;
    }
    const parsed = Number(value);
    const inRange = parsed >= options.min && (options.max === undefined || parsed <= options.max);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || !inRange) {
        const range =
            options.max === undefined
                ? `of at least ${options.min}`
                : `between ${options.min} and ${options.max}`;
        throw new Error(`${name} must be an integer ${range}, got "${raw}"`);
    }
    return parsed;
}

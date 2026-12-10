import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['dist/**', 'node_modules/**'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['**/*.ts'],
        rules: {
            complexity: ['error', 10],
            'max-lines': ['error', { max: 150, skipBlankLines: true, skipComments: true }],
            'max-lines-per-function': ['error', 40],
            'max-depth': ['error', 3],
            'max-params': ['error', 4],
            'no-console': 'error',
        },
    },
    // api/ and worker/ are separate deployables: they may only share code through shared/.
    {
        files: ['src/api/**/*.ts'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [{ group: ['**/worker/**'], message: 'api must not import from worker; move shared code to src/shared.' }] }],
        },
    },
    {
        files: ['src/worker/**/*.ts'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [{ group: ['**/api/**'], message: 'worker must not import from api; move shared code to src/shared.' }] }],
        },
    },
    {
        files: ['**/*.test.ts'],
        rules: {
            'max-lines-per-function': ['error', 100],
        },
    },
);

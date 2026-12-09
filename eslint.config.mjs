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
    {
        files: ['**/*.test.ts'],
        rules: {
            'max-lines-per-function': ['error', 100],
        },
    },
);

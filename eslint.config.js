import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default [
  eslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/config/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        project: resolve(__dirname, 'tsconfig.json'),
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[object.name="process"][property.name="env"]',
          message: 'Access to process.env is only allowed in backend/src/config/env.ts. Import from config/ instead.',
        },
      ],
    },
  },
];

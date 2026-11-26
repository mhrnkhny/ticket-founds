import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Shared rules for packages/* and workers/*. apps/web has its own config that adds Next.js rules. */
export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/generated/**', '**/.next/**', '**/dist/**', 'apps/web/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['workers/monitor/src/verify-providers.ts', 'workers/monitor/src/main.ts'],
    rules: { 'no-console': 'off' },
  },
);

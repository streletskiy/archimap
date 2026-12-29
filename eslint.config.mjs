import js from '@eslint/js';
import globals from 'globals';

const nodeGlobals = {
  ...globals.node
};

export default [
  {
    ignores: [
      'node_modules/**',
      'data/**',
      '.git/**',
      '.benchmarks/**',
      'native/**/target/**',
      'frontend/.svelte-kit/**',
      'frontend/build/**',
      'frontend/svelte.config.js',
      'frontend/static/theme-init.js',
      'frontend/src/**',
      'frontend/vendor/**',
      'playwright-report/**',
      'test-results/**',
      'tmp/**'
    ]
  },
  js.configs.recommended,
  {
    files: ['frontend/*.mjs', 'frontend/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: nodeGlobals
    },
    rules: {
      'no-console': 'off',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }]
    }
  },
  {
    files: ['**/*.js'],
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }]
    }
  }
];

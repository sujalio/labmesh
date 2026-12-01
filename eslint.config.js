export default [
  {
    ignores: ['node_modules/', 'coverage/', 'package-lock.json'],
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-undef': 'error',
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/mongodb/**/*.js'],
    languageOptions: {
      globals: {
        db: 'readonly',
        print: 'readonly',
      },
    },
  },
];

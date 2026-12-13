import tseslint from 'typescript-eslint'
import noComments from './eslint-rules/no-comments.cjs'

const typed = tseslint.configs.strictTypeChecked.map((config) => ({
  ...config,
  files: ['src/**/*.ts'],
}))

const localPlugin = {
  rules: {
    'no-comments': noComments,
  },
}

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'client.js', 'index.js', 'docs/**', '.probe/**', '.design/**'],
  },
  ...typed,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      local: localPlugin,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      'local/no-comments': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-restricted-syntax': [
        'error',
        { selector: 'TSAsExpression', message: 'Type assertions live only at the declared port boundary.' },
        { selector: 'TSNonNullExpression', message: 'Non-null assertions are unnecessary under strict null checks.' },
        { selector: 'NewExpression[callee.name="Date"][arguments.length=0]', message: 'Inject nowMs instead of reading the wall clock.' },
        { selector: 'CallExpression[callee.object.name="Date"][callee.property.name="now"]', message: 'Read time through the clock port.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Intl', property: 'DateTimeFormat', message: 'Formatting must not depend on the host locale.' },
        { object: 'Date', property: 'now', message: 'Read time through the clock port.' },
      ],
      'max-lines-per-function': ['error', 220],
      complexity: ['error', 18],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../data/*', '../ui/*', '../entry/*'], message: 'core stays a pure calculation layer.' },
            { group: ['node:*'], message: 'core must stay platform free.' },
            { group: ['react*'], message: 'core must stay renderer free.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/data/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../ui/*', '../entry/*'], message: 'data must not depend on the renderer.' },
            { group: ['react*'], message: 'data must not depend on react.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/data/clock.ts'],
    rules: {
      'no-restricted-syntax': 'off',
      'no-restricted-properties': 'off',
    },
  },
  {
    files: ['src/ui/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Data flows through the quota store.' },
        { name: 'setInterval', message: 'Timers live in the data layer.' },
        { name: 'setTimeout', message: 'Timers live in the data layer.' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    plugins: { local: localPlugin },
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    rules: { 'local/no-comments': 'error' },
  },
  {
    files: ['eslint-rules/**/*.cjs'],
    plugins: { local: localPlugin },
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' },
    rules: { 'local/no-comments': 'error' },
  },
)

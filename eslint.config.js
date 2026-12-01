// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')

module.exports = defineConfig([
  expoConfig,
  {
    rules: {
      'react-hooks/immutability': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/use-memo': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/rules-of-hooks': 'warn',
    },
  },
  {
    // Build output, not source. `desktop/out` and `extension/.output` hold
    // bundled JS: 14,626 of 14,785 messages a whole-tree `bunx eslint .` used to
    // report came from those two, and they were 25 MB of the JSON report.
    // `scripts/harness/harness.js` is a bun --target browser bundle (gitignored, rebuilt
    // by scripts/harness-gestures.ts); linting the generated file reported 94 errors that
    // are all bundler output, and made `check --ci` red for a tree nobody edited.
    ignores: ['dist/*', 'desktop/out/**', 'extension/.output/**', 'extension/.wxt/**', 'scripts/harness/harness.js'],
  },
  {
    // A resolve alias, not a package: electron.vite.config.ts and wxt.config.ts
    // point `expo-modules-core-polyfill` at expo-modules-core's web polyfill and the
    // entrypoints declare it in env.d.ts, so node resolution can never find it.
    files: ['desktop/src/renderer/**/*.tsx', 'extension/entrypoints/**/*.tsx'],
    rules: { 'import/no-unresolved': ['error', { ignore: ['^expo-modules-core-polyfill$'] }] },
  },
  {
    // scripts/ run under Bun, not under Expo, so env names come from argv.
    files: ['scripts/**/*.{ts,mjs}'],
    rules: { 'expo/no-dynamic-env-var': 'off' },
  },
])

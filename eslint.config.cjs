// Introduce lint at the API/shared-code boundary; legacy browser globals stay under syntax checks.
module.exports = [{
  files: ['api/**/*.js', 'lib/**/*.js', 'scripts/**/*.cjs', 'eslint.config.cjs'],
  languageOptions: {
    ecmaVersion: 2022, sourceType: 'commonjs',
    globals: Object.fromEntries(['Buffer', 'URL', 'URLSearchParams', 'AbortController', 'AbortSignal', 'TextDecoder', 'TextEncoder', 'Response', 'Request', 'fetch', 'console', 'process', '__dirname', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'structuredClone', 'globalThis'].map(name => [name, 'readonly']))
  },
  rules: {
    'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-args': 'error',
    'no-dupe-keys': 'error', 'no-duplicate-case': 'error', 'valid-typeof': 'error',
    'no-constant-condition': ['error', { checkLoops: false }],
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    'constructor-super': 'error', 'no-unsafe-finally': 'error', 'no-promise-executor-return': 'error'
  }
}];

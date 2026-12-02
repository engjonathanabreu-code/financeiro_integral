/* Preload for fixtures: no remote HTTP/HTTPS or provider calls can escape to production.
 * Tests may replace fetch with their fixtures; the default transport fails closed. */
const http = require('node:http');
const https = require('node:https');
const local = hostname => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname);
const fetchOriginal = globalThis.fetch;
globalThis.fetch = function offlineFetch(input, options) {
  const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (target.protocol === 'data:' || local(target.hostname)) return fetchOriginal(input, options);
  throw new Error('OFFLINE_TEST: remote network blocked');
};
for (const transport of [http, https]) for (const method of ['request', 'get']) {
  const original = transport[method];
  transport[method] = function offlineRequest(...args) {
    const target = args[0];
    const hostname = typeof target === 'string' || target instanceof URL
      ? new URL(target).hostname : target?.hostname || target?.host || 'localhost';
    if (!local(hostname)) throw new Error('OFFLINE_TEST: remote network blocked');
    return original.apply(this, args);
  };
}

// Jest 27's node environment predates Node's built-in fetch API. Expose the web globals Node
// provides, which the server code under lib/server uses (Request, FormData, File, ...).
const NodeEnvironment = require('jest-environment-node');

const WEB_GLOBALS = [
  'fetch',
  'Request',
  'Response',
  'Headers',
  'FormData',
  'File',
  'Blob',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'structuredClone',
  'TextEncoder',
  'TextDecoder',
];

// No unit test may reach Leopards (its live account books real parcels, and CI has no keys): a request to
// any leopardscourier.com host fails at once. Tests of the Leopards adapter pass their own stub fetch.
const LEOPARDS_HOST = /(^|\.)leopardscourier\.com$/i;
// Nor Expo's Push Service (milestone M0d): the push tests pass a fake client (lib/server/push.ts pushDeps).
const EXPO_HOST = /(^|\.)(exp\.host|expo\.dev|expo\.io)$/i;

function requestUrl(input) {
  if (typeof input === 'string') return input;
  if (input && typeof input.href === 'string') return input.href;
  return input && typeof input.url === 'string' ? input.url : '';
}

class WebGlobalsEnvironment extends NodeEnvironment {
  constructor(config, context) {
    super(config, context);
    for (const name of WEB_GLOBALS) {
      if (this.global[name] === undefined && globalThis[name] !== undefined) this.global[name] = globalThis[name];
    }
    const realFetch = this.global.fetch;
    if (typeof realFetch === 'function') {
      this.global.fetch = (input, init) => {
        let host = '';
        try {
          host = new URL(requestUrl(input)).hostname;
        } catch {
          host = '';
        }
        if (LEOPARDS_HOST.test(host)) return Promise.reject(new Error(`Unit tests never call Leopards (${host}): pass a stub fetch.`));
        if (EXPO_HOST.test(host)) return Promise.reject(new Error(`Unit tests never call Expo (${host}): pass a fake push client.`));
        return realFetch(input, init);
      };
    }
  }
}

module.exports = WebGlobalsEnvironment;

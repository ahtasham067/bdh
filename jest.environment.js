// Jest 27's node environment predates Node's built-in fetch API. Expose the web globals Node
// provides, which the server code under lib/server uses (Request, FormData, File, ...).
const NodeEnvironment = require('jest-environment-node');

const WEB_GLOBALS = [
  'fetch', 'Request', 'Response', 'Headers', 'FormData', 'File', 'Blob', 'AbortController', 'AbortSignal',
  'ReadableStream', 'WritableStream', 'TransformStream', 'structuredClone', 'TextEncoder', 'TextDecoder',
];

class WebGlobalsEnvironment extends NodeEnvironment {
  constructor(config, context) {
    super(config, context);
    for (const name of WEB_GLOBALS) {
      if (this.global[name] === undefined && globalThis[name] !== undefined) this.global[name] = globalThis[name];
    }
  }
}

module.exports = WebGlobalsEnvironment;

'use strict';
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { TextDecoder } = require('node:util');
const MAX = 8 * 1024 * 1024;
const MAX_SCRIPT = 64 * 1024;
const TIMEOUT = 500;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const help = `Response Transform
base64                  Decode whole body
base64 $.data           Decode a JSON field
base64json $.data       Decode and format JSON
base64 | gzip | json    Decode compressed JSON
json                    Format JSON
js: base64json(json.data)
script: return { ...json, data: base64json(json.data) };
@decode-data            Run local scripts/decode-data.js
help                    Show this guide`;

// Validates standard and URL-safe Base64, including padding and canonical tail bits.
function decode64(value) {
  if (typeof value !== 'string') throw new Error('Base64 input must be a string');
  let s = value.replace(/[\t\n\r ]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Invalid Base64');
  const bare = s.replace(/=+$/, '');
  const pad = (4 - bare.length % 4) % 4;
  if (pad === 3 || (s.includes('=') && s !== bare + '='.repeat(pad))) throw new Error('Invalid Base64 padding');
  const buf = Buffer.from(bare, 'base64');
  if (buf.toString('base64').replace(/=+$/, '') !== bare) throw new Error('Invalid Base64 tail bits');
  return buf;
}
function text(v) { return Buffer.isBuffer(v) ? utf8.decode(v) : v; }
function pretty(v) { return JSON.stringify(JSON.parse(v), null, 2); }
function getPath(v, p) {
  if (p === '$') return v;
  if (!/^\$(?:\.[\w$-]+|\[\d+\])+$/.test(p)) throw new Error('Use a path such as $.data or $.items[0].value; use JS for complex paths');
  for (const m of p.matchAll(/\.([\w$-]+)|\[(\d+)\]/g)) {
    const k = m[1] ?? m[2];
    if (v === null || typeof v !== 'object' || !Object.hasOwn(v,k)) throw new Error(`Missing field: ${k}`);
    v = v[k];
  }
  return v;
}
function checkSize(v) {
  if (Buffer.byteLength(v) > MAX) throw new Error('Response Transform limit: 8 MiB');
  return v;
}
function pipeline(payload, filter) {
  let v = payload;
  for (const stage of filter.split('|').map(s => s.trim())) {
    const m = /^(base64json|base64|gzip|gunzip|json|text)(?:\s+(\S+))?$/.exec(stage);
    if (!m) throw new Error('Unknown stage. Use help for syntax, or js: for JavaScript');
    const [, op, field] = m;
    if (field && !['base64','base64json'].includes(op)) throw new Error('Only Base64 stages accept a field path');
    if (field) v = getPath(JSON.parse(text(v)), field);
    if (op === 'base64' || op === 'base64json') {
      v = text(v);
      // Allow a response consisting solely of a JSON-quoted string.
      if (typeof v === 'string' && v.trim().startsWith('"')) v = JSON.parse(v);
      v = decode64(v);
      if (op === 'base64json') v = pretty(text(v));
    } else if (op === 'gzip' || op === 'gunzip') {
      if (!Buffer.isBuffer(v)) throw new Error('gzip expects bytes; use base64 | gzip');
      v = zlib.gunzipSync(v, { maxOutputLength: MAX });
    } else if (op === 'json') v = pretty(text(v));
    else v = text(v);
    checkSize(v);
  }
  return text(v);
}
// No host functions or objects are intentionally exposed to the VM. This is
// convenience isolation, NOT a security boundary; only execute trusted code.
// Helper source runs inside the context, including decoding and serialization.
const prelude = `
'use strict';
const body = __body, mimeType = __mimeType;
let json; try { json = JSON.parse(body); } catch { json = undefined; }
function base64(value) {
  if (typeof value !== 'string') throw new Error('Base64 input must be a string');
  const s = value.replace(/[\\t\\n\\r ]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Invalid Base64');
  const bare = s.replace(/=+$/, '');
  const pad = (4 - bare.length % 4) % 4;
  if (pad === 3 || (s.includes('=') && s !== bare + '='.repeat(pad))) throw new Error('Invalid Base64 padding');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let bits = 0, acc = 0, escaped = [];
  for (const ch of bare) {
    acc = (acc << 6) | alphabet.indexOf(ch); bits += 6;
    if (bits >= 8) { bits -= 8; escaped.push('%' + ((acc >> bits) & 255).toString(16).padStart(2, '0')); }
  }
  if (bits && (acc & ((1 << bits) - 1))) throw new Error('Invalid Base64 tail bits');
  return decodeURIComponent(escaped.join(''));
}
function base64json(value) { return JSON.parse(base64(value)); }
function tryJSON(value) { try { return JSON.parse(value); } catch { return value; } }
`;
function runJS(payload, mime, source, mode) {
  if (Buffer.byteLength(source) > MAX_SCRIPT) throw new Error('Script limit: 64 KiB');
  const sandbox = Object.create(null);
  sandbox.__body = payload;
  sandbox.__mimeType = mime;
  const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' });
  const expr = mode === 'expression' ? `return (\n${source}\n);` : source;
  const program = `${prelude}\n;(() => {\n  try {\n  const value = (function () {\n${expr}\n})();\n  if (value === undefined) throw new Error('Script must return a value');\n  if (value && typeof value.then === 'function') throw new Error('Async scripts are not supported');\n  const result = typeof value === 'string' ? value : JSON.stringify(value, null, 2);\n  if (typeof result !== 'string') throw new Error('Return a string or JSON-serializable value');\n  if (result.length > ${MAX}) throw new Error('Response Transform limit: 8 MiB');\n  return JSON.stringify({ result });\n  } catch (err) {\n    return JSON.stringify({ error: String(err && err.message || err).slice(0, 500) });\n  }\n})()`;
  const encoded = new vm.Script(program, { filename: 'response-transform.js' }).runInContext(context, { timeout: TIMEOUT });
  const outcome = JSON.parse(encoded);
  if (typeof outcome.error === 'string') throw new Error(outcome.error);
  if (typeof outcome.result !== 'string') throw new Error('Script returned an invalid result');
  return outcome.result;
}
function localScript(name) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) throw new Error('Invalid script name');
  const dir = path.resolve(__dirname, '../scripts');
  const file = path.join(dir, `${name}.js`);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > MAX_SCRIPT) throw new Error('Script must be a regular file, max 64 KiB');
  return fs.readFileSync(file, 'utf8');
}
function transform(payload, filter, mimeType = '') {
  const f = filter.trim();
  if (!f) return payload;
  if (f === 'help') return help;
  checkSize(payload);
  if (Buffer.byteLength(f) > MAX_SCRIPT) throw new Error('Filter limit: 64 KiB');
  let result;
  if (f.startsWith('js:')) result = runJS(payload, mimeType, f.slice(3), 'expression');
  else if (f.startsWith('script:')) result = runJS(payload, mimeType, f.slice(7), 'script');
  else if (f.startsWith('@')) result = runJS(payload, mimeType, localScript(f.slice(1)), 'script');
  else result = pipeline(payload, f);
  return checkSize(result);
}
const plugin = {
  filter: {
    name: 'Transform',
    description: 'Base64, gzip, JSON or trusted JavaScript. Type help for syntax.',
    onFilter(_ctx, { payload, filter, mimeType }) {
      try { return { content: transform(payload, filter, mimeType) }; }
      catch (err) {
        // Never serialize a VM-thrown object or its properties outside the VM.
        const message = err instanceof Error ? err.message : 'JavaScript failed (check your script syntax and inputs)';
        return { content: payload, error: `Response Transform: ${message}` };
      }
    }
  }
};
module.exports = { plugin, transform };

plugin.httpRequestActions = require("./actions.js").createActions(transform);

# Yaak Response Transform

Decode and transform HTTP response bodies in [Yaak](https://yaak.app) using Base64, gzip, JSON and trusted custom JavaScript. No external npm dependencies. The original saved HTTP response is not changed.

## Installation

Clone or download this repository:

```sh
git clone https://github.com/hs094/yaak-response-transform.git
```

1. In Yaak, open **Settings → Plugins** and select the local/development plugin installation option.
2. Select the cloned `yaak-response-transform` directory (containing `package.json` and `build/index.js`).
3. Send a request and wait for its response to finish.
4. Right-click the HTTP request in the sidebar. Choose **Decode CloudLink body_b64** or **Transform response (JavaScript...)**.
5. The transformed response opens in a native read-only editor dialog. Choose **Copy result** or **Close**.

The prebuilt CommonJS entry point is included. No npm install or build is required. Version 0.2.0 uses Yaak's supported HTTP request actions and saved response body API. It does not require a custom filter selector. Desktop testing is still pending. Update Yaak if the saved response body API is missing.

## Request actions (v0.2.0)

- **Decode CloudLink body_b64**: decodes the latest saved response's `body_b64` field, parsing JSON when possible.
- **Transform response (JavaScript...)**: opens a multiline editor for any of the expressions below. A second dialog previews the result. Only trusted JavaScript should be used.

Neither action sends another request, modifies the stored response, or copies output without confirmation. It reads the latest saved response for the selected request, not a pinned historical response. The custom filter export is retained for compatibility but recent Yaak versions do not expose a selector for it. These actions are manual, not automatic post-request hooks.

## Examples

| Filter | Effect |
| --- | --- |
| `base64` | Decode whole response, including URL-safe Base64 |
| `base64 $.data` | Decode a JSON field |
| `base64json $.data` | Decode and parse JSON |
| `base64 $.data \| gzip \| json` | Decode compressed JSON from a field |
| `base64 \| gzip \| json` | Decode a whole compressed response |
| `json` | Pretty-print JSON |
| `js: base64json(json.data)` | Evaluate a JavaScript expression |
| `script: return { ...json, data: base64json(json.data) };` | Preserve envelope and decode field |
| `@decode-data` | Run a reusable local script |
| `help` | Show filter help |

Given:

```json
{"status":"ok","data":"eyJ1c2VybmFtZSI6ImFkbWluIn0="}
```

Use:

```js
script: return { ...json, data: base64json(json.data) };
```

Result:

```json
{
  "status": "ok",
  "data": {"username":"admin"}
}
```

Built-in field paths support dot notation and numeric indices, e.g. `$.items[0].payload`. Use JavaScript for complex paths.

## Custom JavaScript

Use `js:` for one expression or `script:` for a synchronous function body with an explicit return.

Available variables and helpers:

- `body`: raw HTTP response as a string.
- `json`: parsed JSON, or undefined if parsing fails.
- `mimeType`: response MIME type.
- `base64(value)`: decode standard or URL-safe Base64 into UTF-8.
- `base64json(value)`: decode and parse JSON.
- `tryJSON(value)`: parse JSON or return the input on failure.
- Standard JavaScript built-ins.

Return a string or JSON-serializable value. Objects and arrays are pretty-printed. Async scripts are not supported. Use a built-in pipeline for gzip.

## Reusable scripts

Create `scripts/my-decoder.js` in the plugin directory:

```js
return json.events.map(event => ({
  ...event,
  payload: tryJSON(base64(event.payload)),
}));
```

Then enter `@my-decoder` in the response filter. Scripts are read on each invocation; no rebuild is needed. Script names must start with a letter or digit and contain only letters, digits, hyphens or underscores. Only regular files up to 64 KiB are supported. Two example scripts are included.

## Security and limits

**Run only trusted JavaScript. Node's VM is not a security boundary.** The plugin runs with Yaak's privileges. No host functions, shell, network, or filesystem APIs are intentionally exposed to custom JavaScript. Response content is not automatically evaluated as code.

- 500 ms VM timeout; dynamic code generation and WebAssembly compilation disabled.
- 8 MiB input, output and decompression limits; 64 KiB filter/script limit. These are not hard process memory limits.
- Errors preserve the original content and return a filter error.
- This is a response view filter, not a global post-request hook. Yaak controls invocation and per-request persistence.

## Development

Node.js 18+; locally tested with Node 22.16.0.

```sh
npm run build
npm test
```

Edit `src/index.js`, run the build, and reload the local plugin. The 37-test suite exercises the exported filter and request-action contracts with a mocked Yaak context. It does not launch the desktop application.

## References

- [Yaak plugin quick start](https://yaak.app/docs/plugin-development/plugins-quick-start)
- [FilterPlugin contract](https://github.com/mountain-loop/yaak/blob/main/packages/plugin-runtime-types/src/plugins/FilterPlugin.ts)
- [SSE Response Parser](https://github.com/674019130/yaak-plugin-SSE-parser)

MIT license. Not yet published to the Yaak registry.

'use strict';
const MAX = 8 * 1024 * 1024;
const DEFAULT = 'script: return base64json(json.body_b64);';
const CLOUDLINK = 'script: return tryJSON(base64(json.body_b64));';

function createActions(transform) {
  async function readLatest(ctx, request) {
    if (!request?.id) throw new Error('Save the request before transforming its response.');
    if (typeof ctx.httpResponse?.body !== 'function') throw new Error('This Yaak version lacks the saved response body API. Update Yaak and reload the plugin.');
    const [response] = await ctx.httpResponse.find({ requestId: request.id, limit: 1 });
    if (!response?.id) throw new Error('Send the request first. No saved response found.');
    if (response.state && response.state !== 'closed') throw new Error('Wait for the response to finish.');
    const reader = await ctx.httpResponse.body({ responseId: response.id });
    if (reader.complete === false) throw new Error('Wait for the response to finish.');
    const payload = await reader.text({ maxBytes: MAX });
    return { payload, mimeType: reader.contentType ?? '', responseId: response.id };
  }
  async function preview(ctx, output, responseId) {
    let language = 'text';
    try { JSON.parse(output); language = 'json'; } catch {}
    const result = await ctx.prompt.form({
      id: `response-transform-preview-${responseId}`,
      title: 'Transformed response', size: 'full',
      description: 'Read-only preview of the latest saved response. The original response is unchanged.',
      confirmText: 'Copy result', cancelText: 'Close',
      inputs: [{ type: 'editor', name: 'output', label: 'Result', language, readOnly: true, defaultValue: output, rows: 22, optional: true }],
    });
    if (result != null) {
      await ctx.clipboard.copyText(output);
      await ctx.toast.show({ message: 'Transformed response copied', color: 'success' });
    }
  }
  function action(label, preset) {
    return { label, icon: 'search', async onSelect(ctx, { httpRequest }) {
      try {
        const { payload, mimeType, responseId } = await readLatest(ctx, httpRequest);
        let expression = preset;
        if (expression == null) {
          const result = await ctx.prompt.form({
            id: `response-transform-script-${httpRequest.id}`,
            title: 'Transform response', size: 'lg', confirmText: 'Run', cancelText: 'Cancel',
            description: 'Run a pipeline, js: expression, script: function body, or @local-script. Only run trusted JavaScript.',
            inputs: [{ type: 'editor', name: 'expression', label: 'Transformation', language: 'javascript', rows: 12, defaultValue: DEFAULT }],
          });
          if (result == null) return;
          if (typeof result.expression !== 'string' || !result.expression.trim()) throw new Error('Enter a transformation.');
          expression = result.expression;
        }
        await preview(ctx, transform(payload, expression, mimeType), responseId);
      } catch (err) {
        await ctx.toast.show({ message: `Response Transform: ${err instanceof Error ? err.message : 'Transformation failed'}`, color: 'danger' });
      }
    } };
  }
  return [action('Decode CloudLink body_b64', CLOUDLINK), action('Transform response (JavaScript...)', null)];
}
module.exports = { createActions };

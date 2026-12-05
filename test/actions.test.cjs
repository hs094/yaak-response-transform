const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plugin } = require('../build/index.js');
const [decode, custom] = plugin.httpRequestActions;
const request = { httpRequest: { id: 'rq_test' } };
function fixture({ payload = JSON.stringify({ body_b64: Buffer.from('{"notifications":[1,2]}').toString('base64') }), responses = [{ id: 'rs_1', state: 'closed' }], complete = true, script = { expression: 'script: return {...json, decoded: base64json(json.body_b64)};' }, confirm = {}, mimeType = 'application/json' } = {}) {
  const calls = { forms: [], copies: [], toasts: [], reads: [], finds: [] };
  const ctx = {
    httpResponse: { async find(a) { calls.finds.push(a); return responses; }, async body(a) { calls.reads.push(a); return { complete, contentType: mimeType, async text(opts) { assert.equal(opts.maxBytes, 8*1024*1024); return payload; } }; } },
    prompt: { async form(a) { calls.forms.push(a); return a.title === 'Transform response' ? script : confirm; } },
    clipboard: { async copyText(s) { calls.copies.push(s); } },
    toast: { async show(a) { calls.toasts.push(a); } },
  };
  return { ctx, calls };
}
test('actions registered with Yaak labels', () => { assert.equal(plugin.httpRequestActions.length,2); assert.match(decode.label,/CloudLink/); });
test('CloudLink action reads latest saved body and shows native JSON editor', async () => { const {ctx,calls}=fixture(); await decode.onSelect(ctx,request); assert.deepEqual(calls.finds,[{requestId:'rq_test',limit:1}]); assert.deepEqual(calls.reads,[{responseId:'rs_1'}]); const input=calls.forms[0].inputs[0]; assert.equal(input.readOnly,true); assert.equal(input.language,'json'); assert.deepEqual(JSON.parse(input.defaultValue),{notifications:[1,2]}); assert.equal(calls.copies[0],input.defaultValue); });
test('custom script opens editor then previews output', async () => { const {ctx,calls}=fixture(); await custom.onSelect(ctx,request); assert.equal(calls.forms[0].inputs[0].language,'javascript'); assert.deepEqual(JSON.parse(calls.copies[0]).decoded,{notifications:[1,2]}); });
test('cancel script has no side effects', async () => { const {ctx,calls}=fixture({script:null}); await custom.onSelect(ctx,request); assert.equal(calls.forms.length,1); assert.equal(calls.copies.length,0); });
test('close preview does not copy', async () => { const {ctx,calls}=fixture({confirm:null}); await decode.onSelect(ctx,request); assert.equal(calls.forms.length,1); assert.equal(calls.copies.length,0); });
test('missing response produces toast', async () => { const {ctx,calls}=fixture({responses:[]}); await decode.onSelect(ctx,request); assert.match(calls.toasts[0].message,/Send the request/); assert.equal(calls.forms.length,0); });
test('incomplete response does not open preview', async () => { const {ctx,calls}=fixture({complete:false}); await decode.onSelect(ctx,request); assert.match(calls.toasts[0].message,/finish/); assert.equal(calls.forms.length,0); });
test('old API reports update required', async () => { const {ctx,calls}=fixture(); delete ctx.httpResponse.body; await decode.onSelect(ctx,request); assert.match(calls.toasts[0].message,/Update Yaak/); });
test('invalid Base64 reports error instead of copying', async () => { const {ctx,calls}=fixture({payload:'{"body_b64":"%%%"}'}); await decode.onSelect(ctx,request); assert.equal(calls.toasts[0].color,'danger'); assert.equal(calls.copies.length,0); });
test('non-JSON CloudLink payload can be previewed as text', async () => { const {ctx,calls}=fixture({payload:'{"body_b64":"aGVsbG8="}'}); await decode.onSelect(ctx,request); assert.equal(calls.forms[0].inputs[0].language,'text'); assert.equal(calls.copies[0],'hello'); });

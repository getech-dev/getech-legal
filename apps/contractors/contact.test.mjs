import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createContactHandler, resendSender } from './contact.mjs';

const origin = 'https://contractors.getech.dev';
const enquiry = () => ({ name: 'Test visitor', email: 'visitor@example.com', message: 'Our job sheets take too long to reach accounts.', website: '', requestId: randomUUID() });
async function fixture(options, run) {
  const handler = createContactHandler(options);
  const server = createServer((req, res) => handler(req, res, {}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (body = enquiry(), extra = {}) => fetch(url, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try { await run(post, url); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('valid enquiry sends once; matching retries are idempotent and changed bodies conflict', async () => {
  const sent = [];
  await fixture({ send: async data => sent.push(data) }, async post => {
    const data = enquiry();
    assert.equal((await post(data)).status, 200);
    assert.equal((await post(data)).status, 200);
    assert.equal((await post({ ...data, message: 'A different process to improve.' })).status, 409);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].email, data.email);
  });
});

test('invalid origins, content types, bodies, header injection and honeypot never send', async () => {
  let sent = 0;
  await fixture({ send: async () => sent++ }, async (post, url) => {
    assert.equal((await fetch(url)).status, 405);
    assert.equal((await post(enquiry(), { origin: 'https://elsewhere.example' })).status, 403);
    assert.equal((await post(enquiry(), { 'content-type': 'text/plain' })).status, 415);
    for (const invalid of ['{', null, [], { ...enquiry(), name: 'x\r\nBcc: other@example.com' }, { ...enquiry(), email: 'x@example.com\r\n' }, { ...enquiry(), message: 'short' }, { ...enquiry(), message: 'x'.repeat(2001) }, { ...enquiry(), website: 'spam' }]) {
      assert.equal((await post(invalid)).status, 400);
    }
    assert.equal((await post('x'.repeat(9000))).status, 413);
    assert.equal(sent, 0);
  });
});

test('provider failure and missing configuration never return success', async () => {
  await fixture({ send: async () => { throw new Error('Test delivery failure'); } }, async post => {
    const r = await post(); assert.equal(r.status, 502); assert.equal((await r.json()).ok, false);
  });
  await fixture({}, async post => assert.equal((await post()).status, 503));
});

test('rate limit blocks excessive sends and expires', async () => {
  let time = 0, sent = 0;
  await fixture({ send: async () => sent++, now: () => time }, async post => {
    for (let n = 0; n < 5; n++) assert.equal((await post()).status, 200);
    const limited = await post(); assert.equal(limited.status, 429); assert.equal(limited.headers.get('retry-after'), '900');
    time = 16 * 60_000; assert.equal((await post()).status, 200); assert.equal(sent, 6);
  });
});

test('concurrent retries do not trigger a second send', async () => {
  let release, started;
  const gate = new Promise(resolve => { started = resolve; });
  await fixture({ send: () => { started(); return new Promise(resolve => { release = resolve; }); } }, async post => {
    const data = enquiry(); const first = post(data); await gate;
    assert.equal((await post(data)).status, 409);
    release(); assert.equal((await first).status, 200);
  });
});

test('Resend adapter fixes recipient, uses reply-to and provider idempotency, rejects failures', async () => {
  assert.equal(resendSender({}), null);
  const calls = [];
  const send = resendSender({ RESEND_API_KEY: 'test-placeholder', CONTACT_FROM: 'Getech <website@example.com>' }, async (url, options) => {
    calls.push({ url, options }); return { ok: true, json: async () => ({ id: 'test-provider-id' }) };
  });
  const data = enquiry(); await send(data);
  const call = calls[0]; assert.equal(call.url, 'https://api.resend.com/emails');
  assert.equal(call.options.headers['Idempotency-Key'], 'contractor-contact/' + data.requestId);
  const payload = JSON.parse(call.options.body); assert.deepEqual(payload.to, ['contact@getech.dev']); assert.equal(payload.reply_to, data.email);
  assert.equal(payload.subject, 'Contractor website enquiry'); assert.equal(payload.html, undefined);
  const failed = resendSender({ RESEND_API_KEY: 'test-placeholder', CONTACT_FROM: 'website@example.com' }, async () => ({ ok: false }));
  await assert.rejects(() => failed(data));
});

test('global daily cap protects shared delivery quota across addresses', async () => {
  let time = 0;
  await fixture({ send: async () => {}, now: () => time, trustProxy: true }, async post => {
    for (let n = 1; n <= 30; n++) assert.equal((await post(enquiry(), { 'x-forwarded-for': `192.0.2.${n}` })).status, 200);
    const blocked = await post(enquiry(), { 'x-forwarded-for': '192.0.2.31' });
    assert.equal(blocked.status, 429); assert.equal(blocked.headers.get('retry-after'), '86400');
    time = 24 * 60 * 60_000 + 1;
    assert.equal((await post()).status, 200);
  });
});

test('form preserves a failed enquiry and retries with the same delivery reference', async () => {
  const { readFile } = await import('node:fs/promises');
  const { default: vm } = await import('node:vm');
  const source = await readFile(new URL('./public/contact-form.js', import.meta.url), 'utf8');
  const values = { name: 'Test visitor', email: 'test@example.com', message: 'Job paperwork takes too long.', website: '' };
  const controls = [{ readOnly: false }, { readOnly: false }, { readOnly: false }];
  const status = { focus() {} }, button = {}, privacy = {}, calls = [];
  let handler, resolveRequest, resets = 0;
  const form = { hidden: true, querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => controls,
    addEventListener: (_, fn) => { handler = fn; }, reportValidity: () => true, setAttribute() {}, reset() { resets++; } };
  vm.runInNewContext(source, {
    document: { getElementById: id => ({ 'contact-form': form, 'contact-submit': button, 'contact-status': status, 'campaign-privacy': privacy })[id] },
    crypto: { randomUUID }, FormData: class { get(key) { return values[key]; } }, AbortSignal,
    fetch: async (_, options) => { calls.push(JSON.parse(options.body)); return new Promise(resolve => { resolveRequest = resolve; }); },
  });
  const first = handler({ preventDefault() {} });
  assert.ok(controls.every(control => control.readOnly)); assert.equal(button.disabled, true);
  resolveRequest({ ok: false, json: async () => ({ ok: false, message: 'Try again.' }) }); await first;
  assert.equal(resets, 0); assert.equal(button.disabled, false); assert.ok(controls.every(control => !control.readOnly));
  const retry = handler({ preventDefault() {} });
  assert.equal(calls[0].requestId, calls[1].requestId);
  resolveRequest({ ok: true, json: async () => ({ ok: true, message: 'Enquiry sent.' }) }); await retry;
  assert.equal(resets, 1); assert.equal(button.disabled, true); assert.equal(status.textContent, 'Enquiry sent.');
});

test('one address cannot exhaust the shared daily budget', async () => {
  let time = 0;
  await fixture({ send: async () => {}, now: () => time }, async post => {
    for (let n = 0; n < 5; n++) assert.equal((await post()).status, 200);
    time = 16 * 60_000;
    for (let n = 0; n < 5; n++) assert.equal((await post()).status, 200);
    time = 32 * 60_000;
    assert.equal((await post()).status, 429);
    time = 24 * 60 * 60_000 + 1;
    assert.equal((await post()).status, 200);
  });
});

test('provider failures return daily capacity but retain attempt throttling', async () => {
  let failing = true;
  await fixture({ send: async () => { if (failing) throw new Error('Test failure'); }, trustProxy: true }, async post => {
    for (let n = 0; n < 5; n++) assert.equal((await post()).status, 502);
    assert.equal((await post()).status, 429);
    failing = false;
    for (let n = 1; n <= 30; n++) assert.equal((await post(enquiry(), { 'x-forwarded-for': `192.0.2.${n}` })).status, 200);
    assert.equal((await post(enquiry(), { 'x-forwarded-for': '192.0.2.31' })).status, 429);
  });
});

test('client-supplied forwarding prefixes cannot evade a single trusted proxy', async () => {
  await fixture({ send: async () => {}, trustProxy: true }, async post => {
    for (let n = 1; n <= 5; n++) assert.equal((await post(enquiry(), { 'x-forwarded-for': `192.0.2.${n}, 198.51.100.1` })).status, 200);
    assert.equal((await post(enquiry(), { 'x-forwarded-for': '192.0.2.99, 198.51.100.1' })).status, 429);
  });
});

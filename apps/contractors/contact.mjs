import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

export function resendSender(env = process.env, request = fetch) {
  if (!env.RESEND_API_KEY || !env.CONTACT_FROM) return null;
  return async ({ name, email, message, requestId }) => {
    const response = await request('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'contractor-contact/' + requestId },
      body: JSON.stringify({
        from: env.CONTACT_FROM, to: ['contact@getech.dev'], reply_to: email,
        subject: 'Contractor website enquiry',
        text: 'New contractor enquiry\n\nName: ' + name + '\nEmail: ' + email + '\n\nProcess to improve:\n' + message + '\n\nReference: ' + requestId,
      }),
    });
    if (!response.ok) throw new Error('Email provider did not accept the request.');
    const result = await response.json();
    if (!result.id) throw new Error('Email provider did not confirm acceptance.');
  };
}

export function createContactHandler({ send, origin = 'https://contractors.getech.dev', trustProxy = false, now = Date.now } = {}) {
  const requests = new Map();
  const limits = new Map();
  let daily = { start: now(), count: 0 };
  return async (req, res, headers) => {
    const reply = (status, message, extra = {}) => {
      res.writeHead(status, { ...headers, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', ...extra });
      res.end(JSON.stringify({ ok: status === 200, message }));
    };
    if (req.method !== 'POST') return reply(405, 'Use the contact form to send your enquiry.', { Allow: 'POST' });
    if (req.headers.origin !== origin) return reply(403, 'Please send your enquiry from our contact page.');
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return reply(415, 'Please use the contact form.');
    if (!send) return reply(503, 'The form is temporarily unavailable. Please email contact@getech.dev.');
    let bytes = 0;
    const chunks = [];
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 8192) { reply(413, 'Your message is too long. Please shorten it and try again.'); return; }
        chunks.push(chunk);
      }
    } catch { if (!res.destroyed) reply(400, 'Your request was interrupted. Please try again.'); return; }
    let data;
    try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return reply(400, 'Please check your details and try again.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reply(400, 'Please check your details.');
    const { name, email, message, website, requestId } = data;
    if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f\x7f]/.test(name) ||
        typeof email !== 'string' || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
        typeof message !== 'string' || message.trim().length < 10 || message.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message) ||
        typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
        typeof website !== 'string') return reply(400, 'Please enter your name, a valid email and a message between 10 and 2,000 characters.');
    if (website) return reply(400, 'We could not accept this enquiry. Please email contact@getech.dev.');
    const time = now();
    for (const [key, value] of requests) if (value.expires < time && !value.pending) requests.delete(key);
    for (const [key, value] of limits) if (value.expires < time) limits.delete(key);
    const fingerprint = createHash('sha256').update(JSON.stringify([name, email, message])).digest('hex');
    const prior = requests.get(requestId);
    if (prior) {
      if (prior.fingerprint !== fingerprint) return reply(409, 'Please reload the page before sending a different enquiry.');
      if (prior.pending) return reply(409, 'Your enquiry is still being sent. Please wait a moment before trying again.');
      return reply(200, 'Thank you. Your enquiry has been sent. We will reply by email.');
    }
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() : '';
    const address = isIP(forwarded) ? forwarded : req.socket.remoteAddress;
    const addressKey = createHash('sha256').update(address || 'unknown').digest('hex');
    if (!limits.has(addressKey) && limits.size >= 4096) return reply(429, 'Too many enquiries right now. Please email contact@getech.dev.', { 'Retry-After': '900' });
    const limit = limits.get(addressKey) || { count: 0, reset: time + 15 * 60_000, dailyCount: 0, expires: time + 24 * 60 * 60_000 };
    if (time >= limit.reset) { limit.count = 0; limit.reset = time + 15 * 60_000; }
    if (time - daily.start >= 24 * 60 * 60_000) daily = { start: time, count: 0 };
    if (limit.count >= 5 || limit.dailyCount >= 10 || daily.count >= 30) return reply(429, 'Too many enquiries right now. Please try later or email contact@getech.dev.', { 'Retry-After': String(daily.count >= 30 ? Math.ceil((daily.start + 24 * 60 * 60_000 - time) / 1000) : Math.ceil(((limit.dailyCount >= 10 ? limit.expires : limit.reset) - time) / 1000)) });
    const budget = daily;
    limit.count++; limit.dailyCount++; budget.count++; limits.set(addressKey, limit);
    requests.set(requestId, { fingerprint, pending: true, expires: time + 60 * 60_000 });
    try {
      await send({ name: name.trim(), email, message: message.trim(), requestId });
      requests.set(requestId, { fingerprint, pending: false, expires: now() + 60 * 60_000 });
      reply(200, 'Thank you. Your enquiry has been sent. We will reply by email.');
    } catch {
      requests.delete(requestId);
      // Keep the short-term attempt limit while returning failed-send capacity.
      limit.dailyCount--; budget.count--;
      // Never log the request body, addresses or provider error responses.
      console.error('Contractor contact delivery failed.');
      reply(502, 'We could not confirm delivery. Your message is still here. Please try again or email contact@getech.dev.');
    }
  };
}

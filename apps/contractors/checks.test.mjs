import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import vm from 'node:vm';

const source = await readFile(new URL('./public/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');

// A small DOM test double exercises consent transitions without loading external analytics.
function harness({ preference = null, gpc = false, hostname = 'contractors.getech.dev', storageThrows = false, contactPage = false } = {}) {
  const elements = new Map();
  const cookies = [];
  const scripts = [];
  const storage = new Map(preference ? [['getech-contractors-analytics-v1', JSON.stringify(preference)]] : []);
  const make = (id = '') => ({ id, dataset: {}, textContent: '', attrs: {}, listeners: {}, children: [], open: false,
    classList: { add() {}, remove() {} }, addEventListener(name, fn) { this.listeners[name] = fn; },
    setAttribute(name, value) { this.attrs[name] = value; }, append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; }, showModal() { this.open = true; }, close() { this.open = false; },
    focus() { this.focused = true; }, remove() { this.removed = true; }
  });
  const get = id => { if (contactPage && ['next-stage', 'definitions'].includes(id)) return null; if (!elements.has(id)) elements.set(id, make(id)); return elements.get(id); };
  const stages = Array.from({ length: 6 }, (_, i) => { const e = make(); e.textContent = `0${i + 1}${['Enquiry', 'Quote', 'Schedule', 'Job record', 'Invoice', 'Follow-up'][i]}`; return e; });
  const booking = make(); booking.dataset = { event: 'booking_intent', location: 'hero' };
  const packageElement = make(); packageElement.dataset.package = 'foundation';
  const document = {
    getElementById: get,
    querySelectorAll: selector => selector === '[data-step]' ? (contactPage ? [] : stages) : selector === '[data-event]' ? [booking] : selector === '[data-package]' ? [packageElement] : [],
    createElement: () => make(), createTextNode: text => text,
    head: { append: script => scripts.push(script) },
    get cookie() { return 'gt_contractors_ga=old; gt_contractors_ga_NJKN9BQRNL=old; _ga=legal; _ga_NJKN9BQRNL=legal; legal_session=keep'; }, set cookie(value) { cookies.push(value); }
  };
  const location = { hostname, pathname: contactPage ? '/contact' : '/', reload() { this.reloaded = true; } };
  const context = { document, navigator: { globalPrivacyControl: gpc }, location, requestAnimationFrame: callback => callback(),
    localStorage: { getItem: key => { if (storageThrows) throw Error('denied'); return storage.get(key) || null; }, setItem: (key, value) => { if (storageThrows) throw Error('denied'); storage.set(key, value); } }, window: {}, console };
  vm.runInNewContext(source, context);
  const click = id => get(id).listeners.click({ currentTarget: get(id) });
  return { ...context, get, click, stages, scripts, storage, cookies, booking, packageElement, events: () => (context.window.dataLayer || []).map(args => Array.from(args)) };
}

test('fresh visit and rejection never load Google or track events', () => {
  const h = harness();
  assert.equal(h.get('consent-dialog').open, true);
  assert.equal(h.scripts.length, 0);
  h.click('reject-analytics'); h.booking.listeners.click();
  assert.deepEqual(h.events(), []);
  assert.equal(JSON.parse([...h.storage.values()][0]).accepted, false);
  assert.ok(h.cookies.every(c => !c.includes('legal_session')));
});
test('acceptance queues consent before measurement and allows only campaign events', () => {
  const h = harness(); h.click('accept-analytics');
  assert.equal(h.scripts.length, 1);
  assert.equal(JSON.stringify(h.events().slice(0, 2).map(e => e.slice(0, 2))), JSON.stringify([['consent', 'default'], ['consent', 'update']]));
  h.booking.listeners.click();
  assert.equal(h.events().at(-1)[1], 'booking_intent');
  assert.equal(h.events().at(-1)[2].location, 'hero');
  h.booking.dataset.event = 'arbitrary_event'; h.booking.listeners.click();
  assert.equal(h.events().at(-1)[1], 'booking_intent');
  assert.equal(h.events().find(e => e[0] === 'config')[2].cookie_domain, 'none');
  assert.equal(h.events().find(e => e[0] === 'config')[2].cookie_prefix, 'gt_contractors');
});
test('withdrawal disables analytics, expires only campaign cookies and reloads', () => {
  const h = harness(); h.click('accept-analytics'); h.click('reject-analytics');
  assert.equal(h.window['ga-disable-G-NJKN9BQRNL'], true);
  assert.equal(h.location.reloaded, true);
  assert.equal(h.cookies.length, 2);
  assert.ok(h.cookies.every(cookie => cookie.startsWith('gt_contractors_ga')));
  const count = h.events().length; h.booking.listeners.click(); assert.equal(h.events().length, count);
});
test('GPC overrides even saved acceptance; expired preferences ask again', () => {
  const h = harness({ gpc: true, preference: { accepted: true, expires: Date.now() + 60000 } });
  h.click('accept-analytics'); assert.equal(h.scripts.length, 0); assert.equal(h.get('accept-analytics').disabled, true);
  assert.equal(harness({ preference: { accepted: true, expires: 0 } }).get('consent-dialog').open, true);
});
test('storage failures do not break the page; local QA never sends live visits', () => {
  const h = harness({ storageThrows: true, hostname: '127.0.0.1' }); h.click('accept-analytics');
  assert.equal(h.scripts.length, 0); assert.ok(h.events().some(e => e[1] === 'page_view'));
});
test('all six workflow stages update their human checkpoint and wrap to enquiry', () => {
  const h = harness();
  for (let i = 0; i < 6; i++) {
    h.stages[i].listeners.click();
    assert.equal(h.stages[i].attrs['aria-pressed'], 'true');
    assert.equal(h.stages.filter(e => e.attrs['aria-pressed'] === 'true').length, 1);
    assert.ok(h.get('stage-human').textContent.startsWith('Your '));
    assert.equal(h.get('document-items').children.length, 3);
  }
  h.click('next-stage'); assert.equal(h.get('stage-label').textContent, '01 / ENQUIRY RECEIVED');
});
test('canonical, metadata and sources are explicit; all local anchors resolve', () => {
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor), anchor);
  assert.match(html, /rel="canonical" href="https:\/\/contractors\.getech\.dev\/"/);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(schema['@graph'][1]['@type'], 'Service');
  assert.ok(!html.includes('AggregateRating'));
  assert.match(html, /<noscript>[\s\S]*Follow-up:/);
  for (const [, url] of html.matchAll(/href="([^"#]+)"/g)) assert.ok(!/\/workspace|\/research|\/login|\/invite/.test(url));
  assert.ok(!html.includes('\u2014'));
});
test('production and preview builds contain only public allowlisted files', async () => {
  const cwd = new URL('.', import.meta.url);
  execFileSync(process.execPath, ['build.mjs', '--production'], { cwd });
  const prod = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8');
  assert.match(prod, /content="index,follow"/);
  const sitemap = await readFile(new URL('./dist/sitemap.xml', import.meta.url), 'utf8');
  assert.equal((sitemap.match(/<loc>/g) || []).length, 2);
  assert.match(sitemap, /https:\/\/contractors\.getech\.dev\//);
  assert.deepEqual((await readdir(new URL('./dist/', import.meta.url))).sort(), ['404.html', 'app.js', 'contact.html', 'favicon.svg', 'index.html', 'robots.txt', 'sitemap.xml', 'social.png', 'styles.css']);
  execFileSync(process.execPath, ['build.mjs'], { cwd });
  assert.match(await readFile(new URL('./dist/index.html', import.meta.url), 'utf8'), /noindex,nofollow/);
  assert.match(await readFile(new URL('./dist/robots.txt', import.meta.url), 'utf8'), /Disallow: \//);
});
test('static server denies hidden routes, traversal and mutations', async () => {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url), env: { ...process.env, PORT: '4174' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('error', reject); child.once('exit', code => reject(Error(`server exited ${code}`))); });
    for (const route of ['/workspace', '/research', '/api/health', '/.env', '/docs/campaign/source-register.md', '/%2e%2e/package.json', '/index.html']) {
      assert.equal((await fetch(`http://127.0.0.1:4174${route}`)).status, 404, route);
    }
    const contact = await fetch('http://127.0.0.1:4174/contact');
    assert.equal(contact.status, 200);
    assert.match(await contact.text(), /Email to arrange a call/);
    for (const route of ['/book', '/book/', '/contact/']) {
      const redirect = await fetch(`http://127.0.0.1:4174${route}`, { redirect: 'manual' });
      assert.equal(redirect.status, 308);
      assert.equal(redirect.headers.get('location'), route.startsWith('/book') ? '/contact#arrange-call' : '/contact');
    }
    const response = await fetch('http://127.0.0.1:4174/');
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-security-policy').includes("frame-src 'none'"));
    assert.equal((await fetch('http://127.0.0.1:4174/', { method: 'POST' })).status, 405);
  } finally { child.kill(); }
});

test('contractor contact flow stays separate from legal booking', async () => {
  const contact = await readFile(new URL('./public/contact.html', import.meta.url), 'utf8');
  for (const page of [html, contact]) {
    assert.doesNotMatch(page, /https:\/\/getech\.dev\/(book|contact)|law.firm|calendly\.com/);
  }
  assert.match(contact, /mailto:contact@getech\.dev\?subject=Contractor%20operations%20call/);
  assert.match(contact, /Email to arrange a call/);
  assert.match(contact, /rel="canonical" href="https:\/\/contractors\.getech\.dev\/contact"/);
  assert.equal((contact.match(/<h1\b/g) || []).length, 1);
  const ids = [...contact.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  for (const [, anchor] of contact.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor), anchor);
});

test('contact page initializes consent without landing-page controls', () => {
  const h = harness({ contactPage: true });
  assert.equal(h.get('consent-dialog').open, true);
  h.click('accept-analytics');
  assert.equal(h.scripts.length, 1);
  const view = h.events().find(e => e[1] === 'page_view');
  assert.equal(view[2].page_location, 'https://contractors.getech.dev/contact');
  h.click('reject-analytics');
  assert.equal(h.location.reloaded, true);
  assert.equal(h.window['ga-disable-G-NJKN9BQRNL'], true);
});

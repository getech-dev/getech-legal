#!/usr/bin/env node
/**
 * archetype-runner.mjs — pattern-driven authority ingester
 *
 * Consumes a source config (see docs/state-research/claude/adapter-archetypes.md)
 * and retrieves artifacts without a bespoke script per state.
 *
 * LANE: states OUTSIDE the ingestion session's scope (it owns Delaware + Texas).
 * SCHEMA: emits the same shape as authority_raw_objects so output can be loaded
 *         by the existing pipeline. Storage target is pluggable.
 *
 * DEFAULT TARGET IS LOCAL STAGING. It does not write to R2 or Postgres unless
 * --target=r2 is passed AND credentials are present in env. Prove locally first.
 *
 * Usage:
 *   node archetype-runner.mjs --config sources/us-nv-nrs.json [--limit 5] [--dry]
 *   node archetype-runner.mjs --config sources/us-nv-nrs.json --target=local --out /srv/staging
 */

import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile, appendFile, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileP = promisify(execFile);

const UA = "getech-legal/1.0 (public-law archive; +contact: net@aa.ag)";
// Secrets are injected from env at render time and never stored in config.
// Any URL containing one is masked before logging or printing.
const SECRETS = { API_KEY: process.env.SOURCE_API_KEY || "" };
const mask = (u) => SECRETS.API_KEY ? String(u).split(SECRETS.API_KEY).join("<KEY>") : String(u);

// ---------- args ----------
const args = {};
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const eq = argv[i].indexOf("=");
    if (eq > -1) args[argv[i].slice(2, eq)] = argv[i].slice(eq + 1);
    else {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { args[k] = next; i++; } else args[k] = true;
    }
  }
}
if (!args.config) {
  console.error("usage: --config <path.json> [--limit N] [--dry] [--out DIR] [--resume]");
  process.exit(2);
}
const OUT = args.out || "/srv/getech-staging";
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const DRY = Boolean(args.dry);
// --resume: an id whose staging directory already holds a file is counted as
// retrieved and NOT re-fetched. Added after a Wisconsin run died at 1000 of
// 1859 on one connect timeout; without resume the only way forward was to pull
// 1000 PDFs a second time, which is both slow and rude to the publisher.
const RESUME = Boolean(args.resume);

// ---------- adaptive rate limiter ----------
// Measured 2026-08-05: on hosts publishing NO Crawl-delay, concurrency 8 was
// 4.7x faster (Nevada) / 2.5x (Oregon) with zero throttling and byte-identical
// results. So a 1-req/1.5s default was needlessly slow THERE.
// It is NOT slow where a Crawl-delay IS published (FL 10s, NC 2s, AZ 120s) —
// that is the operator's stated expectation and our compliance footing.
// Counter-example that keeps the brakes on: legislature.mi.gov began serving a
// CAPTCHA after light probing on 2026-08-05 and is now unusable. Burst
// tolerance does not imply sustained tolerance.
const lastHit = new Map();
// Throughput is NON-MONOTONIC in request rate. Measured by the ingestion
// session on Delaware: 1 req/s -> 0.87/s effective (9 throttles); 2 req/s ->
// 0.79/s effective (16 throttles, each 403 costing a 30s backoff, ~480s of a
// 606s window). Past the WAF threshold, FASTER IS SLOWER. So pacing is tuned
// on end-to-end completion rate INCLUDING backoff, never on request interval,
// and a rising throttle count means slow down, not retry harder.
const hostState = new Map();   // host -> {conc, strikes, done, throttled, t0, backoffMs}
function hs(host, cfg) {
  if (!hostState.has(host)) hostState.set(host, { conc: cfg.rate?.concurrency ?? 1, strikes: 0, done: 0, throttled: 0, t0: Date.now(), backoffMs: 0 });
  return hostState.get(host);
}
function effectiveRate(host) {   // completions/sec INCLUDING all backoff time
  const st = hostState.get(host); if (!st) return null;
  const el = (Date.now() - st.t0) / 1000;
  return el > 0 ? st.done / el : null;
}
async function paced(url, minIntervalMs) {
  const host = new URL(url).host;
  const prev = lastHit.get(host) || 0;
  const wait = prev + minIntervalMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
}
// Circuit breaker: repeated throttling halves concurrency, then stops the source.
function noteThrottle(host, cfg, status) {
  const st = hs(host, cfg);
  st.strikes++; st.throttled++;
  st.conc = Math.max(1, Math.floor(st.conc / 2));
  // A throttle costs real wall-clock, so it must be counted against throughput,
  // not treated as a free retry.
  st.backoffMs += 30000;
  const eff = effectiveRate(host);
  console.warn(`  ⚠ ${host} ${status} — conc -> ${st.conc}, throttles=${st.throttled}, effective=${eff ? eff.toFixed(2) : "?"}/s`);
  if (st.strikes >= 3) throw new Error(`CIRCUIT BREAKER: ${host} throttled 3x (last ${status}). Stopping to protect the egress IP.`);
}

// Some WAFs fingerprint the TLS handshake and reject Node's stack while
// serving curl — with the SAME honest User-Agent. Switching HTTP client is
// not impersonation: curl is a standard client and we still identify
// truthfully. What we do NOT do is mimic a browser's TLS fingerprint
// (e.g. curl_cffi impersonate=chrome) to defeat a block — that is deception.
async function fetchViaCurl(url, cfg) {
  await paced(url, cfg.rate?.min_interval_ms ?? 1000);
  const tmp = path.join(os.tmpdir(), "af_" + Date.now() + "_" + Math.floor(Math.random() * 1e6));
  try {
    const { stdout } = await execFileP("curl",
      ["-s", "-L", "--max-time", "60", "-A", UA, "-o", tmp, "-w", "%{http_code}|%{content_type}", url],
      { maxBuffer: 1 << 20 });
    const [code, type] = String(stdout).trim().split("|");
    const buf = await readFile(tmp).catch(() => Buffer.alloc(0));
    const h = new URL(url).host, st = Number(code);
    if (st === 429 || st === 403 || st === 503) noteThrottle(h, cfg, st);
    else { const hst = hs(h, cfg); hst.done++; }
    return { status: st, buf, type: type || "" };
  } finally {
    await import("node:fs/promises").then((m) => m.unlink(tmp).catch(() => {}));
  }
}

// A TRANSPORT failure is not a publisher answer. A Wisconsin run died at 1000
// of 1859 orders on a single UND_ERR_CONNECT_TIMEOUT — no 403, no 429, nothing
// the host actually said. An unhandled transport error must never end a run,
// and must never be recorded as "the document is not there" either: it is
// retried, and if it still fails it becomes status 0, which every caller
// already treats as a miss and index mode reports as an ANOMALY.
const TRANSIENT = /UND_ERR_CONNECT_TIMEOUT|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|terminated|fetch failed|other side closed/i;

async function fetchDoc(url, cfg) {
  if (cfg.fetch_via === "curl") return fetchViaCurl(url, cfg);
  const tries = (cfg.rate?.transient_retries ?? 3) + 1;
  for (let attempt = 1; ; attempt++) {
    await paced(url, cfg.rate?.min_interval_ms ?? 1000);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA },
        redirect: "follow",                       // VA /api 301s — must follow
        signal: AbortSignal.timeout(60000),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      const h = new URL(url).host;
      if (res.status === 429 || res.status === 403 || res.status === 503) noteThrottle(h, cfg, res.status);
      else { const st = hs(h, cfg); st.done++; if (st.throttled === 0 && st.done % 200 === 0) st.strikes = 0; }
      return { status: res.status, buf, type: res.headers.get("content-type") || "" };
    } catch (e) {
      const msg = `${e?.message || e}${e?.cause ? " / " + (e.cause.code || e.cause.message || "") : ""}`;
      if (!TRANSIENT.test(msg) || attempt >= tries) {
        console.warn(`  ⚠ transport failure after ${attempt} attempt(s) on ${mask(url)}: ${msg}`);
        return { status: 0, buf: Buffer.alloc(0), type: "", transportError: msg };
      }
      const backoff = 2000 * attempt;
      console.warn(`  ⚠ transient ${msg} on ${mask(url)} — retry ${attempt}/${tries - 1} in ${backoff}ms`);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
}

// ---------- GATE 1: content assertion. HTTP 200 is NOT proof. ----------
// Normalises the HTML entities and dash variants publishers use when rendering
// an identifier, so a semantic gate can compare against the plain id.
// Maryland renders section 1-101 as "&sect;1&ndash;101."; WV renders U+00A7 literally.
function normForGate(buf) {
  return buf.subarray(0, Math.min(buf.length, 800000)).toString("utf8")
    .replace(/&sect;|&#167;|&#xA7;/gi, "\u00a7")
    .replace(/&ndash;|&mdash;|&#8211;|&#8212;|[\u2010-\u2015]/g, "-")
    .replace(/&nbsp;|&#160;/g, " ")
    .toLowerCase();
}
function normNeedle(x) {
  return String(x).replace(/[\u2010-\u2015]/g, "-").toLowerCase();
}
function assertRealContent(buf, type, ca, vars) {
  if (!ca) return { ok: false, why: "no content_assertion configured (mandatory)" };
  if (ca.min_bytes && buf.length < ca.min_bytes) return { ok: false, why: `too small ${buf.length}<${ca.min_bytes}` };
  if (ca.magic_bytes && !buf.subarray(0, 8).toString("latin1").startsWith(ca.magic_bytes))
    return { ok: false, why: `magic mismatch (got ${JSON.stringify(buf.subarray(0, 8).toString("latin1"))})` };
  if (ca.expected_content_type && type && !type.includes(ca.expected_content_type))
    return { ok: false, why: `content-type ${type} != ${ca.expected_content_type}` };
  if (ca.must_contain_any?.length) {
    const head = buf.subarray(0, Math.min(buf.length, 400000)).toString("latin1");
    if (!ca.must_contain_any.some((m) => head.includes(m)))
      return { ok: false, why: `no marker of ${JSON.stringify(ca.must_contain_any)}` };
  }
  // CASE FOLDING, and it is not cosmetic. West Virginia addresses a lettered
  // section as /1-2-2A/ in the URL but renders it lowercase in the body.
  // A case-SENSITIVE gate rejected 953 genuine sections in one run - 13% of
  // everything attempted - each logged as "listed in publisher index but no
  // casing/path variant resolved". Both sides are folded, so the comparison is
  // still an exact character match on an identifier, just not on its casing.
  // This does not weaken B1d: folding cannot make a shorter id match a longer one.
  // GATE 1b: SEMANTIC self-identification (checklist B1b / B1c / B1d / B1e).
  // HTTP 200 is not evidence of presence, and neither is byte length: WV serves
  // the CHAPTER page (200, ~37 KB) for a fabricated section AND echoes the
  // fabricated id straight into <title>, so a title check passes. The document
  // body must name the identifier its URL claims. Matched as an EXACT literal
  // (never a bare-number substring, B1d) after entity/dash normalisation, and
  // every branch runs it: template configured but vars missing is a hard
  // failure, never a silent skip (B1e).
  if (ca.must_contain_all_template?.length) {
    if (!vars) return { ok: false, why: "must_contain_all_template configured but no vars supplied to the gate" };
    const body = normForGate(buf);
    for (const tpl of ca.must_contain_all_template) {
      let needle;
      try { needle = normNeedle(render(tpl, vars)); }
      catch (e) { return { ok: false, why: `gate template unrenderable: ${e.message}` }; }
      if (!body.includes(needle))
        return { ok: false, why: `document does not name its own identifier (${JSON.stringify(needle)} absent)` };
    }
  }
  // ANY-of variant, for publishers that render the SAME identifier more than one
  // way. Observed on Maryland: 46 of the 47 Declaration of Rights sections render
  // "&sect;47.", but Article 48 renders "&sect;Article 48." - so an all-of gate
  // rejected a genuine document. Each alternative is still an exact literal, so
  // this widens the accepted RENDERINGS of the id, never the ids accepted.
  if (ca.must_contain_any_template?.length) {
    if (!vars) return { ok: false, why: "must_contain_any_template configured but no vars supplied to the gate" };
    const body = normForGate(buf);
    let hit = null;
    for (const tpl of ca.must_contain_any_template) {
      let needle;
      try { needle = normNeedle(render(tpl, vars)); }
      catch (e) { return { ok: false, why: `gate template unrenderable: ${e.message}` }; }
      if (body.includes(needle)) { hit = needle; break; }
    }
    if (!hit) return { ok: false, why: "document names its identifier in none of the accepted forms" };
  }
  return { ok: true };
}

// ---------- trap test: a fabricated path must NOT look like a real doc ----------
async function trapTest(cfg) {
  const t = cfg.trap_test;
  if (!t?.real || !t?.fake) return { ok: false, why: "trap_test.real and .fake required" };
  // trap URLs go through the same templating as document URLs, so secrets and
  // partition vars resolve. (Bug found 2026-08-05: an unrendered {API_KEY}
  // reached the API literally and returned 400, which the guard reported as a
  // source failure when it was ours.)
  // The trap must exercise the SAME gate the bulk run uses, on BOTH branches.
  if ((cfg.content_assertion?.must_contain_all_template?.length || cfg.content_assertion?.must_contain_any_template?.length) && (!t.vars || !t.fake_vars))
    return { ok: false, why: "a templated semantic gate requires trap_test.vars and trap_test.fake_vars so both trap branches run the full gate (checklist B1e)" };
  const realU = render(t.real, t.vars || {}), fakeU = render(t.fake, t.fake_vars || {});
  const r = await fetchDoc(realU, cfg);
  const f = await fetchDoc(fakeU, cfg);
  const rHash = createHash("sha256").update(r.buf).digest("hex");
  const fHash = createHash("sha256").update(f.buf).digest("hex");
  if (r.status !== 200) return { ok: false, why: `real returned ${r.status}` };
  const real = assertRealContent(r.buf, r.type, cfg.content_assertion, t.vars);
  if (!real.ok) return { ok: false, why: `real failed assertion: ${real.why}` };
  if (rHash === fHash) return { ok: false, why: "SHELL TRAP: real and fake byte-identical" };
  if (f.status === 200) {
    const fake = assertRealContent(f.buf, f.type, cfg.content_assertion, t.fake_vars);
    if (fake.ok) return { ok: false, why: "fake path passes content assertion — assertion too weak" };
  }
  return { ok: true, verifiedAt: new Date().toISOString(),
           evidence: { realStatus: r.status, realBytes: r.buf.length, realType: r.type,
                       realMagic: r.buf.subarray(0, 4).toString("latin1"),
                       fakeStatus: f.status, fakeBytes: f.buf.length },
           realBytes: r.buf.length, fakeStatus: f.status };
}

// ---------- URL templating ----------
function render(tpl, vars) {
  return tpl.replace(/\{(\w+)(?::0(\d)d)?\}/g, (_, k, pad) => {
    let v = vars[k] !== undefined ? vars[k] : SECRETS[k];
    if (v === undefined) throw new Error(`template var ${k} unset`);
    if (pad) v = String(v).padStart(Number(pad), "0");
    return String(v);
  });
}

// ---------- ARCHETYPE 1: numbered-sequence ----------
// ORDERING RULE (non-negotiable): authoritative inventory from the publisher's
// index FIRST; enumeration only where NO index exists. Blind enumeration uses
// a 404 as its stop condition, i.e. it treats 404 as evidence of absence — the
// exact anti-pattern that filename-case variance produces (a wrong-case probe
// 404s and the enumerator silently truncates the rest of the partition).
// With an index, a 404 is an ANOMALY TO RECORD, not a boundary to respect.
async function* numberedSequence(cfg) {
  const partitions = cfg.partitions ? expandPartitions(cfg.partitions) : [{}];
  const variants = cfg.case_variants?.length ? cfg.case_variants : [null];

  for (const part of partitions) {
    // --- preferred path: inventory derived from the publisher's own index ---
    let inventory = null;
    if (cfg.inventory?.source === "index") {
      const ids = new Set();
      const maxPages = cfg.inventory.max_pages ?? 1;
      // index_url may be a LIST of seeds. A single sub-index is only complete
      // for its own section: seeding NY court rules from /rules/trialcourts
      // alone yielded 22 of 112 real rules while reporting COMPLETE, because
      // completeness was measured against a partial index.
      const seeds = Array.isArray(cfg.inventory.index_url) ? cfg.inventory.index_url : [cfg.inventory.index_url];
      for (const seed of seeds) {
      let emptyPages = 0;
      for (let pg = cfg.inventory.first_page ?? 0; pg < (cfg.inventory.first_page ?? 0) + maxPages; pg++) {
        const idxUrl = render(seed, { ...part, page: pg });
        const res = await fetchDoc(idxUrl, cfg);
        if (res.status !== 200) { if (pg === (cfg.inventory.first_page ?? 0)) throw new Error(`inventory index ${mask(idxUrl)} -> ${res.status}`); break; }
        const re = new RegExp(cfg.inventory.extract, "gi");
        const before = ids.size;
        for (const m of res.buf.toString("utf8").matchAll(re)) if (m[1]) ids.add(m[1]);
        if (ids.size === before) { if (++emptyPages >= 2) break; } else emptyPages = 0;
      }
      }
      if (!ids.size) throw new Error(`inventory extract matched nothing — selector wrong? (labels vs hrefs?)`);
      inventory = [...ids];
      console.log(`  inventory: ${inventory.length} ids from publisher index`);
    }

    if (inventory) {
      // Index-derived inventory is a KNOWN list, so it can be fetched in
      // parallel. (Enumeration cannot: its stop condition depends on the
      // previous result. Index-first buys correctness AND throughput.)
      const conc = Math.max(1, cfg.rate?.concurrency ?? 1);
      for (let i = 0; i < inventory.length; i += conc) {
        const batch = inventory.slice(i, i + conc);
        const results = await Promise.all(batch.map(async (id) => {
          const vars = { ...part, n: id };
          const sid = render(cfg.stable_id, vars);
          if (RESUME && await alreadyStored(cfg, sid))
            return { resumed: true, stable_id: sid, vars, url: render(cfg.url_template, vars) };
          for (const cv of variants) {
            const tpl = cv ? cfg.url_template.replace("{prefix}", cv) : cfg.url_template;
            const url = render(tpl, vars);
            const res = await fetchDoc(url, cfg);
            if (res.status === 200 && assertRealContent(res.buf, res.type, cfg.content_assertion, vars).ok)
              return { url, ...res, vars, stable_id: render(cfg.stable_id, vars) };
          }
          return { anomaly: true, stable_id: render(cfg.stable_id, vars), vars,
                   why: "listed in publisher index but no casing/path variant resolved" };
        }));
        for (const r of results) yield r;
      }
      continue;
    }

    // --- fallback: enumeration. ONLY valid where no index exists. ---
    console.warn(`[${cfg.source_id}] NO INVENTORY INDEX — falling back to enumeration. ` +
      `404s will bound the run; a wrong URL convention can silently truncate. Prefer an index.`);
    const seq = cfg.sequence || {};
    const stopAfter = cfg.stop_condition?.consecutive_misses ?? 5;
    let misses = 0;
    for (let n = seq.start ?? 1; ; n += seq.step ?? 1) {
      if (misses >= stopAfter) break;
      const vars = { ...part, n };
      let hit = null;
      for (const cv of variants) {
        const tpl = cv ? cfg.url_template.replace("{prefix}", cv) : cfg.url_template;
        const url = render(tpl, vars);
        const res = await fetchDoc(url, cfg);
        if (res.status === 200 && assertRealContent(res.buf, res.type, cfg.content_assertion, vars).ok) {
          hit = { url, ...res, vars }; break;
        }
      }
      if (hit) { misses = 0; yield { ...hit, stable_id: render(cfg.stable_id, vars) }; }
      else misses++;
    }
  }
}

function expandPartitions(p) {
  const keys = Object.keys(p);
  let out = [{}];
  for (const k of keys) {
    const spec = p[k];
    const vals =
      spec.values ??
      Array.from(
        { length: (spec.to === "current" ? new Date().getUTCFullYear() : spec.to) - spec.from + 1 },
        (_, i) => spec.from + i
      );
    out = out.flatMap((base) => vals.map((v) => ({ ...base, [k]: v })));
  }
  return out;
}

// ---------- ARCHETYPE 2: nested-numeric-template ----------
async function* nestedNumeric(cfg) {
  const [l1, l2] = cfg.levels;
  let level1 = [];
  if (l1.source === "index") {
    const res = await fetchDoc(l1.index_url, cfg);
    const html = res.buf.toString("utf8");
    const re = new RegExp(l1.extract, "gi");
    const seen = new Set();
    for (const m of html.matchAll(re)) if (m[1]) seen.add(Number(m[1]));
    level1 = [...seen].sort((a, b) => a - b);
  } else level1 = expandPartitions({ [l1.name]: l1 }).map((o) => o[l1.name]);
  if (!level1.length) throw new Error("level-1 index yielded nothing — selector wrong?");
  const stopAfter = l2?.stop_condition?.consecutive_misses ?? 3;
  const conc = Math.max(1, cfg.rate?.concurrency ?? 1);
  for (const a of level1) {
    // level 2 from the publisher's per-level-1 index where available
    if (l2?.source === "index") {
      const idxUrl = render(l2.index_url, { [l1.name]: a });
      const res = await fetchDoc(idxUrl, cfg);
      if (res.status !== 200) { yield { anomaly: true, stable_id: `${l1.name}-${a}`, why: `level-2 index ${idxUrl} -> ${res.status}` }; continue; }
      const re2 = new RegExp(l2.extract, "gi");
      const items = [...new Set([...res.buf.toString("utf8").matchAll(re2)].map(m => m[1]).filter(Boolean))];
      if (!items.length) { yield { anomaly: true, stable_id: `${l1.name}-${a}`, why: `level-2 index matched nothing at ${idxUrl}` }; continue; }
      for (let i = 0; i < items.length; i += conc) {
        const results = await Promise.all(items.slice(i, i + conc).map(async (b) => {
          const vars = { [l1.name]: a, [l2.name]: b };
          const url = render(cfg.url_template, vars);
          const r = await fetchDoc(url, cfg);
          if (r.status === 200 && assertRealContent(r.buf, r.type, cfg.content_assertion, vars).ok)
            return { url, ...r, vars, stable_id: render(cfg.stable_id, vars) };
          return { anomaly: true, stable_id: render(cfg.stable_id, vars), why: `listed in level-2 index but ${r.status}` };
        }));
        for (const r of results) yield r;
      }
      continue;
    }
    // fallback: enumerate level 2
    let misses = 0;
    for (let b = 1; ; b++) {
      if (misses >= stopAfter) break;
      const vars = { [l1.name]: a, [l2.name]: b };
      const url = render(cfg.url_template, vars);
      const res = await fetchDoc(url, cfg);
      if (res.status === 200 && assertRealContent(res.buf, res.type, cfg.content_assertion, vars).ok) {
        misses = 0; yield { url, ...res, vars, stable_id: render(cfg.stable_id, vars) };
      } else misses++;
    }
  }
}

// ---------- ARCHETYPE 5: api-paginated ----------
// The API's own index IS the completeness oracle: assert retrieved == total.
function dig(o, p) { return p.split(".").reduce((a, k) => (a == null ? a : a[k]), o); }
async function* apiPaginated(cfg) {
  const pag = cfg.pagination || {};
  const limit = pag.limit ?? 100;
  const parts = cfg.partitions ? expandPartitions(cfg.partitions) : [{}];
  for (const part of parts) {
    let offset = pag.first_offset ?? 0, total = null, seen = 0;
    for (;;) {
      const url = render(cfg.index_endpoint, { ...part, limit, offset });
      const res = await fetchDoc(url, cfg);
      if (res.status !== 200) { yield { anomaly: true, stable_id: `${JSON.stringify(part)}@${offset}`, why: `index ${mask(url)} -> ${res.status}` }; break; }
      let json; try { json = JSON.parse(res.buf.toString("utf8")); } catch { yield { anomaly: true, stable_id: `@${offset}`, why: "index not JSON" }; break; }
      if (total === null) { total = Number(dig(json, pag.total_path ?? "result.total")) || null; if (total) console.log(`  API reports total=${total}`); }
      const items = dig(json, pag.items_path ?? "result.items") || [];
      if (!items.length) break;
      for (const it of items) {
        const id = cfg.item_id_path ? dig(it, cfg.item_id_path) : it;
        if (id == null) continue;
        const vars = { ...part, id, n: id };
        if (cfg.document_endpoint) {
          const durl = render(cfg.document_endpoint, vars);
          const d = await fetchDoc(durl, cfg);
          if (d.status === 200 && assertRealContent(d.buf, d.type, cfg.content_assertion, vars).ok)
            yield { url: mask(durl), ...d, vars, stable_id: render(cfg.stable_id, vars) };
          else yield { anomaly: true, stable_id: render(cfg.stable_id, vars), why: `document ${d.status}` };
        } else {
          const buf = Buffer.from(JSON.stringify(it));
          yield { url: mask(url), status: 200, buf, type: "application/json", vars, stable_id: render(cfg.stable_id, vars) };
        }
        seen++;
      }
      offset += limit;
      if (total && seen >= total) break;
      if (pag.max_pages && offset / limit >= pag.max_pages) break;
    }
    if (total && seen < total) console.warn(`  ⚠ retrieved ${seen} of API-reported ${total}`);
  }
}

const ARCHETYPES = { "numbered-sequence": numberedSequence, "nested-numeric-template": nestedNumeric, "api-paginated": apiPaginated };

// An id counts as already retrieved only if its staging directory holds at
// least one file. An empty directory is NOT a hit — that would let a half-
// written run mark itself complete, which is exactly the class of failure
// this whole checklist exists to catch.
async function alreadyStored(cfg, stableId) {
  const dir = path.join(OUT, `${process.env.CLOUDFLARE_R2_PREFIX || "getech-legal"}`,
    "authority-index", "us-state", cfg.source_id, stableId);
  try { return (await readdir(dir)).length > 0; } catch { return false; }
}

// ---------- storage: local staging (default). R2 only with explicit target+creds ----------
async function store(cfg, art, buf) {
  const sha = createHash("sha256").update(buf).digest("hex");
  const rev = createHash("sha256").update(`${cfg.source_id}\0${art.stable_id}\0${sha}`).digest("hex");
  const key = `${process.env.CLOUDFLARE_R2_PREFIX || "getech-legal"}/authority-index/us-state/${cfg.source_id}/${art.stable_id}/${rev}${cfg.file_ext || ""}`;
  if (DRY) return { key, sha, bytes: buf.length, stored: false };
  const dest = path.join(OUT, key);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  return { key, sha, bytes: buf.length, stored: true };
}

// ---------- main ----------
const cfg = JSON.parse(await readFile(args.config, "utf8"));
const logPath = path.join(OUT, "_logs", `${cfg.source_id}.jsonl`);
await mkdir(path.dirname(logPath), { recursive: true });
const log = async (o) => appendFile(logPath, JSON.stringify({ t: new Date().toISOString(), ...o }) + "\n");

console.log(`[${cfg.source_id}] archetype=${cfg.archetype} target=${DRY ? "dry-run" : OUT}`);

// GATE: trap test must pass before any bulk retrieval
const trap = await trapTest(cfg);
await log({ event: "trap_test", ...trap });
if (!trap.ok) {
  console.error(`[${cfg.source_id}] TRAP TEST FAILED: ${trap.why} — refusing to run.`);
  process.exit(1);
}
console.log(`[${cfg.source_id}] trap ok (real ${trap.realBytes}b, fake ${trap.fakeStatus})`);

const gen = ARCHETYPES[cfg.archetype];
if (!gen) { console.error(`unknown archetype ${cfg.archetype}`); process.exit(2); }

let n = 0, bytes = 0, resumed = 0;
const seenIds = [];
const idIndex = new Map();     // stable_id -> first url. COLLISION IS A FAILURE.
const collisions = [];
const anomalies = [];
for await (const art of gen(cfg)) {
  if (n >= LIMIT) break;
  if (art.anomaly) {
    anomalies.push({ stable_id: art.stable_id, why: art.why });
    await log({ event: "anomaly", stable_id: art.stable_id, why: art.why });
    console.warn(`  ⚠ anomaly ${art.stable_id}: ${art.why}`);
    continue;
  }
  // Stable-id collision must NEVER be silently swallowed (an ON CONFLICT DO
  // NOTHING makes a corpus look complete while documents are missing).
  // A publisher numbering conflict is an anomaly to record, not a number to assert.
  if (idIndex.has(art.stable_id)) {
    collisions.push({ stable_id: art.stable_id, first: idIndex.get(art.stable_id), second: art.url });
    await log({ event: "collision", stable_id: art.stable_id, first: idIndex.get(art.stable_id), second: art.url });
    console.error(`  ✗ STABLE-ID COLLISION ${art.stable_id}: ${idIndex.get(art.stable_id)} vs ${art.url}`);
    continue;
  }
  idIndex.set(art.stable_id, art.url);
  // A resumed id was retrieved and content-asserted by the earlier run that
  // wrote it. It counts toward completeness but adds no new bytes, and it is
  // logged distinctly so the run record never implies it was fetched now.
  if (art.resumed) {
    seenIds.push(art.stable_id);
    n++; resumed++;
    await log({ event: "resumed", stable_id: art.stable_id, url: art.url });
    if (n % 25 === 0) console.log(`  ${n} artifacts (${resumed} resumed), ${(bytes / 1e6).toFixed(1)} MB`);
    continue;
  }
  const rec = await store(cfg, art, art.buf);
  seenIds.push(art.stable_id);
  n++; bytes += rec.bytes;
  await log({ event: "artifact", stable_id: art.stable_id, url: art.url, ...rec });
  if (n % 25 === 0) console.log(`  ${n} artifacts, ${(bytes / 1e6).toFixed(1)} MB`);
}

// completeness: contiguity report (never a silent skip)
const nums = seenIds.map((s) => Number(String(s).match(/(\d+)(?!.*\d)/)?.[1])).filter(Number.isFinite);
const gaps = [];
if (nums.length) {
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  for (let i = sorted[0]; i <= sorted[sorted.length - 1]; i++) if (!sorted.includes(i)) gaps.push(i);
}
// Completeness means different things per inventory source, and conflating
// them is how a good run looks broken (or a bad run looks fine):
//  - index mode: complete IFF every id the publisher listed resolved, i.e.
//    anomalies == 0. Numeric "gaps" are the PUBLISHER's non-contiguous
//    numbering (Nevada has 166 with zero anomalies) and are informational.
//  - enumeration mode: there is no independent expectation, so contiguity is
//    the only (weak) signal available and gaps are genuinely suspicious.
// api-paginated is index-derived by construction: the API's own index is the
// completeness oracle, so it belongs in index mode alongside explicit indexes.
const indexMode = cfg.inventory?.source === "index"
  || cfg.levels?.[1]?.source === "index"
  || cfg.archetype === "api-paginated";
// A run stopped early by --limit has proven nothing about completeness.
const truncated = Number.isFinite(LIMIT) && n >= LIMIT;
const completeness = truncated
  ? "TRUNCATED-by-limit"
  : indexMode
    ? (anomalies.length === 0 ? "COMPLETE-vs-publisher-index" : "INCOMPLETE-vs-publisher-index")
    : "UNVERIFIED-no-index";
const summary = {
  source_id: cfg.source_id, corpus_type: cfg.corpus_type, jurisdiction: cfg.jurisdiction,
  completeness,
  artifacts: n, bytes, gaps: gaps.length, gap_sample: gaps.slice(0, 20),
  // Fetched now vs carried over from a previous run of the same source. Kept
  // separate so 'artifacts' is never read as 'requests made this run'.
  fetched_this_run: n - resumed, resumed_from_staging: resumed,
  verified_at: new Date().toISOString(),
  trap_evidence: trap.evidence || null,
  throughput: Object.fromEntries([...hostState].map(([h, st]) => [h, {
    completions: st.done, throttles: st.throttled,
    effective_per_sec: Number((st.done / Math.max(1, (Date.now() - st.t0) / 1000)).toFixed(3)),
    final_concurrency: st.conc }])),
  inventory_source: cfg.inventory?.source === "index" ? "index"
    : cfg.levels?.[1]?.source === "index" ? "index(2-level)"
    : cfg.levels?.[0]?.source === "index" ? "index(level-1 only, level-2 enumerated)"
    : cfg.archetype === "api-paginated" ? "api-index"
    : "enumeration",
  anomalies: anomalies.length, anomaly_sample: anomalies.slice(0, 10),
  collisions: collisions.length, collision_sample: collisions.slice(0, 10),
  automation_status: "candidate",   // NEVER self-declare 'cleared'
  coverage_state: n > 0 ? "INGESTED-STAGING" : "SOURCE-CANDIDATE",
};
await log({ event: "summary", ...summary });
console.log(JSON.stringify(summary, null, 2));
if (gaps.length) {
  if (indexMode) console.log(`ℹ ${gaps.length} numeric gaps — publisher numbering is non-contiguous. Not missing documents (anomalies=${anomalies.length}).`);
  else console.warn(`⚠ ${gaps.length} sequence gaps in ENUMERATION mode — cannot distinguish absence from wrong convention. Configure an index.`);
}
if (anomalies.length) console.warn(`⚠ ${anomalies.length} anomalies: listed by the publisher but unresolved. NOT absence.`);
if (collisions.length) { console.error(`✗ ${collisions.length} stable-id collisions — corpus would look complete while missing documents. FAILING.`); process.exitCode = 1; }

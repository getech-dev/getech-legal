// Verify stored embeddings against fresh embeddings of their own text.
//
// WHY THIS EXISTS. On 2026-08-07 a 2,046,009-row embedding run completed with
// zero errors, 100% coverage and a clean status file — and every vector was
// wrong. `todo.map(inputFor)` passed Array.map's INDEX into inputFor's
// `maxChars` parameter, so each row was truncated to its position in the batch;
// row 0 was embedded on its heading with an empty body. Nothing failed, because
// a truncated input is still a valid embedding. The only way to see it was to
// re-embed a stored row and compare.
//
// So: coverage is not correctness. A run that says 100% proves rows exist, not
// that they mean anything. Run this after any embedding run, on a sample large
// enough to be believed, BEFORE trusting the index or building on it.
//
// Exit code 1 on any mismatch, so it can gate a pipeline.
//
// Usage:
//   node verify-embeddings.mjs [--snapshot v2026.07] [--sample 2000] [--threshold 0.99]
import pg from "pg";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const SNAPSHOT = arg("snapshot", "v2026.07");
const SAMPLE = Number(arg("sample", 2000));
const THRESHOLD = Number(arg("threshold", 0.99));
const BATCH = 64;

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL") });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL") });
const KEY = required("OPENAI_API_KEY");
const MODEL = process.env.EMBED_MODEL || "text-embedding-3-small";
const DIMS = Number(process.env.EMBED_DIMS || 512);
const MAX_CHARS = Number(process.env.EMBED_MAX_CHARS || 24_000);
const SHRINK_STEPS = [MAX_CHARS, 12_000, 6_000, 3_000, 1_000];

// Must match the embedder's input builder exactly, or this verifies nothing.
function inputFor(row, maxChars = MAX_CHARS) {
  const head = [row.citation, row.section_title].filter(Boolean).join(" — ");
  const body = (row.text || "").slice(0, maxChars);
  return `${head}\n\n${body}`.trim() || row.act_id;
}

const cos = (a, b) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return d / (Math.sqrt(x) * Math.sqrt(y));
};

async function embed(inputs) {
  // Retries throttling, because verification is meant to run ALONGSIDE an
  // embedding job that is already saturating the account's tokens-per-minute
  // budget. Without this the verifier dies on the first 429 and you cannot
  // check a run while it is in progress — which is exactly when checking is
  // most useful. A quota failure is NOT retried: no amount of waiting adds
  // credit, and pretending otherwise is what turned a billing stop into a
  // two-hour phantom stall on 2026-08-07.
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input: inputs, dimensions: DIMS }),
      signal: AbortSignal.timeout(120_000),
    });
    if (r.ok) return (await r.json()).data.sort((a, b) => a.index - b.index).map((d) => d.embedding);

    const body = await r.text();
    if (/insufficient_quota|credit_balance_exhausted/i.test(body)) {
      throw new Error(`FATAL_QUOTA: ${body.slice(0, 160)}`);
    }
    if ((r.status === 429 || r.status >= 500) && attempt < 6) {
      const wait = Number(r.headers.get("retry-after")) * 1000 || 5000 * attempt;
      await new Promise((s) => setTimeout(s, wait));
      continue;
    }
    throw new Error(`embed HTTP ${r.status}: ${body.slice(0, 200)}`);
  }
}

// Match the production embedder's length fallback exactly. A character cap is
// not a token cap: citation-heavy sections can exceed 8192 tokens even at
// 24,000 characters. When one input makes a batch fail, production retries
// each row individually and halves only the rows that remain too long. The
// verifier must reproduce that behavior or it either aborts on a valid stored
// vector or compares that vector with a different input.
async function embedRows(rows) {
  try {
    return await embed(rows.map((row) => inputFor(row)));
  } catch (error) {
    if (!/maximum input length|Invalid .input/i.test(String(error))) throw error;
  }

  const vectors = [];
  for (const row of rows) {
    let vector;
    let lastError;
    for (const budget of SHRINK_STEPS) {
      try {
        [vector] = await embed([inputFor(row, budget)]);
        break;
      } catch (error) {
        lastError = error;
        if (!/maximum input length|Invalid .input/i.test(String(error))) throw error;
      }
    }
    if (!vector) throw lastError || new Error(`could not embed ${row.act_id}`);
    vectors.push(vector);
  }
  return vectors;
}

// Random sample, so a defect confined to one part of the corpus is still found.
const rows = (await src.query(
  `select act_id, citation, section_title, text
     from open_us_law_sections
    where snapshot_version = $1
    order by random() limit $2`, [SNAPSHOT, SAMPLE])).rows;

console.log(`verifying ${rows.length} sampled rows of ${SNAPSHOT} (threshold ${THRESHOLD})`);

let checked = 0, missing = 0;
const bad = [];
for (let i = 0; i < rows.length; i += BATCH) {
  const batch = rows.slice(i, i + BATCH);
  const fresh = await embedRows(batch);
  const stored = (await vec.query(
    `select act_id, embedding::text e from section_embeddings
      where snapshot_version = $1 and act_id = any($2)`,
    [SNAPSHOT, batch.map((r) => r.act_id)])).rows;
  const byId = new Map(stored.map((s) => [s.act_id, JSON.parse(s.e)]));

  batch.forEach((r, j) => {
    const s = byId.get(r.act_id);
    if (!s) { missing += 1; return; }
    checked += 1;
    const c = cos(fresh[j], s);
    if (c < THRESHOLD) bad.push({ act_id: r.act_id, cos: Number(c.toFixed(4)), batchIndex: j });
  });
  if ((i / BATCH) % 5 === 0) process.stdout.write(`  ${Math.min(i + BATCH, rows.length)}/${rows.length}\r`);
}

console.log(`\nchecked ${checked}  ·  missing from index ${missing}  ·  MISMATCHED ${bad.length}`);
if (bad.length) {
  console.log("worst offenders:");
  bad.sort((a, b) => a.cos - b.cos).slice(0, 10)
     .forEach((b) => console.log(`   ${b.act_id}  cos=${b.cos}  (batch index ${b.batchIndex})`));
  // A mismatch that tracks batch position is the map-index-into-parameter bug.
  const lowIdx = bad.filter((b) => b.batchIndex < 8).length;
  console.log(`\n${lowIdx} of ${bad.length} mismatches sit in the first 8 batch positions` +
              (lowIdx > bad.length / 2 ? " — that pattern means input truncation by batch index." : "."));
}

await src.end();
await vec.end();
process.exit(bad.length || missing ? 1 : 0);

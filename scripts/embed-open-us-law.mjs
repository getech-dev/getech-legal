// Embed the statutory corpus into the pgvector sidecar.
//
// Reads sections from the application database, embeds them with
// text-embedding-3-small at 512 dimensions, and writes vectors to the separate
// vector database. Resumable: it only embeds act_ids that are not already
// there, so a re-run after an interruption picks up where it stopped and a
// re-run after a new snapshot embeds only what changed.
//
// WHAT GETS EMBEDDED, and why it is not just the text. The citation and the
// heading go in front of the body. A user's question names the thing they want
// ("Texas security deposit refund"), and the heading is where that vocabulary
// actually lives — the body of § 92.103 says "landlord" and "dwelling", never
// "residential". Embedding heading and body together is what lets the semantic
// match find a section whose body shares no words with the question.
//
// COST, measured rather than guessed: 2.05M sections, ~1B tokens, about $20
// once at $0.02/1M. Against $10,000/year for the API this replaces.
import pg from "pg";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL"), application_name: "embedder-read" });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL"), application_name: "embedder-write" });
const apiKey = required("OPENAI_API_KEY");

const MODEL = process.env.EMBED_MODEL || "text-embedding-3-small";
const DIMS = Number(process.env.EMBED_DIMS || 512);
const BATCH = Number(process.env.EMBED_BATCH || 128);
const CONCURRENCY = Number(process.env.EMBED_CONCURRENCY || 4);
// Stop after this many rows and exit cleanly (0 = no cap). The corpus is
// resumable by act_id, so a capped pass is a checkpoint rather than a partial
// job: the supervisor can end a pass, look at the damage, and start the next
// one without losing position. Used to walk the 2M statute corpus in batches.
const MAX_ROWS = Number(process.env.EMBED_MAX_ROWS || 0);
const SNAPSHOT = process.env.SNAPSHOT_VERSION || "v2026.07";
// text-embedding-3-small accepts 8191 tokens. Four characters per token is the
// usual rough ratio for prose, and 30,000 characters was chosen on it.
//
// MEASURED WRONG 2026-08-06 on the scraped court-rules corpus: the API rejected
// inputs with "Invalid 'input[39]': maximum input length is 8192 tokens". Dense
// statutory text does NOT tokenise at 4 chars/token - section numbers, § signs,
// citations and sub-paragraph lettering all split into short tokens, so the real
// ratio is nearer 3. 24,000 characters is the same headroom against the true
// ratio that 30,000 was believed to give against the assumed one.
//
// The bound only truncates what is EMBEDDED. The full text is stored in
// open_us_law_sections and returned to the reader either way.
const MAX_CHARS = Number(process.env.EMBED_MAX_CHARS || 24_000);

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

// Only one embedder may spend against a snapshot at a time. `on conflict do
// nothing` protects the table from duplicate rows, but it does NOT protect the
// OpenAI account from duplicate requests: two processes can read the same
// missing act_ids, both pay to embed them, and only one insert wins. This
// happened on 2026-08-07 when legacy standalone workers remained alive beside
// the supervisor. A session advisory lock makes any extra process fail before
// its first API call. The dedicated client is intentionally held for the full
// process lifetime; returning it to the pool would release ownership semantics.
const lockClient = await vec.connect();
const lockName = `getech:embed-open-us-law:${SNAPSHOT}:${MODEL}:${DIMS}`;
const locked = (await lockClient.query(
  `select pg_try_advisory_lock(hashtext($1)) acquired`, [lockName])).rows[0].acquired;
if (!locked) {
  lockClient.release();
  await src.end();
  await vec.end();
  throw new Error(`another embedder already holds the singleton lock for ${SNAPSHOT} (${MODEL} @ ${DIMS}d)`);
}
log(`singleton lock acquired for ${SNAPSHOT} (${MODEL} @ ${DIMS}d)`);

function inputFor(row, maxChars = MAX_CHARS) {
  const head = [row.citation, row.section_title].filter(Boolean).join(" — ");
  const body = (row.text || "").slice(0, maxChars);
  return `${head}\n\n${body}`.trim() || row.act_id;
}

/**
 * Character budgets tried in order when a single row is rejected for length.
 *
 * No character bound predicts the token count reliably - a section that is
 * mostly citations and sub-paragraph lettering tokenises far worse than prose,
 * and 14 of the first 20,292 scraped sections still exceeded 8192 tokens at
 * 24,000 characters. Halving until it fits is the only thing that always
 * terminates, and the heading is always kept, so even the most truncated row
 * is still embedded on its citation and title - which is where a user's
 * vocabulary usually lives anyway.
 */
const SHRINK_STEPS = [MAX_CHARS, 12_000, 6_000, 3_000, 1_000];

async function embedBatch(inputs) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, input: inputs, dimensions: DIMS }),
        signal: AbortSignal.timeout(180_000),
      });
      // NOT every 429 is throttling. OpenAI returns 429 for an exhausted
      // credit balance too (`insufficient_quota` / `credit_balance_exhausted`),
      // and that never clears by waiting. Treating it as retryable on
      // 2026-08-07 turned a hard billing stop into a ~20s-per-row crawl that
      // looked like a hung process: low CPU, no sockets, no progress, no error.
      // Two hours were spent diagnosing a "stall" that was an unpaid invoice.
      if (res.status === 429) {
        const body = await res.text();
        if (/insufficient_quota|credit_balance_exhausted|billing/i.test(body)) {
          throw new Error(`FATAL_QUOTA: ${body.slice(0, 200)}`);
        }
        throw new Error("retryable HTTP 429");
      }
      if (res.status >= 500) throw new Error(`retryable HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = await res.json();
      // The API returns results in input order, but it also returns an explicit
      // index on each one. Sorting by it costs nothing and removes any question
      // about whether a vector was filed against the wrong section - which is a
      // failure that would be silent, and would surface only as bad answers.
      return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    } catch (error) {
      // A quota failure is the same on every attempt and on every row, so
      // retrying it only hides it. Surface it immediately.
      if (String(error).includes("FATAL_QUOTA")) throw error;
      if (attempt === 5) throw error;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

const already = Number((await vec.query(
  `select count(*)::bigint n from section_embeddings where snapshot_version = $1`, [SNAPSHOT])).rows[0].n);
const total = Number((await src.query(
  `select count(*)::bigint n from open_us_law_sections where snapshot_version = $1`, [SNAPSHOT])).rows[0].n);
log(`${MODEL} @ ${DIMS}d — ${already} already embedded of ${total} sections`);

let done = 0, failed = 0, tokensApprox = 0;
const started = Date.now();
let lastId = "";

async function nextChunk(size) {
  // Keyset pagination on act_id rather than OFFSET: at two million rows an
  // OFFSET scan re-reads everything it has already skipped on every page.
  // EMBED_ACT_ID_PREFIX scopes a run to a handful of sections so the pipeline
  // can be PROVEN on a small set before a full corpus is committed to it.
  // Added 2026-08-07 after a 2.05M-section run produced vectors that did not
  // match a fresh embedding of their own text — a defect a five-row check
  // before the run would have caught in a minute.
  const prefix = process.env.EMBED_ACT_ID_PREFIX || "";
  const params = [SNAPSHOT, lastId, size];
  let scope = "";
  if (prefix) { params.push(`${prefix}%`); scope = ` and act_id like $${params.length}`; }
  const { rows } = await src.query(
    `select act_id, citation, section_title, text, state, document_type, act_status
       from open_us_law_sections
      where snapshot_version = $1 and act_id > $2${scope}
      order by act_id
      limit $3`, params);
  if (rows.length) lastId = rows[rows.length - 1].act_id;
  return rows;
}

async function persist(rows, vectors) {
  const values = [];
  const params = [];
  rows.forEach((row, i) => {
    const o = i * 6;
    values.push(`($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6}::vector)`);
    params.push(SNAPSHOT, row.act_id, row.state, row.document_type, row.act_status, JSON.stringify(vectors[i]));
  });
  await vec.query(
    `insert into section_embeddings (snapshot_version, act_id, state, document_type, act_status, embedding)
     values ${values.join(",")}
     on conflict (snapshot_version, act_id) do nothing`, params);
}

// Which ids are already done, so a resume does not pay to embed them twice.
const seen = new Set((await vec.query(
  `select act_id from section_embeddings where snapshot_version = $1`, [SNAPSHOT])).rows.map((r) => r.act_id));

let exhausted = false;
async function worker() {
  while (!exhausted) {
    if (MAX_ROWS && done >= MAX_ROWS) { exhausted = true; return; }
    const rows = await nextChunk(BATCH);
    if (!rows.length) { exhausted = true; return; }
    const todo = rows.filter((r) => !seen.has(r.act_id));
    if (!todo.length) continue;
    try {
      // NOT `todo.map(inputFor)`. Array.map passes (element, index, array), so
      // the index would bind to inputFor's second parameter, `maxChars` — and
      // every row would be truncated to its own position in the batch. Row 0
      // gets slice(0,0), an EMPTY body, embedded on its heading alone.
      //
      // This was live on 2026-08-07 and silently invalidated a 2,046,009-row
      // run: the vectors were well-formed and unit-normalised, so nothing
      // failed, and only comparing a stored vector against a fresh embedding of
      // its own text revealed it (cosine 0.52-0.96 where it must be ~1.0, the
      // similarity rising with batch position). The wrapper is deliberate — do
      // not "simplify" it back to a bare function reference.
      const inputs = todo.map((row) => inputFor(row));
      tokensApprox += inputs.reduce((a, s) => a + s.length / 4, 0);
      const vectors = await embedBatch(inputs);
      await persist(todo, vectors);
      todo.forEach((r) => seen.add(r.act_id));
      done += todo.length;
    } catch (error) {
      // A batch fails as a unit, but the cause is usually ONE row - an input
      // over the token limit returns a non-retryable 400 naming a single index
      // ("Invalid 'input[39]'"), and dropping the batch threw away 63 healthy
      // sections with it. Measured 2026-08-06: Florida lost 128 of 948 rows to
      // two such batches. So fall back to one row at a time and lose only the
      // row that is actually bad.
      log(`batch failed (${todo.length} rows), retrying individually: ${String(error).slice(0, 120)}`);
      for (const row of todo) {
        let placed = false;
        let lastError;
        for (const budget of SHRINK_STEPS) {
          try {
            const [vector] = await embedBatch([inputFor(row, budget)]);
            await persist([row], [vector]);
            seen.add(row.act_id);
            done += 1;
            placed = true;
            if (budget !== MAX_CHARS) log(`  row ${row.act_id} embedded truncated to ${budget} chars`);
            break;
          } catch (rowError) {
            lastError = rowError;
            // Only a length rejection is worth shrinking for. Anything else
            // (auth, quota, a genuine outage) will fail identically at every
            // budget, so retrying four more times just burns the rate limit.
            if (!/maximum input length|Invalid .input/i.test(String(rowError))) break;
          }
        }
        if (!placed) {
          failed += 1;
          log(`  row ${row.act_id} failed: ${String(lastError).slice(0, 140)}`);
        }
      }
    }
    if (done % (BATCH * 10) < BATCH) {
      const mins = (Date.now() - started) / 60000;
      const rate = done / Math.max(mins, 0.01);
      log(`${already + done}/${total} · ${rate.toFixed(0)}/min · eta ${((total - already - done) / Math.max(rate, 1)).toFixed(0)} min · ~$${(tokensApprox / 1e6 * 0.02).toFixed(2)} · failed ${failed}`);
    }
  }
}

// Workers share the keyset cursor, so each takes the next page rather than all
// racing over the same one.
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

log(JSON.stringify({
  completed: failed === 0, model: MODEL, dims: DIMS, snapshot: SNAPSHOT,
  embedded: done, alreadyPresent: already, failed,
  approxTokensM: +(tokensApprox / 1e6).toFixed(1),
  approxCostUsd: +(tokensApprox / 1e6 * 0.02).toFixed(2),
  minutes: +((Date.now() - started) / 60000).toFixed(1),
}));
await src.end();
await lockClient.query(`select pg_advisory_unlock(hashtext($1))`, [lockName]);
lockClient.release();
await vec.end();
if (failed) process.exitCode = 1;

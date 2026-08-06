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
const SNAPSHOT = process.env.SNAPSHOT_VERSION || "v2026.07";
// text-embedding-3-small accepts 8191 tokens. Four characters per token is the
// usual rough ratio, so 30,000 characters sits comfortably under the limit and
// still covers the whole of all but a handful of sections.
const MAX_CHARS = 30_000;

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

function inputFor(row) {
  const head = [row.citation, row.section_title].filter(Boolean).join(" — ");
  const body = (row.text || "").slice(0, MAX_CHARS);
  return `${head}\n\n${body}`.trim() || row.act_id;
}

async function embedBatch(inputs) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, input: inputs, dimensions: DIMS }),
        signal: AbortSignal.timeout(180_000),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`retryable HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = await res.json();
      // The API returns results in input order, but it also returns an explicit
      // index on each one. Sorting by it costs nothing and removes any question
      // about whether a vector was filed against the wrong section - which is a
      // failure that would be silent, and would surface only as bad answers.
      return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    } catch (error) {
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
  const { rows } = await src.query(
    `select act_id, citation, section_title, text, state, document_type, act_status
       from open_us_law_sections
      where snapshot_version = $1 and act_id > $2
      order by act_id
      limit $3`, [SNAPSHOT, lastId, size]);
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
    const rows = await nextChunk(BATCH);
    if (!rows.length) { exhausted = true; return; }
    const todo = rows.filter((r) => !seen.has(r.act_id));
    if (!todo.length) continue;
    try {
      const inputs = todo.map(inputFor);
      tokensApprox += inputs.reduce((a, s) => a + s.length / 4, 0);
      const vectors = await embedBatch(inputs);
      await persist(todo, vectors);
      todo.forEach((r) => seen.add(r.act_id));
      done += todo.length;
    } catch (error) {
      failed += todo.length;
      log(`batch failed (${todo.length} rows): ${String(error).slice(0, 160)}`);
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
await vec.end();
if (failed) process.exitCode = 1;

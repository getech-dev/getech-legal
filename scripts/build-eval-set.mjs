// Build a labelled retrieval eval set from the corpus itself.
//
// WHY BUILD ONE. Every retrieval decision so far — RRF weights, whether a
// reranker helps, whether chapter names matter — has been argued from one or
// two queries. That is not evidence, and on 2026-08-07 exactly that produced a
// confident recommendation to crawl 39 states for chapter names which later
// measurement showed would not have worked. A small labelled set turns those
// arguments into numbers.
//
// HOW THE GROUND TRUTH IS KNOWN. Each question is generated FROM a specific
// section, so the correct answer is that section by construction. Nothing is
// recalled from memory and nothing is asserted about the law.
//
// THE HARD PART, AND WHY THE PROMPT FIGHTS IT. A question generated from a
// section trivially retrieves that section if it reuses its distinctive words —
// the set would then measure nothing but keyword overlap. The generator is told
// to write as a lay client would, avoiding the section's own vocabulary and its
// citation. That produces the paraphrase gap this system actually fails on.
//
// Sections are sampled only from states whose embedding is COMPLETE, so the
// set is usable while the corpus is still being built.
import pg from "pg";
import { writeFileSync } from "node:fs";

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL") });
const KEY = required("OPENAI_API_KEY");
const MODEL = process.env.GEN_MODEL || "gpt-4.1-mini";
const OUT = process.env.EVAL_OUT || "/authority-store/eval-set.json";
const N = Number(process.env.EVAL_N || 40);
const STATES = (process.env.EVAL_STATES || "ca,fl,ga,il,mi,mn,md,ma,co,az").split(",");

// Substantive sections only. A one-line definition or a "Repealed" stub makes a
// question no one would ask, and inflates the score for free.
const rows = (await src.query(
  `select act_id, citation, section_title, state, text
     from open_us_law_sections
    where snapshot_version = 'v2026.07'
      and act_status = 'in_force'
      and state = any($1)
      and word_count between 120 and 900
      and section_title is not null
    order by random()
    limit $2`, [STATES, N])).rows;

console.log(`sampled ${rows.length} sections from ${STATES.join(",")}`);

async function questionFor(row) {
  const prompt =
`Here is a real statutory section.

CITATION: ${row.citation}
HEADING: ${row.section_title}
TEXT: ${(row.text || "").replace(/\s+/g, " ").slice(0, 1800)}

Write ONE question a non-lawyer client would ask their solicitor, whose answer is
governed by this section.

Rules:
- Describe the SITUATION in plain words. Do not cite, number, or name the statute.
- Avoid the section's own distinctive vocabulary — if it says "lessor", say
  "landlord"; if it says "conveyance", say "selling the house".
- 8 to 20 words. It must read like a real person's problem, not a summary.
- If the section is too procedural or trivial to produce a genuine client
  question, reply exactly: SKIP

Reply as JSON: {"question":"..."} or {"question":"SKIP"}`;

  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, temperature: 0,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    }),
  });
  if (!r.ok) {
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 8000)); return questionFor(row); }
    throw new Error(`gen ${r.status}: ${(await r.text()).slice(0, 160)}`);
  }
  const q = JSON.parse((await r.json()).choices[0].message.content)?.question;
  return q && q !== "SKIP" ? q : null;
}

const set = [];
for (const row of rows) {
  try {
    const question = await questionFor(row);
    if (!question) continue;
    set.push({
      question,
      expected_act_id: row.act_id,
      expected_citation: row.citation,
      state: row.state,
      heading: row.section_title,
    });
    process.stdout.write(`\r  built ${set.length}/${rows.length}`);
  } catch (e) {
    console.log(`\n  skip ${row.act_id}: ${String(e).slice(0, 90)}`);
  }
}

writeFileSync(OUT, JSON.stringify(set, null, 2));
console.log(`\nwrote ${set.length} labelled queries -> ${OUT}`);
console.log("\nsamples:");
set.slice(0, 4).forEach((s) => console.log(`  "${s.question}"\n     -> ${s.expected_citation} (${s.state})`));

await src.end();

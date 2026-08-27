// Durable read-through cache for fetched opinion text.
//
// CourtListener bills in requests, not bytes: 75 an hour on Tier 1, against
// roughly 37 for one complete research run. A large share of those are spent
// re-reading opinions the engine has already read — the four seeded Texas
// premises decisions are fetched again for every Texas premises question.
//
// The two existing caches cannot help with that. Both are in-process Maps:
// citation-graph's textCache lives for one graph expansion, evidence-cache for
// one request. Neither survives a restart, and neither is shared between the
// web container and the worker.
//
// Failing open is the rule here in both directions. A cache that cannot be
// read must not stop a fetch, and a cache that cannot be written must not fail
// the fetch that succeeded. Every error path returns as though the cache were
// simply empty.

import { database } from "@getech/database";

/** Opinion text already fetched, or undefined when it is not cached. */
export async function cachedOpinionText(
  provider: string,
  documentId: string,
): Promise<string | undefined> {
  if (!documentId || !process.env.DATABASE_URL) return undefined;
  try {
    const result = await database().query(
      `update provider_opinion_text
          set last_used_at = now(), use_count = use_count + 1
        where provider = $1 and document_id = $2
        returning text`,
      [provider, documentId],
    );
    const text = result.rows[0]?.text;
    return typeof text === "string" && text.length > 0 ? text : undefined;
  } catch {
    // A missing table, an unmigrated database, a closed pool: all mean "no
    // cache", never "no research".
    return undefined;
  }
}

/**
 * Remember fetched text. Ignores anything too short to be an opinion, so a
 * truncated or error response cannot poison later runs.
 */
export async function rememberOpinionText(
  provider: string,
  documentId: string,
  text: string,
): Promise<void> {
  if (!documentId || !process.env.DATABASE_URL) return;
  if (typeof text !== "string" || text.trim().length < 1_000) return;
  try {
    await database().query(
      `insert into provider_opinion_text (provider, document_id, text, char_length, use_count)
       values ($1, $2, $3, $4, 0)
       on conflict (provider, document_id) do update
         set text = excluded.text,
             char_length = excluded.char_length,
             fetched_at = now()`,
      [provider, documentId, text, text.length],
    );
  } catch {
    // The fetch already succeeded; the caller must not lose it over a cache write.
  }
}

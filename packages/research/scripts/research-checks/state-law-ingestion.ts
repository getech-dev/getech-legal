import assert from "node:assert/strict";
import {
  MAX_AUTHORITY_ARTIFACTS_PER_JOB,
  NewYorkOpenLegislationAdapter,
  WashingtonRcwAdapter,
  authorityObjectKey,
} from "../../src/state-law";

function mockFetch(body: string | null, status = 200, headers: Record<string, string> = {}): typeof fetch {
  return async () => new Response(body, { status, headers });
}

export async function run(): Promise<void> {
  const washington = new WashingtonRcwAdapter(mockFetch("<h1>RCW 1.08.080</h1>", 200, { etag: '"v1"', "content-type": "text/html" }));
  const [artifact] = washington.enumerate(["1.08.080", "1.08.080"]);
  assert(artifact, "Washington adapter should enumerate a bounded artifact");
  assert.equal(washington.enumerate(["1.08.080", "1.08.080"]).length, 1, "identifiers must be deduplicated");
  const downloaded = await washington.download(artifact);
  assert.equal(downloaded.status, "downloaded");
  if (downloaded.status === "downloaded") {
    assert.equal(downloaded.sha256.length, 64);
    const key = authorityObjectKey(downloaded);
    assert.match(key, /^getech-legal\/authority-index\/us-state\/us-wa-rcw\/rcw\/1\.08\.080\/[a-f0-9]{64}\.html$/);
    assert(!key.includes("client"), "public authority objects must not enter client folders");
  }

  const unchangedAdapter = new WashingtonRcwAdapter(mockFetch(null, 304, { etag: '"v1"' }));
  assert.equal((await unchangedAdapter.download(artifact, { etag: '"v1"' })).status, "unchanged");

  const ny = new NewYorkOpenLegislationAdapter("secret-key", mockFetch('{"success":true}', 200, { "content-type": "application/json" }));
  assert.equal(ny.enumerate(["GBS"])[0]?.sourceUrl.includes("secret-key"), false, "stored source URLs must never contain API keys");
  const failingNy = new NewYorkOpenLegislationAdapter("do-not-leak", async () => { throw new Error("network failed"); });
  const nyFailure = await failingNy.download(failingNy.enumerate(["GBS"])[0]!).catch((error: unknown) => String(error));
  assert(!String(nyFailure).includes("do-not-leak"), "network errors must redact the New York API key");
  assert.throws(() => ny.enumerate(["GBS/../../secret"]), /Invalid New York law ID/);
  assert.throws(
    () => washington.enumerate(Array.from({ length: MAX_AUTHORITY_ARTIFACTS_PER_JOB + 1 }, (_, index) => `1.08.${index + 1}`)),
    /limited to 25 artifacts/,
  );
}

import assert from "node:assert/strict";
import { extractOfficialText, fetchOfficialDocument, officialIdentityText, officialPublisher, officialSource, publicAddress, recoverPublicationSpan, type OfficialDocument, type OfficialIdentity } from "../../src/providers/official-us";

function pdfFixture(text: string): Buffer {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let data = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(data.length); data += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = data.length;
  data += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(data);
}

export async function run(): Promise<void> {
  const rulebook = 'Court rules contents. '.repeat(3000) + 'Rule 15. Amended pleadings. A party may amend only with leave unless an exception applies. ' + 'Court rules appendix. '.repeat(3000);
  assert.match(officialIdentityText('Delaware Court of Chancery Rule 15(a)', rulebook), /A party may amend only with leave unless an exception applies/);
  assert.ok(officialIdentityText('Delaware Court of Chancery Rule 15(a)', rulebook).length < 45_000);
  assert.equal(recoverPublicationSpan("The unremarka- ble rule applies.", "The unremarkable rule applies."), "The unremarka- ble rule applies.");
  assert.equal(recoverPublicationSpan("The rule does not apply.", "The rule does apply."), null);
  assert.equal(recoverPublicationSpan("The rule applies only if notice was served.", "The rule applies ... notice was served."), null);
  for (const url of ["http://www.txcourts.gov/rules", "https://www.txcourts.gov.attacker.test/rules", "https://attacker.test/?www.txcourts.gov", "https://user@www.txcourts.gov/rules", "https://www.txcourts.gov:444/rules", "https://www.txcourts.gov./rules", "https://127.0.0.1/rules", "https://[::1]/rules"]) assert.equal(officialPublisher(url), undefined, url);
  assert.equal(officialPublisher("https://www.txcourts.gov/rules")?.state, "Texas");
  for (const address of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::ffff:169.254.169.254", "fe80::1", "fc00::1", "192.0.2.1", "198.51.100.1", "203.0.113.1"]) assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress("8.8.8.8"), true);
  const text = "Rule 123. Fixture civil procedure. Effective September 1, 2026. " + "A party seeking relief must serve notice on every other party unless the court expressly orders otherwise. ".repeat(5);
  const doc: OfficialDocument = { url: "https://www.txcourts.gov/rules/fixture", text, retrievedAt: "2026-09-07T00:00:00Z", sha256: "a".repeat(64) };
  const identity: OfficialIdentity = { matches: true, primary: true, type: "regulation", title: "Rule 123", identityQuote: "Rule 123. Fixture civil procedure.", operativeQuote: "A party seeking relief must serve notice on every other party unless the court expressly orders otherwise.", versionQuote: "Effective September 1, 2026.", court: "", courtQuote: "" };
  assert.equal(officialSource("Texas Rule 123", doc, identity)?.provider, "officialus");
  assert.equal(officialSource("Texas Rule 124", doc, identity), null);
  assert.equal(officialSource("Texas Rule 124", { ...doc, text: doc.text + " Cross-reference: Rule 124." }, identity), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, identityQuote: "fabricated identity" }), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, operativeQuote: "invented operative text ".repeat(5) }), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, versionQuote: "Effective tomorrow" }), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, primary: false }), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, matches: false }), null);
  assert.equal(officialSource("Texas Rule 123", doc, { ...identity, type: "case" }), null);
  assert.match(officialSource("Texas Rule 123", doc, { ...identity, versionQuote: "" })!.meta!.at(-1)!.value, /not established/);
  assert.equal(await extractOfficialText(Buffer.from('<nav>ignore</nav><p>Rule &#49;23 &sect; 1</p><script>bad()</script>'), "text/html"), "Rule 123 § 1");
  await assert.rejects(extractOfficialText(Buffer.from("not pdf"), "application/pdf"), /unsupported/);
  const pdf = pdfFixture('Rule 123 requires written notice to each party before the hearing begins.');
  assert.match(await extractOfficialText(pdf, 'application/pdf'), /Rule 123 requires written notice/);
  await assert.rejects(extractOfficialText(pdfFixture(''), 'application/pdf'), /unusable-pdf/);
  await assert.rejects(extractOfficialText(pdf, 'application/pdf', AbortSignal.abort()), /pdf-aborted/);
  for (const location of ["https://127.0.0.1/", "https://example.com/", "http://www.txcourts.gov/", "https://www.supremecourt.gov/"]) {
    let requests = 0;
    await assert.rejects(fetchOfficialDocument(doc.url, undefined, async () => { requests++; return { status: 302, location, type: "", bytes: Buffer.alloc(0) }; }), /unsafe-redirect/);
    assert.equal(requests, 1);
  }
  await assert.rejects(fetchOfficialDocument(doc.url, undefined, async () => ({ status: 200, type: "text/html", bytes: Buffer.from("index only") })), /unusable/);
  const fetched = await fetchOfficialDocument(doc.url, undefined, async () => ({ status: 200, type: "text/html", bytes: Buffer.from(text) }));
  assert.equal(fetched.text, text.trim());
  assert.equal(fetched.sha256.length, 64);
  console.log("PASS official publisher, private-address, redirect, parsing, identity, qualifier and version-disclosure checks");
}

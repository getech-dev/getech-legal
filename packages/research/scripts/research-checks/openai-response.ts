import { interpretSynthesisPayload } from "../../src/engine";
import { group, invariant, invariantTrue } from "./harness";

export async function run(): Promise<void> {
  group("OpenAI synthesis failure states");

  const refusal = interpretSynthesisPayload({
    status: "completed",
    output: [{ content: [{ type: "refusal", refusal: "Cannot assist." }] }],
  });
  invariantTrue("a model refusal asserts nothing", refusal.insufficient && refusal.refused);
  invariant("a model refusal returns no findings", refusal.findings.length, 0);

  const truncated = interpretSynthesisPayload({
    status: "incomplete",
    incomplete_details: { reason: "max_output_tokens" },
    output: [{ content: [{ type: "output_text", text: '{"findings":[' }] }],
  });
  invariantTrue(
    "a truncated response is named as our output limit",
    truncated.insufficient &&
      !truncated.refused &&
      /output budget|cut off/i.test(truncated.insufficientReason ?? ""),
  );
  invariant("a truncated response asserts no partial findings", truncated.findings.length, 0);

  const unreadable = interpretSynthesisPayload({
    status: "completed",
    output: [{ content: [{ type: "output_text", text: "not json" }] }],
  });
  invariantTrue("unreadable synthesis asserts nothing", unreadable.insufficient);
  invariant("unreadable synthesis returns no findings", unreadable.findings.length, 0);
}

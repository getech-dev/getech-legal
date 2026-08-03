import { readJsonBody, RequestBodyError } from "../../src/request-body";
import { group, heading, invariant } from "./harness";

async function statusOf(request: Request, max: number): Promise<number | null> {
  try {
    await readJsonBody(request, max);
    return null;
  } catch (error) {
    return error instanceof RequestBodyError ? error.status : 500;
  }
}

export async function run(): Promise<void> {
  heading("Request bodies — reject abuse before parsing or spend");
  group("request-body");

  const valid = new Request("https://getech.test/api/research/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question: "What law applies?" }),
  });
  invariant(
    "a bounded JSON request is parsed",
    (await readJsonBody<{ question: string }>(valid, 1_024)).question,
    "What law applies?",
  );

  invariant(
    "a non-JSON content type is refused",
    await statusOf(
      new Request("https://getech.test", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "{}",
      }),
      1_024,
    ),
    415,
  );
  invariant(
    "a declared oversized body is refused",
    await statusOf(
      new Request("https://getech.test", {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "2048" },
        body: "{}",
      }),
      1_024,
    ),
    413,
  );
  invariant(
    "a chunked oversized body is refused while streaming",
    await statusOf(
      new Request("https://getech.test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: "x".repeat(2_000) }),
      }),
      1_024,
    ),
    413,
  );
  invariant(
    "malformed UTF-8 or JSON is refused",
    await statusOf(
      new Request("https://getech.test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
      1_024,
    ),
    400,
  );
}

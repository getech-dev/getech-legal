const decoder = new TextDecoder("utf-8", { fatal: true });

export class RequestBodyError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
    this.name = "RequestBodyError";
  }
}

/** Enforce the bound while bytes arrive, including for chunked requests. */
export async function readJsonBody<T>(request: Request, maxBytes: number): Promise<T> {
  const type = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    throw new RequestBodyError("The request must use application/json.", 415);
  }

  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const bytes = Number(declared);
    if (!Number.isSafeInteger(bytes) || bytes < 0) {
      throw new RequestBodyError("The request body length was invalid.", 400);
    }
    if (bytes > maxBytes) throw new RequestBodyError("The request body is too large.", 413);
  }

  if (!request.body) throw new RequestBodyError("The request body was empty.", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel();
        throw new RequestBodyError("The request body is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(decoder.decode(bytes)) as T;
  } catch {
    throw new RequestBodyError("The request body was not valid JSON.", 400);
  }
}

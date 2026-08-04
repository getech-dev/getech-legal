// Evidence retained between the survey and the brief.
//
// WHY. The interface asks a question in two steps: a free survey that shows what
// was found, then a paid brief written from it. Both steps used to POST the same
// question, and the route gathered evidence before it looked at whether this was
// the free step — so every question swept all seven repositories TWICE, including
// the full-document fetches. Roughly double the traffic to free government APIs
// that this engine depends on continuing to be welcome at, and whose throttling
// has already bitten this project once.
//
// THE DESIGN CONSTRAINT THAT SHAPES EVERYTHING HERE. The obvious fix — have the
// client send back the source ids it saw — is inadmissible. It would let a caller
// name the evidence set, and the closed universe is exactly the promise that the
// evidence set is whatever the repositories returned and nothing else. A caller
// who can nominate sources can nominate a source that says what they want.
//
// So the token is minted SERVER-SIDE and is opaque. It is a receipt, not an
// argument: the client can present it, and the only thing presenting it can do is
// retrieve evidence the server itself gathered, for the same question. It cannot
// add, remove, or alter a single source.
//
// SERVERLESS. This is in-process, so a brief that lands on a different instance
// finds no entry and re-runs the survey. That is a cache miss, not a fault: the
// answer is identical, it just costs what it used to. The saving is real in
// practice because the two requests are seconds apart and land on a warm
// instance, but it is a saving, not a guarantee — a durable version needs a
// shared store, and pretending otherwise would be the wrong kind of confident.

import { createHash, randomBytes } from "node:crypto";
import type { Jurisdiction, LegalSource, Retrieval, Sweep } from "./types";

/** Long enough to walk from the survey to the brief; short enough to stay fresh. */
const TTL_MS = 10 * 60 * 1_000;
/** A bound, so a busy hour cannot grow this without limit. */
const MAX_ENTRIES = 40;

type Entry = {
  /** Binds the receipt to its question — see `takeEvidence`. */
  fingerprint: string;
  storedAt: number;
  sweeps: Sweep[];
  sources: LegalSource[];
  retrieval: Retrieval;
};

const entries = new Map<string, Entry>();

/**
 * What this evidence is evidence OF.
 *
 * A token alone would be a bearer capability: present it with a different
 * question and you would get a brief about question B written from the evidence
 * for question A — every citation verifying perfectly, and the whole document
 * answering something nobody asked. The fingerprint makes that unreachable.
 */
export type EvidenceScope = {
  schemaVersion?: string;
  governingSystems?: readonly string[];
  forum?: string;
  namedAuthorities?: readonly string[];
  attachmentDigests?: readonly string[];
};

/**
 * IT COVERS THE PLAN, NOT JUST THE QUESTION. Retrieval is now a function of the
 * governing legal systems and the authorities the lawyer named, both of which
 * they can edit at the confirm step. Fingerprinting the question alone would let
 * a receipt minted for an England & Wales survey redeem against a Scottish one —
 * same words, same bucket, different law, and no citation check anywhere in the
 * pipeline would notice. Anything that changes what was retrieved has to change
 * what the receipt is a receipt for.
 */
function fingerprint(
  question: string,
  jurisdictions: Jurisdiction[],
  scope?: EvidenceScope,
): string {
  const list = (values: readonly string[] | undefined): string =>
    [...(values ?? [])].map((v) => v.trim().toLowerCase()).sort().join(",");
  return createHash("sha256")
    .update((scope?.schemaVersion ?? "").trim().toLowerCase())
    .update("\u0000")
    .update(list(scope?.namedAuthorities))
    .update("\u0000")
    .update(list(scope?.governingSystems))
    .update("\u0000")
    .update(list(scope?.attachmentDigests))
    .update("\u0000")
    .update((scope?.forum ?? "").trim().toLowerCase())
    .update("\u0000")
    .update(question.trim().toLowerCase())
    .update("\u0000")
    .update([...jurisdictions].sort().join(","))
    .digest("hex")
    .slice(0, 32);
}

/**
 * Drop what has expired, then trim to the bound.
 *
 * Called AFTER the insert, not before. Trimming first leaves room for exactly one
 * more entry, so the map settled at MAX_ENTRIES + 1 — a one-entry overshoot that
 * a check caught and that would otherwise have quietly made every stated bound in
 * this file off by one.
 */
function evict(now: number): void {
  for (const [token, entry] of entries) {
    if (now - entry.storedAt > TTL_MS) entries.delete(token);
  }
  // Oldest first. Map iteration is insertion order, which here is age order.
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** Keep a survey's evidence and return the receipt for it. */
export function keepEvidence(
  question: string,
  jurisdictions: Jurisdiction[],
  payload: { sweeps: Sweep[]; sources: LegalSource[]; retrieval: Retrieval },
  scope?: EvidenceScope,
): string {
  const now = Date.now();
  const token = randomBytes(16).toString("hex");
  entries.set(token, {
    fingerprint: fingerprint(question, jurisdictions, scope),
    storedAt: now,
    ...payload,
  });
  evict(now);
  return token;
}

/**
 * Redeem a receipt — once.
 *
 * Single use on purpose. A brief consumes its survey, so a token cannot be
 * replayed to write brief after brief off one retrieval while the paid-run
 * accounting in guard.ts believes each had its own.
 *
 * Returns null on anything unexpected: unknown token, expired entry, or a
 * question that does not match. Every null simply means the caller gathers
 * evidence again, so a miss is never a failure — only a cost.
 */
export function takeEvidence(
  token: unknown,
  question: string,
  jurisdictions: Jurisdiction[],
  scope?: EvidenceScope,
): { sweeps: Sweep[]; sources: LegalSource[]; retrieval: Retrieval } | null {
  if (typeof token !== "string" || token.length !== 32) return null;
  const entry = entries.get(token);
  if (!entry) return null;
  entries.delete(token);
  if (Date.now() - entry.storedAt > TTL_MS) return null;
  if (entry.fingerprint !== fingerprint(question, jurisdictions, scope)) return null;
  return { sweeps: entry.sweeps, sources: entry.sources, retrieval: entry.retrieval };
}

/** For checks and a health view. */
export function evidenceCacheState(): { entries: number; ttlMs: number; max: number } {
  return { entries: entries.size, ttlMs: TTL_MS, max: MAX_ENTRIES };
}

export function resetEvidenceCache(): void {
  entries.clear();
}

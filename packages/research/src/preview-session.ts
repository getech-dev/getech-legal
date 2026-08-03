import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const PREVIEW_COOKIE = "getech_research_preview";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

function accessCode(): string {
  return process.env.RESEARCH_DEMO_ACCESS_CODE?.trim() ?? "";
}

function sessionSecret(): string {
  return process.env.RESEARCH_SESSION_SECRET?.trim() ?? "";
}

export function previewGateEnabled(): boolean {
  return process.env.RESEARCH_PREVIEW_GATE_ENABLED === "true";
}

export function previewGateConfigured(): boolean {
  const code = accessCode();
  const secret = sessionSecret();
  return (
    !previewGateEnabled() ||
    (code.length >= 24 && secret.length >= 32 && !equal(code, secret))
  );
}

export function productionResearchMisconfigured(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    !previewGateEnabled() &&
    !process.env.RESEARCH_API_TOKEN
  );
}

function signature(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

function equal(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function validAccessCode(candidate: unknown): boolean {
  const expected = accessCode();
  return typeof candidate === "string" && expected.length > 0 && equal(candidate.trim(), expected);
}

export function createPreviewSession(now = Date.now()): string {
  if (!previewGateEnabled() || !previewGateConfigured()) {
    throw new Error("Research preview access is not configured correctly.");
  }
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(now / 1000) + SESSION_SECONDS }),
  ).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function validPreviewSession(value: string | undefined, now = Date.now()): boolean {
  if (!previewGateEnabled()) return !productionResearchMisconfigured();
  if (!previewGateConfigured()) return false;
  if (!value) return false;
  const [payload, presented, extra] = value.split(".");
  if (!payload || !presented || extra || !equal(presented, signature(payload))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof parsed.exp === "number" && parsed.exp > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

export const previewCookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_SECONDS,
  priority: "high" as const,
};

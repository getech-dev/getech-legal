import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export type AuthorityIndexDb = NeonQueryFunction<false, false>;

export function getAuthorityIndexDb(): AuthorityIndexDb {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured for the authority index.");
  return neon(url);
}

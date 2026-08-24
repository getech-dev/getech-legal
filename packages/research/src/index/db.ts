import { database } from "@getech/database";
import type { PoolClient, QueryResult } from "pg";

export type AuthorityIndexDb = <T = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T[]>;

export function compileAuthorityQuery(strings: readonly string[], valueCount: number): string {
  let text = strings[0] ?? "";
  for (let index = 0; index < valueCount; index += 1) {
    text += `$${index + 1}${strings[index + 1] ?? ""}`;
  }
  return text;
}

type Queryable = { query(text: string, values?: unknown[]): Promise<QueryResult> };

function adapter(queryable: Queryable): AuthorityIndexDb {
  return async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    const text = compileAuthorityQuery(strings, values.length);
    const result = await queryable.query(text, values);
    return result.rows as T[];
  };
}

export function getAuthorityIndexDb(): AuthorityIndexDb {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured for the authority index.");
  }
  // Keep the store's tagged-template API while using the same pg Pool as the
  // rest of the application. Coolify's DATABASE_URL is a normal PostgreSQL
  // connection string, not a Neon HTTP endpoint.
  return adapter(database());
}

export async function withAuthorityIndexTransaction<T>(
  work: (sql: AuthorityIndexDb) => Promise<T>,
): Promise<T> {
  const client: PoolClient = await database().connect();
  return executeAuthorityIndexTransaction(client, work);
}

export async function executeAuthorityIndexTransaction<T>(
  client: Queryable & { release(): void },
  work: (sql: AuthorityIndexDb) => Promise<T>,
): Promise<T> {
  try {
    await client.query("BEGIN");
    const value = await work(adapter(client));
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

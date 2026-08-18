import { Pool, type PoolConfig } from "pg";

let pool: Pool | undefined;

export function database(): Pool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");

  const config: PoolConfig = {
    connectionString,
    max: Number(process.env.DATABASE_POOL_SIZE ?? 5),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // A timed-out HTTP/retrieval task must not leave its PostgreSQL statement
    // scanning the multi-gigabyte statute corpus after the caller has moved on.
    // Server-side cancellation is required: a JavaScript Promise timeout alone
    // only abandons the result while PostgreSQL keeps consuming I/O.
    statement_timeout: Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS ?? 60_000),
    application_name: process.env.RENDER_SERVICE_NAME ?? "getech-legal"
  };
  pool = new Pool(config);
  return pool;
}

/**
 * The pgvector sidecar holding section embeddings — a SEPARATE database.
 *
 * pgvector is not available on the postgres:17-alpine image the application
 * database runs on, and swapping that image under a live database holding
 * client data to gain a search feature is a bad trade. So the vectors live in
 * their own container and the join is done in the provider: ids here, text
 * there. See packages/database/migrations/vectors_001_section_embeddings.sql.
 *
 * Returns undefined when VECTOR_DATABASE_URL is unset, which is the normal
 * state for any environment that has not been given the sidecar. Callers must
 * treat semantic search as an ENHANCEMENT and still work without it — an
 * environment with no vector database must degrade to lexical search, never
 * fail a query.
 */
let vectorPool: Pool | undefined;

export function vectorDatabase(): Pool | undefined {
  if (vectorPool) return vectorPool;
  const connectionString = process.env.VECTOR_DATABASE_URL;
  if (!connectionString) return undefined;

  vectorPool = new Pool({
    connectionString,
    // Deliberately smaller than the application pool. This is one extra query
    // on a search path, not a primary datastore, and the sidecar shares a
    // 2-core box with Postgres, the scrapers and the embedder.
    max: Number(process.env.VECTOR_POOL_SIZE ?? 3),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: Number(process.env.VECTOR_STATEMENT_TIMEOUT_MS ?? 60_000),
    application_name: `${process.env.RENDER_SERVICE_NAME ?? "getech-legal"}-vectors`
  });
  return vectorPool;
}

export async function closeDatabase(): Promise<void> {
  if (vectorPool) {
    await vectorPool.end();
    vectorPool = undefined;
  }
  if (!pool) return;
  await pool.end();
  pool = undefined;
}

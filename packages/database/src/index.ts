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
    application_name: process.env.RENDER_SERVICE_NAME ?? "getech-legal"
  };
  pool = new Pool(config);
  return pool;
}

export async function closeDatabase(): Promise<void> {
  if (!pool) return;
  await pool.end();
  pool = undefined;
}


import { readFile } from "node:fs/promises";
import pg from "pg";

const file = process.argv[2];
if (!file) throw new Error("SQL file path is required");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "manual-migration" });
try {
  await pool.query(await readFile(file, "utf8"));
  console.log(JSON.stringify({ applied: true, file }));
} finally {
  await pool.end();
}

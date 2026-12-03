import { Pool } from "pg";

type GlobalWithPool = typeof globalThis & {
  northstarPostgresPool?: Pool;
};

const globalWithPool = globalThis as GlobalWithPool;

export function getDatabasePool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (!globalWithPool.northstarPostgresPool) {
    const pool = new Pool({
      connectionString,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
      max: 10,
    });
    pool.on("error", (error) => {
      console.error("Unexpected idle PostgreSQL client error:", error.message);
    });
    globalWithPool.northstarPostgresPool = pool;
  }

  return globalWithPool.northstarPostgresPool;
}

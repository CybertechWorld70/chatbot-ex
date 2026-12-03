import { readdir, readFile } from "node:fs/promises";
import { Pool } from "pg";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not configured.");
}

const migrationsDirectory = new URL("../db/migrations/", import.meta.url);
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((file) => /^\d+_.+\.sql$/.test(file))
  .sort();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

try {
  for (const file of migrationFiles) {
    const sql = await readFile(new URL(file, migrationsDirectory), "utf8");
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const applied = await client.query(
        "SELECT version FROM schema_migrations WHERE version = $1",
        [file],
      );

      if (applied.rowCount === 0) {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (version) VALUES ($1)",
          [file],
        );
        console.log(`Applied database migration ${file}.`);
      } else {
        console.log(`Database migration ${file} is already applied.`);
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
} finally {
  await pool.end();
}

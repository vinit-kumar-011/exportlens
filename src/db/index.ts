import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * DATABASE_URL is required — there is intentionally no hardcoded fallback
 * connection string. Importing this module without it throws immediately
 * (fail fast) instead of silently connecting to a guessed local database.
 * Next.js loads `.env` automatically; CI/deployed environments must provide
 * the variable explicitly.
 */
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_URL environment variable is required. Copy .env.example to .env and set a PostgreSQL connection string.",
  );
}

// Pool: the UI issues parallel requests; a single Client serialises (and warns).
const pool = new Pool({ connectionString, max: 10 });
pool.on("error", (e) => console.error("DB pool error:", e.message));

export const db = drizzle(pool, { schema });
export { schema };

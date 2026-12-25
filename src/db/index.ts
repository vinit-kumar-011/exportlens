import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/app_db";

// Pool: the UI issues parallel requests; a single Client serialises (and warns).
const pool = new Pool({ connectionString, max: 10 });
pool.on("error", (e) => console.error("DB pool error:", e.message));

export const db = drizzle(pool, { schema });
export { schema };

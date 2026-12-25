import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit configuration. Credentials come from DATABASE_URL only
 * (set it in the environment or in .env, which drizzle-kit loads).
 * `npm run db:generate` does not need a live database;
 * `npm run db:migrate` / `db:push` do.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL || "",
  },
});

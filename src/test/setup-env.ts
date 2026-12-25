/**
 * Test environment bootstrap.
 *
 * Loads `.env` (when present) exactly as Next.js does for local development,
 * without overriding variables already set by the shell/CI. CI provides
 * DATABASE_URL + AUTH_SECRET directly, so this is a no-op there. Production
 * code itself never reads `.env` files — it requires real environment
 * variables and fails safely without them (see src/lib/auth-secret.ts).
 */
import { config } from "dotenv";

config({ quiet: true });

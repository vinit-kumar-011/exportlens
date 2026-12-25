/**
 * Single source of truth for the JWT signing secret.
 *
 * There is intentionally NO hardcoded fallback: if AUTH_SECRET is missing,
 * too short, or still a documented placeholder, signing/verification throws
 * a configuration error. Callers treat that as "deny" (readSessionToken
 * returns null) or surface a generic 500 (signSession during login) — the
 * app never silently signs with a known secret.
 */

const PLACEHOLDERS = new Set([
  "replace-with-a-long-random-string",
  "dev-secret-change-me",
  "your-auth-secret",
  "your-secret-key",
  "changeme",
  "secret",
]);

export const MIN_AUTH_SECRET_LENGTH = 32;

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

/** Returns the AUTH_SECRET bytes, or throws AuthConfigError when misconfigured. */
export function authSecretBytes(): Uint8Array {
  const s = process.env.AUTH_SECRET || "";
  const weak =
    s.length < MIN_AUTH_SECRET_LENGTH ||
    PLACEHOLDERS.has(s) ||
    s.startsWith("replace-with") ||
    /^your[-_]/i.test(s) ||
    s === "dev-secret-change-me";
  if (weak) {
    throw new AuthConfigError(
      "AUTH_SECRET is not configured securely: set a random value of at least " +
        `${MIN_AUTH_SECRET_LENGTH} characters (e.g. \`openssl rand -hex 32\`).`,
    );
  }
  return new TextEncoder().encode(s);
}

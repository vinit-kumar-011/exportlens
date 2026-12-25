import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, workspaces, type User, type Workspace } from "@/db/schema";
import { authSecretBytes } from "@/lib/auth-secret";

export const SESSION_COOKIE = "el_session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

function secret() {
  // Throws AuthConfigError when AUTH_SECRET is missing/weak — never falls back
  // to a hardcoded secret. readSessionToken catches it and denies access.
  return authSecretBytes();
}

export type SessionPayload = { userId: string; workspaceId: string; sessionVersion?: number };

export type VerifiedSession = { userId: string; workspaceId: string; sessionVersion: number };

export async function signSession(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
}

export async function readSessionToken(token: string): Promise<VerifiedSession | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.userId === "string" && typeof payload.workspaceId === "string") {
      const v = payload.sessionVersion;
      return {
        userId: payload.userId,
        workspaceId: payload.workspaceId,
        // Tokens issued before session-versioning existed have no claim;
        // treat them as version 0 (they stop working once the user logs out
        // or changes password, which bumps the epoch).
        sessionVersion: typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Revoke every outstanding session for a user by advancing their
 * session-version epoch. Stateless JWTs issued at earlier versions are
 * rejected by getCurrentAuth from this point on.
 */
export async function revokeUserSessions(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId));
}

export function sessionCookieOptions(req?: Request) {
  const host = req?.headers.get("host") || "";
  const proto = req?.headers.get("x-forwarded-proto") || "";
  const isLocal = /^(localhost|127\.|169\.254\.|\[::1\])/i.test(host);
  // Preview runs behind an https proxy (often inside a cross-site iframe):
  // mark Secure + SameSite=None + Partitioned (CHIPS) so the session survives there,
  // while plain localhost keeps a normal Lax cookie.
  const secure = proto.includes("https") || (!isLocal && host !== "");
  return {
    httpOnly: true,
    sameSite: (secure ? "none" : "lax") as "none" | "lax",
    secure,
    ...(secure ? { partitioned: true } : {}),
    path: "/",
    maxAge: MAX_AGE,
  } as const;
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export type AuthContext = { user: User; workspace: Workspace };

/** Extract a session token from a request: Authorization Bearer, then custom header, then cookie. */
export function tokenFromRequest(req?: Request | null): string | null {
  if (!req) return null;
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const custom = req.headers.get("x-session-token");
  if (custom && custom.trim()) return custom.trim();
  const cookie = req.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("=")) || null;
  }
  return null;
}

/**
 * Resolve the authenticated user/workspace for a request.
 * Pass `req` to accept Bearer tokens (needed where cookies are blocked,
 * e.g. third-party preview frames); falls back to the `cookies()` store.
 */
export async function getCurrentAuth(req?: Request | null): Promise<AuthContext | null> {
  let token: string | null = null;
  if (req) token = tokenFromRequest(req);
  if (!token) {
    try {
      const store = await cookies();
      token = store.get(SESSION_COOKIE)?.value || null;
    } catch {
      /* outside a request scope */
    }
  }
  if (!token) return null;
  const session = await readSessionToken(token);
  if (!session) return null;
  const [row] = await db
    .select({ u: users, w: workspaces })
    .from(users)
    .innerJoin(workspaces, eq(workspaces.ownerId, users.id))
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!row || row.w.id !== session.workspaceId) return null;
  // Revocation check: tokens minted before a logout/password-change bump
  // carry an older epoch and are rejected even though the JWT itself verifies.
  if ((row.u.sessionVersion ?? 0) !== session.sessionVersion) return null;
  return { user: row.u, workspace: row.w };
}

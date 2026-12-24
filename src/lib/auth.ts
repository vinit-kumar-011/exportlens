import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, workspaces } from "@/db/schema";

export const SESSION_COOKIE = "ebd_session";
const MAX_AGE = 60 * 60 * 24 * 7;

export type Auth = {
  userId: string;
  workspaceId: string;
  user: { id: string; name: string; email: string };
  workspace: typeof workspaces.$inferSelect;
};

function secret() {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return new TextEncoder().encode(s);
  if (process.env.NODE_ENV === "production") {
    console.warn("[auth] AUTH_SECRET is not set; using a derived fallback. Set AUTH_SECRET in production.");
  }
  return new TextEncoder().encode("dev-only-secret-" + (process.env.DATABASE_URL ?? "local"));
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export async function signSession(payload: { userId: string; workspaceId: string }) {
  return new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(secret());
}

export async function readSessionToken(token: string | undefined | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.userId !== "string" || typeof payload.workspaceId !== "string") return null;
    return { userId: payload.userId, workspaceId: payload.workspaceId };
  } catch {
    return null;
  }
}

export function sessionCookieOptions(req?: Request) {
  const secure = req ? req.headers.get("x-forwarded-proto") === "https" : false;
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: MAX_AGE };
}

/** Resolve the logged-in user + workspace from the session cookie (re-checked against the DB). */
export async function getCurrentAuth(): Promise<Auth | null> {
  const store = await cookies();
  const session = await readSessionToken(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const [row] = await db
    .select({ user: users, workspace: workspaces })
    .from(users)
    .innerJoin(workspaces, eq(workspaces.ownerId, users.id))
    .where(eq(users.id, session.userId))
    .limit(1);
  if (!row || row.workspace.id !== session.workspaceId) return null;
  return {
    userId: row.user.id,
    workspaceId: row.workspace.id,
    user: { id: row.user.id, name: row.user.name, email: row.user.email },
    workspace: row.workspace,
  };
}

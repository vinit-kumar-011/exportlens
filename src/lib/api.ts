import { z } from "zod";
import { NextRequest } from "next/server";
import { getCurrentAuth, type AuthContext } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "error",
    /** Optional machine-readable payload (e.g. send blockers) returned as error.details. */
    public details?: unknown,
  ) {
    super(message);
  }
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Invalid JSON body", "invalid_json");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new ApiError(400, first ? `${first.path.join(".")}: ${first.message}` : "Validation failed", "validation");
  }
  return parsed.data;
}

type Handler<C> = (ctx: { req: NextRequest; params: Record<string, string>; auth: AuthContext }) => Promise<unknown>;

/** Wraps a route handler with auth, JSON parsing and a consistent error contract. */
export function route<C = unknown>(
  handler: Handler<C>,
  opts: { public?: boolean } = {},
) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
    try {
      let auth: AuthContext | null = null;
      if (!opts.public) {
        auth = await getCurrentAuth(req);
        if (!auth) throw new ApiError(401, "Authentication required", "unauthorized");
      }
      const params = await ctx.params;
      const result = await handler({ req, params, auth: auth as AuthContext });
      if (result instanceof Response) return result; // handlers may return raw Responses (CSV, files)
      return Response.json({ data: result ?? { ok: true } });
    } catch (e) {
      if (e instanceof ApiError) {
        return Response.json(
          { error: { message: e.message, code: e.code, ...(e.details !== undefined ? { details: e.details } : {}) } },
          { status: e.status },
        );
      }
      // Zod failures from direct .parse() calls in routes are client errors, not 500s.
      if (e instanceof z.ZodError) {
        const first = e.issues[0];
        return Response.json(
          {
            error: {
              message: first ? `${first.path.join(".")}: ${first.message}` : "Validation failed",
              code: "validation",
            },
          },
          { status: 400 },
        );
      }
      // Duck-typed HTTP errors (e.g. rate limiter's 429) keep their contract
      // instead of collapsing into a generic 500.
      const duck = e as { status?: unknown; code?: unknown; message?: unknown } | null;
      if (duck && typeof duck.status === "number" && duck.status >= 400 && duck.status < 600 && typeof duck.code === "string") {
        return Response.json(
          { error: { message: String(duck.message || "Request failed"), code: duck.code } },
          { status: duck.status },
        );
      }
      console.error("API error:", e);
      return Response.json(
        { error: { message: "Internal server error", code: "internal" } },
        { status: 500 },
      );
    }
  };
}

/** Convenience wrapper for endpoints that skip auth (login, health, unsubscribe…). */
export function publicRoute<C = unknown>(handler: Handler<C>) {
  return route(handler, { public: true });
}

export { rateLimit };

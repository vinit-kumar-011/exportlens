import { ZodError, type ZodType } from "zod";
import { getCurrentAuth, type Auth } from "@/lib/auth";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "error",
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new ApiError(404, `${what} not found`, "not_found");

export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) {
    return Response.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return Response.json(
      {
        error: {
          code: "validation_error",
          message: e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
          details: e.issues,
        },
      },
      { status: 400 },
    );
  }
  console.error("[api] unhandled error", e);
  return Response.json({ error: { code: "internal_error", message: "Unexpected server error" } }, { status: 500 });
}

type Ctx<P> = { req: Request; params: P; auth: Auth };

/** Authenticated route wrapper: consistent `{data}` / `{error}` contract. */
export function route<P = Record<string, never>>(fn: (c: Ctx<P>) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      const auth = await getCurrentAuth();
      if (!auth) throw new ApiError(401, "Authentication required", "unauthorized");
      const params = ctx?.params ? await ctx.params : ({} as P);
      const out = await fn({ req, params, auth });
      if (out instanceof Response) return out;
      return Response.json({ data: out ?? null });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Public route wrapper (no session required). Use sparingly. */
export function publicRoute<P = Record<string, never>>(fn: (c: { req: Request; params: P }) => Promise<unknown>) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      const params = ctx?.params ? await ctx.params : ({} as P);
      const out = await fn({ req, params });
      if (out instanceof Response) return out;
      return Response.json({ data: out ?? null });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON", "invalid_json");
  }
  return schema.parse(json);
}

export function parseQuery<T>(req: Request, schema: ZodType<T>): T {
  const url = new URL(req.url);
  const obj: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    obj[k] = v;
  });
  return schema.parse(obj);
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

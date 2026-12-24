import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { productFiles } from "@/db/schema";
import { notFound, route } from "@/lib/api";
import { storage } from "@/lib/storage";

/** Authenticated, workspace-scoped file access. Files are never served statically. */
export const GET = route<{ id: string }>(async ({ auth, params }) => {
  const [f] = await db.select().from(productFiles).where(and(eq(productFiles.id, params.id), eq(productFiles.workspaceId, auth.workspaceId)));
  if (!f) throw notFound("File");
  const data = await storage.get(f.storageKey).catch(() => null);
  if (!data) throw notFound("File content");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": f.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(f.filename)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      ...(f.mimeType.startsWith("image/") ? { "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" } : {}),
    },
  });
});

export const DELETE = route<{ id: string }>(async ({ auth, params }) => {
  const [f] = await db.delete(productFiles).where(and(eq(productFiles.id, params.id), eq(productFiles.workspaceId, auth.workspaceId))).returning();
  if (!f) throw notFound("File");
  await storage.remove(f.storageKey);
  return { ok: true };
});

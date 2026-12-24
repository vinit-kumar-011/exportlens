import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { products, productFiles } from "@/db/schema";
import { ApiError, notFound, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { rateLimit } from "@/lib/rate-limit";
import { safeFilename, storage, validateUpload } from "@/lib/storage";

export const POST = route<{ id: string }>(async ({ req, auth, params }) => {
  rateLimit(`upload:${auth.workspaceId}`, 30, 60_000);
  const [p] = await db.select().from(products).where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspaceId)));
  if (!p) throw notFound("Product");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind");
  if (!(file instanceof File)) throw new ApiError(400, "A file is required", "invalid_file");
  if (kind !== "catalogue_pdf" && kind !== "image") throw new ApiError(400, "kind must be catalogue_pdf or image", "invalid_file");
  const buf = Buffer.from(await file.arrayBuffer());
  const { mimeType } = validateUpload(kind, buf);
  const storageKey = await storage.put(auth.workspaceId, buf);
  const [row] = await db.insert(productFiles).values({ workspaceId: auth.workspaceId, productId: p.id, kind, filename: safeFilename(file.name), mimeType, size: buf.length, storageKey }).returning();
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "product", "file_uploaded", `Uploaded ${kind === "catalogue_pdf" ? "catalogue PDF" : "image"} "${row.filename}" for ${p.name}`);
  return { id: row.id, filename: row.filename, kind: row.kind, size: row.size };
});

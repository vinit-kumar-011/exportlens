import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { products, productFiles } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { deleteFile, storeFile, MAX_FILE_SIZE } from "@/lib/storage";
import { logActivity } from "@/lib/activity";

/** POST /api/products/[id]/files — multipart upload of a catalogue PDF or product image. */
export const POST = route(async ({ req, params, auth }) => {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!product) throw new ApiError(404, "Product not found", "not_found");

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "No file provided", "validation");
  if (file.size > MAX_FILE_SIZE) throw new ApiError(413, "File exceeds 15 MB limit", "too_large");

  const bytes = Buffer.from(await file.arrayBuffer());
  let stored;
  try {
    stored = await storeFile(auth.workspace.id, file.name, file.type, bytes);
  } catch (e) {
    throw new ApiError(400, (e as Error).message, "invalid_file");
  }

  const kind = file.type === "application/pdf" ? "pdf" : "image";
  let row;
  try {
    [row] = await db
      .insert(productFiles)
      .values({
        productId: product.id,
        filename: file.name.slice(0, 300),
        storedName: stored.storedName,
        mimeType: file.type,
        size: stored.size,
        kind,
      })
      .returning();
  } catch {
    // Bytes are already on disk but no DB row references them: remove the
    // stored file so a failed insert never leaves an orphan blob behind.
    await deleteFile(auth.workspace.id, stored.storedName).catch(() => {});
    throw new ApiError(500, "Could not save the uploaded file; it was discarded. Please retry.", "storage_failed");
  }
  // Activity logging is best-effort: the upload itself already succeeded.
  await logActivity(auth.workspace.id, "product.file", `Uploaded ${kind} "${row.filename}" to ${product.name}`).catch(() => {});
  return row;
});

export const GET = route(async ({ params, auth }) => {
  const rows = await db
    .select()
    .from(productFiles)
    .innerJoin(products, eq(products.id, productFiles.productId))
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)));
  return { items: rows.map((r) => r.product_files) };
});

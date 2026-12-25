import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { productFiles, products } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { readFile } from "@/lib/storage";

/** GET /api/files/[id] — authenticated preview/download of a stored catalogue file. */
export const GET = route(async ({ req, params, auth }) => {
  const [row] = await db
    .select({ file: productFiles, product: products })
    .from(productFiles)
    .innerJoin(products, eq(products.id, productFiles.productId))
    .where(and(eq(productFiles.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!row) throw new ApiError(404, "File not found", "not_found");

  let bytes: Buffer;
  try {
    bytes = await readFile(auth.workspace.id, row.file.storedName);
  } catch {
    throw new ApiError(404, "Stored file missing", "missing_file");
  }

  const url = new URL(req.url);
  const disposition = url.searchParams.get("download") ? "attachment" : "inline";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": row.file.mimeType,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `${disposition}; filename="${row.file.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=0, must-revalidate",
    },
  });
});

/** DELETE /api/files/[id] — remove an uploaded file. */
export const DELETE = route(async ({ params, auth }) => {
  const [row] = await db
    .select({ file: productFiles, product: products })
    .from(productFiles)
    .innerJoin(products, eq(products.id, productFiles.productId))
    .where(and(eq(productFiles.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!row) throw new ApiError(404, "File not found", "not_found");
  await db.delete(productFiles).where(eq(productFiles.id, row.file.id));
  const { deleteFile } = await import("@/lib/storage");
  await deleteFile(auth.workspace.id, row.file.storedName).catch(() => {});
  return { deleted: true };
});

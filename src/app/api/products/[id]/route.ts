import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { products, productFiles } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { deleteFile } from "@/lib/storage";

export const GET = route(async ({ params, auth }) => {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!product) throw new ApiError(404, "Product not found", "not_found");
  const files = await db.select().from(productFiles).where(eq(productFiles.productId, product.id));
  return { product, files };
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(300).optional(),
  category: z.string().max(200).optional(),
  description: z.string().max(5000).optional(),
  hsCode: z.string().max(30).optional(),
  exportPrice: z.string().max(50).optional(),
  moq: z.string().max(100).optional(),
  specifications: z.string().max(5000).optional(),
  websiteUrl: z.string().max(500).optional(),
});

export const PUT = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, updateSchema);
  const [row] = await db
    .update(products)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .returning();
  if (!row) throw new ApiError(404, "Product not found", "not_found");
  return row;
});

export const DELETE = route(async ({ params, auth }) => {
  const files = await db
    .select()
    .from(productFiles)
    .innerJoin(products, eq(products.id, productFiles.productId))
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)));
  const [row] = await db
    .delete(products)
    .where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspace.id)))
    .returning({ id: products.id });
  if (!row) throw new ApiError(404, "Product not found", "not_found");
  for (const f of files) {
    await deleteFile(auth.workspace.id, f.product_files.storedName).catch(() => {});
  }
  return { deleted: true };
});

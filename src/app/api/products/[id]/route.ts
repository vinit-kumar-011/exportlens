import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { products, productFiles } from "@/db/schema";
import { notFound, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { storage } from "@/lib/storage";
import { productSchema } from "@/lib/product-schema";

export const PATCH = route<{ id: string }>(async ({ req, auth, params }) => {
  const i = await parseBody(req, productSchema.partial());
  const [p] = await db.update(products).set({ ...i, updatedAt: new Date() }).where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspaceId))).returning();
  if (!p) throw notFound("Product");
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "product", "updated", `Product updated: ${p.name}`);
  return p;
});

export const DELETE = route<{ id: string }>(async ({ auth, params }) => {
  const where = and(eq(productFiles.productId, params.id), eq(productFiles.workspaceId, auth.workspaceId));
  const files = await db.select().from(productFiles).where(where);
  const [p] = await db.delete(products).where(and(eq(products.id, params.id), eq(products.workspaceId, auth.workspaceId))).returning();
  if (!p) throw notFound("Product");
  await Promise.all(files.map((f) => storage.remove(f.storageKey)));
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "product", "deleted", `Product deleted: ${p.name}`);
  return { ok: true };
});

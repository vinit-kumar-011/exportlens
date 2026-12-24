import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, productFiles, leadProducts } from "@/db/schema";
import { parseBody, route } from "@/lib/api";
import { productSchema } from "@/lib/product-schema";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ auth }) => {
  const ps = await db.select().from(products).where(eq(products.workspaceId, auth.workspaceId)).orderBy(desc(products.createdAt));
  const files = await db.select({ id: productFiles.id, productId: productFiles.productId, kind: productFiles.kind, filename: productFiles.filename, size: productFiles.size, mimeType: productFiles.mimeType, createdAt: productFiles.createdAt })
    .from(productFiles).where(eq(productFiles.workspaceId, auth.workspaceId));
  const counts = await db.select({ productId: leadProducts.productId, c: sql<number>`count(*)::int` }).from(leadProducts).innerJoin(products, eq(products.id, leadProducts.productId)).where(eq(products.workspaceId, auth.workspaceId)).groupBy(leadProducts.productId);
  return ps.map((p) => ({ ...p, files: files.filter((f) => f.productId === p.id), leadCount: counts.find((c) => c.productId === p.id)?.c ?? 0 }));
});

export const POST = route(async ({ req, auth }) => {
  const i = await parseBody(req, productSchema);
  const [p] = await db.insert(products).values({ ...i, workspaceId: auth.workspaceId }).returning();
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "product", "created", `Product added: ${p.name}`);
  return p;
});

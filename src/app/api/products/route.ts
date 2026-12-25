import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { products, productFiles } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ auth }) => {
  const items = await db
    .select()
    .from(products)
    .where(eq(products.workspaceId, auth.workspace.id))
    .orderBy(sql`${products.createdAt} DESC`);

  const files = await db
    .select()
    .from(productFiles)
    .innerJoin(products, eq(products.id, productFiles.productId))
    .where(eq(products.workspaceId, auth.workspace.id));

  return {
    items: items.map((p) => ({
      ...p,
      files: files.filter((f) => f.product_files.productId === p.id).map((f) => f.product_files),
    })),
  };
});

const productSchema = z.object({
  name: z.string().trim().min(1).max(300),
  category: z.string().max(200).optional().or(z.literal("")),
  description: z.string().max(5000).optional().or(z.literal("")),
  hsCode: z.string().max(30).optional().or(z.literal("")),
  exportPrice: z.string().max(50).optional().or(z.literal("")),
  moq: z.string().max(100).optional().or(z.literal("")),
  specifications: z.string().max(5000).optional().or(z.literal("")),
  websiteUrl: z.string().max(500).optional().or(z.literal("")),
});

export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, productSchema);
  const [row] = await db
    .insert(products)
    .values({
      workspaceId: auth.workspace.id,
      name: input.name,
      category: input.category || null,
      description: input.description || null,
      hsCode: input.hsCode || null,
      exportPrice: input.exportPrice || null,
      moq: input.moq || null,
      specifications: input.specifications || null,
      websiteUrl: input.websiteUrl || null,
    })
    .returning();
  await logActivity(auth.workspace.id, "product.created", `Product added: ${row.name}`, {}, undefined);
  return row;
});

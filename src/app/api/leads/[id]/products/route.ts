import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, products, leadProducts } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

const schema = z.object({
  productId: z.string().uuid(),
  associate: z.boolean().default(true),
});

/** POST /api/leads/[id]/products — associate/disassociate a product with a lead. */
export const POST = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, schema);

  const [lead] = await db
    .select({ id: leads.id, companyName: leads.companyName })
    .from(leads)
    .where(and(eq(leads.id, params.id), eq(leads.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!lead) throw new ApiError(404, "Lead not found", "not_found");

  const [product] = await db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!product) throw new ApiError(404, "Product not found", "not_found");

  if (input.associate) {
    await db.insert(leadProducts).values({ leadId: lead.id, productId: product.id }).onConflictDoNothing();
    await logActivity(auth.workspace.id, "lead.associate", `Associated "${product.name}" with ${lead.companyName || lead.id}`, {}, lead.id);
  } else {
    await db
      .delete(leadProducts)
      .where(and(eq(leadProducts.leadId, lead.id), eq(leadProducts.productId, product.id)));
  }
  return { ok: true, associated: input.associate };
});

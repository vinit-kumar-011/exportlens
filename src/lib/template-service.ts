import { DEFAULT_TEMPLATES } from "@/lib/templates";
import { db } from "@/db";
import { emailTemplates } from "@/db/schema";
import { eq } from "drizzle-orm";

/** Create the default outreach templates exactly once per workspace. */
export async function ensureDefaultTemplates(workspaceId: string) {
  const [existing] = await db
    .select({ id: emailTemplates.id })
    .from(emailTemplates)
    .where(eq(emailTemplates.workspaceId, workspaceId))
    .limit(1);
  if (existing) return;
  await db.insert(emailTemplates).values(
    DEFAULT_TEMPLATES.map((t, i) => ({
      workspaceId,
      name: t.name,
      subject: t.subject,
      body: t.body,
      isDefault: i === 0,
    })),
  );
}

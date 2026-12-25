import { describe, it, expect, afterAll, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { promises as fs } from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { signSession } from "@/lib/auth";
import { products, productFiles } from "@/db/schema";
import { POST } from "@/app/api/products/[id]/files/route";

// next/headers cookies() needs a Next request store (absent under Vitest);
// auth rides on the Authorization header in this test.
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));

/**
 * Stage I regression: if the product_files insert fails AFTER the bytes were
 * written to disk, the stored blob must be removed — otherwise failed uploads
 * leak orphan files that no DB row references.
 *
 * Determinism: a test transaction takes SELECT ... FOR UPDATE on the product
 * row. The upload handler's insert then blocks on the FK lock AFTER storeFile
 * has written the blob (we poll the storage dir to observe exactly that
 * state). Deleting the product inside the locked transaction and committing
 * makes the blocked insert fail with an FK violation — the cleanup branch.
 */
let userId = "";
const runId = Math.random().toString(36).slice(2, 8);
const mine: string[] = []; // workspace ids whose storage dirs we created

function storageDirFor(workspaceId: string): string {
  const root = process.env.STORAGE_DIR || "./storage";
  const base = path.isAbsolute(root) ? root : path.join(process.cwd(), root);
  return path.join(base, workspaceId);
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

async function makeWorkspaceProduct() {
  const u = await db.insert(schema.users)
    .values({ email: `upload-test-${runId}-${crypto.randomUUID()}@example.com`, name: "Upload Tester", passwordHash: "x" })
    .returning();
  const w = await db.insert(schema.workspaces)
    .values({ ownerId: u[0].id, name: `Upload WS ${runId}` })
    .returning();
  mine.push(w[0].id);
  const [p] = await db.insert(schema.products)
    .values({ workspaceId: w[0].id, name: "Upload Product", category: "Test" })
    .returning();
  return { user: u[0], workspace: w[0], product: p };
}

function uploadRequest(productId: string, token: string): NextRequest {
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(2_000_000, 65)]);
  const form = new FormData();
  form.append("file", new File([new Uint8Array(pdf)], "catalogue.pdf", { type: "application/pdf" }));
  return new NextRequest(`http://test/api/products/${productId}/files`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
}

afterAll(async () => {
  for (const id of mine) {
    await fs.rm(storageDirFor(id), { recursive: true, force: true }).catch(() => {});
  }
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("catalogue upload storage consistency (Stage I)", () => {
  it("successful upload stores the blob and the DB row together", async () => {
    const { user, workspace, product } = await makeWorkspaceProduct();
    userId = user.id;
    const token = await signSession({ userId: user.id, workspaceId: workspace.id, sessionVersion: user.sessionVersion ?? 0 });
    const res = await POST(uploadRequest(product.id, token), { params: Promise.resolve({ id: product.id }) });
    expect(res.status).toBe(200);
    const files = await listFiles(storageDirFor(workspace.id));
    expect(files).toHaveLength(1);
    const rows = await db.select().from(productFiles).where(eq(productFiles.productId, product.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].storedName).toBe(files[0]);
  });

  it("failed insert after the blob write leaves no orphan file", async () => {
    const { user, workspace, product } = await makeWorkspaceProduct();
    const token = await signSession({ userId: user.id, workspaceId: workspace.id, sessionVersion: user.sessionVersion ?? 0 });

    let lockAcquired!: () => void;
    let releaseLock!: () => void;
    const acquired = new Promise<void>((r) => { lockAcquired = r; });
    const release = new Promise<void>((r) => { releaseLock = r; });

    // Hold FOR UPDATE on the product row, then delete+commit on release.
    const txPromise = db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM ${products} WHERE id = ${product.id} FOR UPDATE`);
      lockAcquired();
      await release;
      await tx.delete(products).where(eq(products.id, product.id));
    });
    await acquired;

    const postPromise = POST(uploadRequest(product.id, token), { params: Promise.resolve({ id: product.id }) });

    // Poll until the blob is on disk (handler is now blocked on the FK lock,
    // or about to be) — deterministic hand-off instead of sleeps-and-hope.
    const dir = storageDirFor(workspace.id);
    let written: string[] = [];
    for (let i = 0; i < 100 && written.length === 0; i++) {
      written = await listFiles(dir);
      if (written.length === 0) await new Promise((r) => setTimeout(r, 50));
    }
    expect(written.length).toBeGreaterThan(0);

    releaseLock();
    await txPromise;
    const res = await postPromise;
    expect(res.status).toBe(500);
    const body = await res.clone().json();
    expect(body?.error?.code).toBe("storage_failed");

    // The orphan blob must have been removed by the cleanup branch.
    expect(await listFiles(dir)).toEqual([]);
  });
});

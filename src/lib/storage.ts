import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";

/** Private local-disk storage for catalogue PDFs and images. */
const ROOT = process.env.STORAGE_DIR || "./storage";

function storageRoot() {
  return path.isAbsolute(ROOT) ? ROOT : path.join(process.cwd(), ROOT);
}

export async function ensureWorkspaceDir(workspaceId: string): Promise<string> {
  const dir = path.join(storageRoot(), workspaceId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export type StoredFile = { storedName: string; size: number };

const ALLOWED: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
};

export const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB

export async function storeFile(
  workspaceId: string,
  filename: string,
  mime: string,
  bytes: Buffer,
): Promise<StoredFile> {
  const ext = path.extname(filename).toLowerCase();
  const allowedExts = ALLOWED[mime];
  if (!allowedExts || !allowedExts.includes(ext)) {
    throw new Error(`File type not allowed: ${mime || "unknown"} (${ext || "no extension"})`);
  }
  if (bytes.length === 0) throw new Error("Empty file");
  if (bytes.length > MAX_FILE_SIZE) throw new Error("File exceeds 15 MB limit");
  // Magic-byte validation
  if (mime === "application/pdf" && !bytes.subarray(0, 5).toString("latin1").startsWith("%PDF")) {
    throw new Error("File does not look like a valid PDF");
  }
  if ((mime === "image/png" || mime === "image/jpeg" || mime === "image/webp") && bytes.length < 8) {
    throw new Error("Invalid image file");
  }
  const dir = await ensureWorkspaceDir(workspaceId);
  const storedName = `${crypto.randomBytes(16).toString("hex")}${ext}`;
  await fs.writeFile(path.join(dir, storedName), bytes);
  return { storedName, size: bytes.length };
}

export async function readFile(workspaceId: string, storedName: string): Promise<Buffer> {
  const dir = await ensureWorkspaceDir(workspaceId);
  const full = path.join(dir, path.basename(storedName)); // basename = traversal guard
  return fs.readFile(full);
}

export async function deleteFile(workspaceId: string, storedName: string): Promise<void> {
  const dir = await ensureWorkspaceDir(workspaceId);
  await fs.rm(path.join(dir, path.basename(storedName)), { force: true });
}

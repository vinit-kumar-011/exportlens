import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";

/**
 * Private local-disk storage for catalogue PDFs and images.
 *
 * LIMITATION: files live on this server's disk (STORAGE_DIR). That works for
 * single-instance deployments but does NOT survive ephemeral/serverless
 * filesystems or scale-out. All access goes through storeFile/readFile/
 * deleteFile, so a future S3/GCS-backed implementation can replace the
 * internals without touching callers. Uploads are validated by actual magic
 * bytes (not the client-claimed MIME type or filename extension).
 */
const ROOT = process.env.STORAGE_DIR || "./storage";

function storageRoot() {
  return path.isAbsolute(ROOT) ? ROOT : path.join(process.cwd(), ROOT);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function ensureWorkspaceDir(workspaceId: string): Promise<string> {
  // Workspace ids are UUIDs issued by the database; anything else (e.g. a
  // crafted "../" segment) is rejected before it can touch the filesystem.
  if (!UUID_RE.test(workspaceId)) throw new Error("Invalid workspace id");
  const dir = path.join(storageRoot(), workspaceId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** Detect the real format from magic bytes; null when unrecognized. */
export function detectFileKind(bytes: Buffer): "pdf" | "png" | "jpeg" | "webp" | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("latin1").startsWith("%PDF")) return "pdf";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("latin1") === "RIFF" &&
    bytes.subarray(8, 12).toString("latin1") === "WEBP"
  ) return "webp";
  return null;
}

const MIME_TO_KIND: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
};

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
  // Magic-byte validation: the actual bytes must match the claimed MIME type.
  // (The previous check accepted any image whose buffer was merely ≥8 bytes.)
  const detected = detectFileKind(bytes);
  if (!detected) throw new Error("File content is not a recognized PDF or image");
  if (detected !== MIME_TO_KIND[mime]) {
    throw new Error(`File content is ${detected.toUpperCase()}, not ${mime || "the declared type"}`);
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

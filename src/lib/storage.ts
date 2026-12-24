import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { ApiError } from "@/lib/api";

/** Storage adapter. Default: private local disk (never served statically; only via authenticated /api/files/:id). */
export interface StorageService {
  put(workspaceId: string, data: Buffer): Promise<string>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

const root = () => path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || "./storage");

export const localStorageService: StorageService = {
  async put(workspaceId, data) {
    const key = `${workspaceId}/${randomUUID()}`;
    const full = path.join(root(), key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data, { mode: 0o600 });
    return key;
  },
  async get(key) {
    const full = path.resolve(root(), key);
    if (!full.startsWith(root() + path.sep)) throw new ApiError(400, "Invalid storage key");
    return fs.readFile(/*turbopackIgnore: true*/ full);
  },
  async remove(key) {
    const full = path.resolve(root(), key);
    if (!full.startsWith(root() + path.sep)) return;
    await fs.unlink(full).catch(() => undefined);
  },
};

export const storage: StorageService = localStorageService;

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function sniff(buf: Buffer): "pdf" | "png" | "jpeg" | "webp" | null {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Validates upload by size and real file signature (not the client-supplied MIME type). */
export function validateUpload(kind: "catalogue_pdf" | "image", buf: Buffer): { mimeType: string } {
  if (buf.length === 0) throw new ApiError(400, "File is empty", "invalid_file");
  const type = sniff(buf);
  if (kind === "catalogue_pdf") {
    if (type !== "pdf") throw new ApiError(400, "Catalogue must be a valid PDF file", "invalid_file");
    if (buf.length > MAX_PDF_BYTES) throw new ApiError(400, "PDF exceeds the 15 MB limit", "file_too_large");
    return { mimeType: "application/pdf" };
  }
  if (type !== "png" && type !== "jpeg" && type !== "webp") throw new ApiError(400, "Images must be PNG, JPEG or WebP", "invalid_file");
  if (buf.length > MAX_IMAGE_BYTES) throw new ApiError(400, "Image exceeds the 5 MB limit", "file_too_large");
  return { mimeType: `image/${type}` };
}

export const safeFilename = (n: string) => n.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "file";

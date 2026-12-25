import { describe, it, expect, afterAll } from "vitest";
import { storeFile, readFile, deleteFile, detectFileKind } from "@/lib/storage";

/**
 * Upload validation regressions: real magic-byte checks per format (the old
 * image check accepted any ≥8-byte buffer), plus workspace path-traversal
 * rejection. Uses a throwaway UUID workspace under the configured STORAGE_DIR.
 */

const WS = "17c9f510-8b6e-4928-b008-1e07de9dc607";
const stored: string[] = [];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from("WEBP")]);
const PDF = Buffer.from("%PDF-1.7\nhello");

afterAll(async () => {
  for (const name of stored) await deleteFile(WS, name).catch(() => {});
});

describe("detectFileKind", () => {
  it("identifies each supported format from magic bytes", () => {
    expect(detectFileKind(PNG)).toBe("png");
    expect(detectFileKind(JPEG)).toBe("jpeg");
    expect(detectFileKind(WEBP)).toBe("webp");
    expect(detectFileKind(PDF)).toBe("pdf");
    expect(detectFileKind(Buffer.from("just some text........"))).toBeNull();
  });
});

describe("storeFile validation", () => {
  it("accepts genuine files and round-trips them", async () => {
    for (const [name, mime, bytes] of [
      ["catalogue.pdf", "application/pdf", PDF],
      ["photo.png", "image/png", PNG],
      ["photo.jpg", "image/jpeg", JPEG],
      ["photo.webp", "image/webp", WEBP],
    ] as const) {
      const s = await storeFile(WS, name, mime, bytes);
      stored.push(s.storedName);
      expect(await readFile(WS, s.storedName)).toEqual(bytes);
    }
  });

  it("rejects text disguised as an image (old ≥8-byte check would have passed)", async () => {
    await expect(storeFile(WS, "evil.png", "image/png", Buffer.from("not a png at all........"))).rejects.toThrow();
  });

  it("rejects content that does not match the declared MIME type", async () => {
    await expect(storeFile(WS, "fake.pdf", "application/pdf", PNG)).rejects.toThrow(/PNG/);
    await expect(storeFile(WS, "fake.png", "image/png", PDF)).rejects.toThrow(/PDF/);
  });

  it("rejects extension/MIME mismatches and empty files", async () => {
    await expect(storeFile(WS, "photo.exe", "image/png", PNG)).rejects.toThrow();
    await expect(storeFile(WS, "empty.pdf", "application/pdf", Buffer.alloc(0))).rejects.toThrow();
  });

  it("rejects path-traversal workspace ids", async () => {
    await expect(storeFile("../../etc", "x.pdf", "application/pdf", PDF)).rejects.toThrow(/Invalid workspace/);
    await expect(readFile("..%2f..%2fetc", "passwd")).rejects.toThrow(/Invalid workspace/);
  });
});

"use client";
import { useEffect, useRef, useState } from "react";
import { Plus, Upload, FileText, Trash2, ImageIcon, Eye } from "lucide-react";
import { api, fetchFileBlob, useApi, toast, fmtDate } from "@/lib/client";
import { Card, CardHeader, Button, TextField, TextArea, Modal, EmptyState, PageHeader, Notice, Skeleton, Badge, AdvancedSection } from "@/components/ui";

type FileRow = { id: string; filename: string; mimeType: string; size: number; kind: string; createdAt: string };
type Product = {
  id: string; name: string; category: string | null; description: string | null;
  hsCode: string | null; exportPrice: string | null; moq: string | null;
  specifications: string | null; websiteUrl: string | null; createdAt: string;
  files?: FileRow[];
};

export default function ProductsPage() {
  const { data, loading, reload } = useApi<{ items: Product[] }>("/api/products");
  const [createOpen, setCreateOpen] = useState(false);
  const [uploadFor, setUploadFor] = useState<Product | null>(null);
  const [preview, setPreview] = useState<{ id: string; filename: string; kind: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const products = data?.items || [];

  const remove = async (p: Product) => {
    if (!confirm(`Delete product "${p.name}" and its files?`)) return;
    setBusy(true);
    try {
      await api(`/api/products/${p.id}`, { method: "DELETE" });
      toast("ok", "Product deleted");
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle="Your export products and their catalogue files — attach them to buyers and campaigns."
        action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> Add product</Button>}
      />

      {loading && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-52" />)}</div>}

      {!loading && !products.length && (
        <Card>
          <EmptyState
            title="No products yet"
            text="Add your first export product, then upload its catalogue PDF for use in outreach emails."
            action={<Button variant="primary" onClick={() => setCreateOpen(true)}>Add product</Button>}
          />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {products.map((p) => (
          <Card key={p.id} className="flex flex-col">
            <CardHeader
              title={p.name}
              subtitle={p.category || "Uncategorised"}
              action={
                <button onClick={() => remove(p)} className="rounded-md p-1 text-[var(--color-muted)] hover:text-[var(--color-danger)]" disabled={busy}>
                  <Trash2 className="size-4" />
                </button>
              }
            />
            <div className="flex-1 space-y-2 p-4 text-sm">
              {p.description && <p className="line-clamp-3 text-xs text-[var(--color-muted)]">{p.description}</p>}
              <div className="flex flex-wrap gap-2 text-[11px]">
                {p.hsCode && <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5">HS {p.hsCode}</span>}
                {p.exportPrice && <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5">{p.exportPrice}</span>}
                {p.moq && <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5">MOQ {p.moq}</span>}
              </div>
              <div className="space-y-1.5 pt-1">
                {(p.files || []).map((f) => (
                  <div key={f.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      {f.kind === "pdf" ? <FileText className="size-3.5 shrink-0 text-[var(--color-danger)]" /> : <ImageIcon className="size-3.5 shrink-0 text-[var(--color-accent)]" />}
                      <span className="truncate">{f.filename}</span>
                      <span className="shrink-0 text-[var(--color-muted)]">({Math.round(f.size / 1024)} KB)</span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <button onClick={() => setPreview({ id: f.id, filename: f.filename, kind: f.kind })} className="rounded p-1 hover:bg-[var(--color-surface-2)]" title="Preview">
                        <Eye className="size-3.5" />
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await api(`/api/files/${f.id}`, { method: "DELETE" });
                            toast("ok", "File removed");
                            reload();
                          } catch (e) { toast("bad", (e as Error).message); }
                        }}
                        className="rounded p-1 hover:bg-[var(--color-surface-2)] hover:text-[var(--color-danger)]"
                        title="Delete file"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </div>
                ))}
                {!p.files?.length && <p className="text-[11px] text-[var(--color-muted)]">No catalogue files uploaded.</p>}
              </div>
            </div>
            <div className="border-t border-[var(--color-border)] p-3">
              <Button className="w-full" onClick={() => setUploadFor(p)}>
                <Upload className="size-4" /> Upload catalogue
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <CreateProductModal open={createOpen} onClose={() => setCreateOpen(false)} onDone={() => { setCreateOpen(false); reload(); }} />
      <UploadModal product={uploadFor} onClose={() => setUploadFor(null)} onDone={reload} />
      <FilePreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function CreateProductModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const empty = { name: "", category: "", description: "", hsCode: "", exportPrice: "", moq: "", specifications: "", websiteUrl: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/products", { body: f });
      toast("ok", "Product created");
      setF(empty);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add product">
      <div className="space-y-3">
        <TextField label="Product name *" value={f.name} onChange={set("name")} placeholder="e.g. Handcrafted Wooden Wall Decor" />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Category" value={f.category} onChange={set("category")} placeholder="Home Decor" />
          <TextField label="Export price" value={f.exportPrice} onChange={set("exportPrice")} placeholder="USD 12.50 / pc" />
        </div>
        <TextArea label="Description" rows={3} value={f.description} onChange={set("description")} />
        <AdvancedSection summary="More details (optional)">
          <div className="grid grid-cols-2 gap-3">
            <TextField label="HS code" value={f.hsCode} onChange={set("hsCode")} placeholder="4420.10" />
            <TextField label="MOQ" value={f.moq} onChange={set("moq")} placeholder="500 pcs" />
            <TextField label="Website URL" value={f.websiteUrl} onChange={set("websiteUrl")} className="col-span-2" />
          </div>
          <TextArea label="Specifications" rows={3} className="mt-3" value={f.specifications} onChange={set("specifications")} />
        </AdvancedSection>
      </div>
      {err && <div className="mt-3"><Notice tone="bad">{err}</Notice></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={submit} loading={busy}>Create product</Button>
      </div>
    </Modal>
  );
}

function UploadModal({ product, onClose, onDone }: { product: Product | null; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setBusy(true); setErr("");
    try {
      const form = new FormData();
      form.append("file", file);
      await api(`/api/products/${product?.id}/files`, { form });
      toast("ok", "File uploaded");
      onDone();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!product} onClose={onClose} title={`Upload file — ${product?.name || ""}`}>
      <div className="space-y-3">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp"
          className="block w-full text-sm text-[var(--color-muted)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-surface-2)] file:px-3 file:py-1.5 file:text-sm file:font-medium"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        <Notice tone="info">PDF, PNG, JPEG or WebP · max 15 MB · magic-byte validated · stored privately per workspace.</Notice>
        {err && <Notice tone="bad">{err}</Notice>}
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
        </div>
      </div>
    </Modal>
  );
}

function FilePreviewModal({ file, onClose }: { file: { id: string; filename: string; kind: string } | null; onClose: () => void }) {
  return (
    <Modal open={!!file} onClose={onClose} title={file?.filename || ""} width="max-w-3xl">
      {/* Keyed by file id: each preview mounts with fresh state (no effect resets). */}
      {file ? <FilePreviewBody key={file.id} file={file} /> : null}
    </Modal>
  );
}

// Fetches the file through the authenticated client and renders the blob via an
// object URL. A bare <iframe>/<img src="/api/files/..."> would rely solely on
// cookies, which are blocked in some preview frames — the bearer-token fetch
// works everywhere the API client works. The object URL is revoked on unmount
// (Modal unmounts children when closed, and the key remounts per file).
function FilePreviewBody({ file }: { file: { id: string; filename: string; kind: string } }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    fetchFileBlob(`/api/files/${file.id}`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);

  if (error) return <Notice tone="bad">Could not load preview: {error}</Notice>;
  if (!src) return <div className="flex h-[30vh] items-center justify-center text-sm text-[var(--color-muted)]">Loading preview…</div>;
  return file.kind === "pdf" ? (
    <iframe src={src} className="h-[65vh] w-full rounded-lg border border-[var(--color-border)]" title="PDF preview" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={file.filename} className="mx-auto max-h-[65vh] rounded-lg" />
  );
}

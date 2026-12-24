"use client";
import { useRef, useState } from "react";
import { Boxes, FileText, ImagePlus, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { api, fmtDate, useApi } from "@/lib/client";
import { Badge, Button, Card, EmptyState, ErrorState, Modal, PageHeader, Skeleton, TextArea, TextField, useUi } from "@/components/ui";

type PFile = { id: string; kind: string; filename: string; size: number; createdAt: string };
type Product = { id: string; name: string; category: string; description: string | null; hsCode: string | null; exportPrice: string | null; moq: string | null; specifications: string | null; websiteUrl: string | null; files: PFile[]; leadCount: number };
const EMPTY = { name: "", category: "", description: "", hsCode: "", exportPrice: "", moq: "", specifications: "", websiteUrl: "" };
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

export default function Products() {
  const { toast, confirm } = useUi();
  const { data, error, loading, reload } = useApi<Product[]>("/api/products");
  const [edit, setEdit] = useState<(typeof EMPTY & { id?: string }) | null>(null);
  const [preview, setPreview] = useState<PFile | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const pdfRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const target = useRef<{ id: string; kind: string } | null>(null);
  const save = async () => {
    if (!edit) return;
    setBusy("save"); setErr("");
    try { const { id, ...body } = edit; await api(id ? `/api/products/${id}` : "/api/products", { method: id ? "PATCH" : "POST", body: Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === "" && k !== "name" && k !== "category" ? null : v])) }); toast("success", id ? "Product updated" : "Product added"); setEdit(null); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };
  const del = async (p: Product) => { if (!(await confirm({ title: `Delete "${p.name}"?`, message: "Its uploaded files are permanently removed and it is detached from leads. Existing messages keep their history.", confirmLabel: "Delete", danger: true }))) return; try { await api(`/api/products/${p.id}`, { method: "DELETE" }); toast("success", "Product deleted"); reload(); } catch (e) { toast("error", (e as Error).message); } };
  const upload = async (file: File | undefined) => {
    const t = target.current;
    if (!file || !t) return;
    setBusy(t.id + t.kind);
    try { const form = new FormData(); form.set("file", file); form.set("kind", t.kind); await api(`/api/products/${t.id}/files`, { form }); toast("success", `${file.name} uploaded`); reload(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); if (pdfRef.current) pdfRef.current.value = ""; if (imgRef.current) imgRef.current.value = ""; }
  };
  const pick = (id: string, kind: string) => { target.current = { id, kind }; (kind === "image" ? imgRef : pdfRef).current?.click(); };
  const delFile = async (f: PFile) => { if (!(await confirm({ title: `Delete ${f.filename}?`, confirmLabel: "Delete", danger: true }))) return; try { await api(`/api/files/${f.id}`, { method: "DELETE" }); reload(); } catch (e) { toast("error", (e as Error).message); } };
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdit((s) => s && { ...s, [k]: e.target.value });
  return (
    <div>
      <PageHeader title="Products & Catalogues" subtitle="Maintain your export products and PDF catalogues. Catalogues are attached to outreach emails and stored privately." actions={<Button variant="primary" onClick={() => { setErr(""); setEdit({ ...EMPTY }); }}><Plus className="size-4" />Add product</Button>} />
      <input ref={pdfRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      <input ref={imgRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-56" />)}</div> : !data?.length ? (
        <Card><EmptyState icon={<Boxes className="size-5" />} title="No products yet" text="Add a product (e.g. Home Decor) and upload its catalogue PDF to attach it to outreach." action={<Button variant="primary" onClick={() => setEdit({ ...EMPTY })}>Add your first product</Button>} /></Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">{data.map((p) => {
          const pdfs = p.files.filter((f) => f.kind === "catalogue_pdf"); const imgs = p.files.filter((f) => f.kind === "image");
          return (
            <Card key={p.id}>
              <div className="flex items-start justify-between gap-3 border-b px-4 py-3"><div><h3 className="font-semibold">{p.name}</h3><div className="mt-1 flex flex-wrap gap-1.5"><Badge tone="accent">{p.category}</Badge>{p.hsCode && <Badge>HS {p.hsCode}</Badge>}<Badge>{p.leadCount} lead(s)</Badge></div></div>
                <div className="flex gap-1"><Button size="sm" variant="ghost" aria-label="Edit product" onClick={() => { setErr(""); setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === "string" ? v : ""])), id: p.id } as typeof EMPTY & { id: string }); }}><Pencil className="size-4" /></Button><Button size="sm" variant="ghost" aria-label="Delete product" onClick={() => del(p)}><Trash2 className="size-4 text-bad" /></Button></div></div>
              <div className="space-y-3 p-4 text-sm">
                {p.description && <p className="text-muted">{p.description}</p>}
                <dl className="grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted">Export price</dt><dd>{p.exportPrice || "—"}</dd></div><div><dt className="text-muted">Minimum order quantity</dt><dd>{p.moq || "—"}</dd></div></dl>
                {p.specifications && <p className="whitespace-pre-wrap text-xs text-muted">{p.specifications}</p>}
                <div><p className="mb-1.5 text-xs font-semibold uppercase text-muted">Catalogue PDFs</p>
                  {pdfs.length === 0 && <p className="text-xs text-muted">No catalogue uploaded – outreach for this product will have no attachment.</p>}
                  {pdfs.map((f) => <div key={f.id} className="mb-1 flex items-center gap-2 rounded-lg border px-3 py-2"><FileText className="size-4 text-bad" /><button className="flex-1 truncate text-left hover:text-accent" onClick={() => setPreview(f)}>{f.filename}</button><span className="text-xs text-muted">{kb(f.size)} · {fmtDate(f.createdAt)}</span><button aria-label={`Delete ${f.filename}`} onClick={() => delFile(f)} className="text-muted hover:text-bad"><X className="size-4" /></button></div>)}
                  <Button size="sm" loading={busy === p.id + "catalogue_pdf"} onClick={() => pick(p.id, "catalogue_pdf")}><Upload className="size-3.5" />Upload catalogue PDF</Button></div>
                <div><p className="mb-1.5 text-xs font-semibold uppercase text-muted">Images</p>
                  <div className="flex flex-wrap gap-2">{imgs.map((f) => <div key={f.id} className="group relative"><button onClick={() => setPreview(f)}><img src={`/api/files/${f.id}`} alt={f.filename} className="size-16 rounded-lg border object-cover" /></button><button aria-label={`Delete ${f.filename}`} onClick={() => delFile(f)} className="absolute -right-1.5 -top-1.5 hidden size-5 place-items-center rounded-full bg-bad text-white group-hover:grid"><X className="size-3" /></button></div>)}
                    <Button size="sm" loading={busy === p.id + "image"} onClick={() => pick(p.id, "image")}><ImagePlus className="size-3.5" />Add image</Button></div></div>
                {p.websiteUrl && <a href={p.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">{p.websiteUrl}</a>}
              </div>
            </Card>);
        })}</div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit product" : "Add product"} size="lg" footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" loading={busy === "save"} disabled={!edit?.name.trim() || !edit.category.trim()} onClick={save}>Save product</Button></>}>
        {edit && <div className="space-y-3">{err && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{err}</p>}
          <div className="grid gap-3 sm:grid-cols-2"><TextField label="Product name *" value={edit.name} onChange={set("name")} /><TextField label="Product category *" value={edit.category} onChange={set("category")} placeholder="Home Decor" />
            <TextField label="HS code (optional)" value={edit.hsCode} onChange={set("hsCode")} /><TextField label="Export price (optional)" value={edit.exportPrice} onChange={set("exportPrice")} placeholder="USD 12 / unit FOB" />
            <TextField label="Minimum order quantity" value={edit.moq} onChange={set("moq")} placeholder="100 units" /><TextField label="Product website URL" value={edit.websiteUrl} onChange={set("websiteUrl")} placeholder="https://" /></div>
          <TextArea label="Description" rows={3} value={edit.description} onChange={set("description")} hint="Available in emails as {{product_description}}" /><TextArea label="Specifications" rows={3} value={edit.specifications} onChange={set("specifications")} /></div>}
      </Modal>
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.filename ?? ""} size="xl">
        {preview && (preview.kind === "image" ? <img src={`/api/files/${preview.id}`} alt={preview.filename} className="mx-auto max-h-[70vh] rounded" /> : <iframe src={`/api/files/${preview.id}`} title={preview.filename} className="h-[70vh] w-full rounded border" />)}
      </Modal>
    </div>
  );
}

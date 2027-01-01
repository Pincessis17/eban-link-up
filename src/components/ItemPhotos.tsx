// Photos of the items, added by the sender when booking. Travelers see them before accepting,
// and the EBAN agent compares them with what is brought to drop-off.
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { loadEvidence, uploadEvidence } from "@/lib/evidence";

export const MAX_ITEM_PHOTOS = 3;

/** Pick 1-3 photos before the booking exists. Nothing is uploaded until the booking is sent. */
export const ItemPhotoPicker = ({ files, onChange, id = "item-photos", max = MAX_ITEM_PHOTOS }: { files: File[]; onChange: (f: File[]) => void; id?: string; max?: number }) => {
  const input = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setUrls(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [files]);
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    if (!picked.length) return;
    onChange([...files, ...picked].slice(0, max));
  };
  return (
    <div>
      <p id={`${id}-l`} className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">Photos of the items · {max === 1 ? "1 more" : max > 20 ? "as many as you need" : `1 to ${max}`}</p>
      <p className="mt-1 font-body text-[13px] text-slate">Lay everything out before you pack it. The traveler sees these before accepting, and EBAN compares them at drop-off.</p>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <div className="mt-2 grid max-w-[420px] grid-cols-3 gap-2" role="group" aria-labelledby={`${id}-l`}>
        {urls.map((u, i) => (
          <div key={u} className="relative aspect-square overflow-hidden rounded-xl border border-line bg-white">
            <img src={u} alt={`Item photo ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-ink/80 text-paper"><X className="h-4 w-4" aria-hidden /></button>
          </div>
        ))}
        {files.length < max && (
          <button type="button" onClick={() => input.current?.click()} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brass bg-white font-body text-[13px] font-bold text-brass-deep">
            {files.length ? <ImagePlus className="h-6 w-6" aria-hidden /> : <Camera className="h-6 w-6" aria-hidden />}
            {files.length ? "Add another" : "Add photos"}
          </button>
        )}
      </div>
    </div>
  );
};

/** Uploads picked photos to a booking that now exists. Returns how many failed. */
export async function uploadItemPhotos(userId: string, requestId: string, files: File[], names: string[] = []): Promise<number> {
  let failed = 0;
  const one = async (i: number) => { try { await uploadEvidence(userId, requestId, "item_photo", files[i], names[i]); } catch { failed++; } };
  // The first on its own (it tells the traveler), then a few at a time so a long list doesn't take long.
  if (files.length) await one(0);
  for (let i = 1; i < files.length; i += 4) await Promise.all(files.slice(i, i + 4).map((_, j) => one(i + j)));
  return failed;
}

export function useItemPhotos(requestId: string | undefined, refreshKey?: unknown) {
  const [photos, setPhotos] = useState<{ id: string; url: string | null; name: string | null }[] | null>(null);
  useEffect(() => {
    if (!requestId) return;
    let live = true;
    loadEvidence(requestId).then((rows) => live && setPhotos(rows.filter((r) => r.kind === "item_photo").map((r) => ({ id: r.id, url: r.url, name: r.note }))));
    return () => { live = false; };
  }, [requestId, refreshKey]);
  return photos;
}

/** The sender's photos as a row of tiles; each opens full size. */
export const ItemPhotosStrip = ({ requestId, label = "Sender's photos", empty, refreshKey, dark = false }: { requestId: string; label?: string; empty?: string; refreshKey?: unknown; dark?: boolean }) => {
  const photos = useItemPhotos(requestId, refreshKey);
  if (photos === null) return null;
  if (!photos.length) return empty ? <p className={`font-body text-[14px] ${dark ? "text-paper/70" : "text-slate"}`}>{empty}</p> : null;
  return (
    <div>
      <p className={`font-body text-[12px] font-extrabold uppercase tracking-[0.12em] ${dark ? "text-brass" : "text-slate"}`}>{label}</p>
      <div className="mt-2 grid max-w-[360px] grid-cols-3 gap-2">
        {photos.map((p, i) => (
          <a key={p.id} href={p.url ?? "#"} target="_blank" rel="noreferrer" className="block min-w-0">
            <span className="block aspect-square overflow-hidden rounded-xl border border-line bg-paper-2">
              {p.url && <img src={p.url} alt={p.name ?? `Photo ${i + 1} of the items`} className="h-full w-full object-cover" />}
            </span>
            {p.name && <span className={`mt-1 block break-words font-body text-[13px] font-bold leading-tight ${dark ? "text-paper" : "text-ink"}`}>{p.name}</span>}
          </a>
        ))}
      </div>
    </div>
  );
};

/** Sender: add photos to a booking that has none (or fewer than 3) yet. */
export const AddItemPhotos = ({ requestId, have, onDone, max = MAX_ITEM_PHOTOS }: { requestId: string; have: number; onDone: () => void; max?: number }) => {
  const { user } = useAuth();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const left = Math.max(0, max - have);
  if (!left) return null;
  const send = async () => {
    if (!user || !files.length) return;
    setBusy(true);
    const failed = await uploadItemPhotos(user.id, requestId, files.slice(0, left));
    setBusy(false);
    if (failed) toast({ title: "Some photos didn't upload", description: "Try those again.", variant: "destructive" });
    else toast({ title: "Photos added" });
    setFiles([]);
    onDone();
  };
  return (
    <div className="rounded-2xl border-2 border-brass bg-white p-4">
      {have === 0 && <p className="mb-3 font-body text-[16px] font-bold text-ink">Add photos of what you're sending</p>}
      <ItemPhotoPicker files={files} onChange={(f) => setFiles(f.slice(0, left))} id={`aip-${requestId}`} max={left} />
      {files.length > 0 && (
        <button type="button" disabled={busy} onClick={send} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink font-body text-[15px] font-bold text-paper disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {busy ? "Uploading…" : `Add ${files.length} photo${files.length > 1 ? "s" : ""}`}
        </button>
      )}
    </div>
  );
};

/** Sender's parcel page before paying: their photos, or a prompt to add some. */
export const SenderItemPhotos = ({ requestId, max = MAX_ITEM_PHOTOS, canAdd = false }: { requestId: string; max?: number; canAdd?: boolean }) => {
  const [adding, setAdding] = useState(false);
  const [k, setK] = useState(0);
  const photos = useItemPhotos(requestId, k);
  if (photos === null) return null;
  if (!photos.length) {
    return (
      <div>
        <AddItemPhotos requestId={requestId} have={0} max={max} onDone={() => setK((x) => x + 1)} />
        <p className="mt-2 font-body text-[13px] font-semibold text-[#A33327]">Travelers can't accept until there's at least one photo.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-white p-4">
        <ItemPhotosStrip requestId={requestId} label="Your photos of the items" refreshKey={k} />
        {canAdd && !adding && photos.length < max && <button type="button" onClick={() => setAdding(true)} className="mt-2 min-h-11 font-body text-[14px] font-bold text-brass-deep underline">Add a clearer photo</button>}
      </div>
      {adding && <AddItemPhotos requestId={requestId} have={photos.length} max={max} onDone={() => { setAdding(false); setK((x) => x + 1); }} />}
    </div>
  );
};

export type ListedItem = { name: string; file: File | null };
/** No agent: as many items as the parcel holds. The database stops at 200, only to block abuse. */
export const MAX_LISTED_ITEMS = 200;
const filled = (items: ListedItem[]) => items.filter((i) => i.name.trim() || i.file);

/** What's wrong with the list, or null when every item has a name and a photo. */
export const itemListProblem = (items: ListedItem[]): string | null => {
  const list = filled(items);
  if (!list.length) return "Add each item and a photo of it.";
  const i = list.find((x) => x.name.trim().length < 2 || !x.file);
  if (!i) return null;
  return i.file ? "Give each item a name." : `Add a photo of "${i.name.trim()}".`;
};
export const listedItems = (items: ListedItem[]) => {
  const list = filled(items);
  return { description: list.map((i) => i.name.trim()).join(", "), files: list.map((i) => i.file!).filter(Boolean), names: list.map((i) => i.name.trim()) };
};

const ItemRow = ({ item, index, id, onChange, onRemove }: { item: ListedItem; index: number; id: string; onChange: (i: ListedItem) => void; onRemove?: () => void }) => {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!item.file) return setUrl(null);
    const u = URL.createObjectURL(item.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [item.file]);
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-line bg-white p-2.5">
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) onChange({ ...item, file: f }); e.target.value = ""; }} />
      <button type="button" onClick={() => input.current?.click()} aria-label={`${url ? "Change" : "Add"} the photo of ${item.name.trim() || `item ${index + 1}`}`}
        className={`flex h-[72px] w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl font-body text-[12px] font-bold text-brass-deep ${url ? "" : "border-2 border-dashed border-brass bg-paper"}`}>
        {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <><Camera className="h-5 w-5" aria-hidden />Add photo</>}
      </button>
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-${index}`} className="sr-only">Item {index + 1}</label>
        <input id={`${id}-${index}`} value={item.name} maxLength={60} onChange={(e) => onChange({ ...item, name: e.target.value })} placeholder={index ? "Another item" : "e.g. 2 dresses"}
          className="h-12 w-full rounded-xl border border-line bg-white px-3 font-body text-[16px] text-ink placeholder:text-slate/60 focus:border-brass focus:outline-none focus:ring-2 focus:ring-brass/25" />
      </div>
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove item ${index + 1}`} className="flex h-11 w-9 shrink-0 items-center justify-center text-slate"><X className="h-5 w-5" aria-hidden /></button>}
    </li>
  );
};

/** Parcels without an agent: every item by name, each with its own photo. The traveler checks the parcel against this list. */
export const ItemListPicker = ({ items, onChange, id = "items" }: { items: ListedItem[]; onChange: (i: ListedItem[]) => void; id?: string }) => (
  <div>
    <p id={`${id}-l`} className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">Everything inside, with a photo of each</p>
    <p className="mt-1 font-body text-[13px] text-slate">The traveler sees this before accepting, and checks the parcel against it when you meet.</p>
    <ul className="mt-2 space-y-2" aria-labelledby={`${id}-l`}>
      {items.map((it, i) => (
        <ItemRow key={i} id={id} index={i} item={it} onChange={(n) => onChange(items.map((x, j) => (j === i ? n : x)))} onRemove={items.length > 1 ? () => onChange(items.filter((_, j) => j !== i)) : undefined} />
      ))}
    </ul>
    {items.length < MAX_LISTED_ITEMS && (
      <button type="button" onClick={() => onChange([...items, { name: "", file: null }])} className="mt-2 flex min-h-11 items-center gap-1.5 font-body text-[14px] font-bold text-brass-deep"><ImagePlus className="h-5 w-5" aria-hidden /> Add another item</button>
    )}
  </div>
);

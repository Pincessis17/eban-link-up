// Photos of the items, added by the sender when booking or later, until the drop-off. The traveler can ask for them before accepting,
// and the EBAN agent compares them with what is brought to drop-off.
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { loadEvidence, uploadEvidence } from "@/lib/evidence";
import { supabase } from "@/integrations/supabase/client";
import { errMsg } from "@/lib/marketplace";

export const MAX_ITEM_PHOTOS = 3;

/** Said the same way everywhere a sender lists what they're sending. */
const PhotosLater = ({ now, later }: { now: string; later: string }) => (
  <div className="mt-2 rounded-2xl bg-[#F5E3B5] p-3.5 font-body text-[15px] font-bold leading-snug text-ink">
    <p><span className="text-[#A33327]">IF you have the items now:</span> {now}</p>
    <p className="mt-1.5"><span className="text-[#A33327]">IF you don't have them yet:</span> {later}</p>
  </div>
);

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
      <p id={`${id}-l`} className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">Photos of the items · {max === 1 ? "1 more" : max > 20 ? "as many as you need" : `up to ${max}`}</p>
      <PhotosLater now="lay everything out and take a photo." later="just describe it. You can add photos until the drop-off." />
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
  const [photos, setPhotos] = useState<{ id: string; url: string | null; name: string | null; at: string }[] | null>(null);
  useEffect(() => {
    if (!requestId) return;
    let live = true;
    loadEvidence(requestId).then((rows) => live && setPhotos(rows.filter((r) => r.kind === "item_photo").map((r) => ({ id: r.id, url: r.url, name: r.note, at: r.created_at }))));
    return () => { live = false; };
  }, [requestId, refreshKey]);
  return photos;
}

type Shot = { id: string; url: string | null; name: string | null };

/** One photo, big, over the page. Back and Next go through the rest. */
export const PhotoViewer = ({ photos, at, onAt }: { photos: Shot[]; at: number | null; onAt: (i: number | null) => void }) => {
  const p = at == null ? null : photos[at];
  const go = (d: number) => at != null && onAt((at + d + photos.length) % photos.length);
  const nav = "flex h-[52px] flex-1 items-center justify-center rounded-2xl bg-brass font-body text-[16px] font-bold text-ink";
  return (
    <Dialog open={!!p} onOpenChange={(o) => !o && onAt(null)}>
      <DialogContent className="max-w-lg border-0 bg-ink p-4 text-paper [&>button]:right-3 [&>button]:top-3 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:text-paper"
        onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}>
        <DialogTitle className="pr-12 text-left font-display text-[24px] leading-tight text-paper">{p?.name ?? "Photo of the items"}</DialogTitle>
        <DialogDescription className="text-left font-body text-[14px] text-paper/75">Photo {(at ?? 0) + 1} of {photos.length}</DialogDescription>
        {p?.url && <img src={p.url} alt={p.name ?? "Photo of the items"} className="max-h-[62vh] w-full rounded-2xl bg-black object-contain" />}
        {photos.length > 1 && (
          <div className="flex gap-3">
            <button type="button" onClick={() => go(-1)} className={nav}>Back</button>
            <button type="button" onClick={() => go(1)} className={nav}>Next</button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

/** The sender's photos as one short row. Tap one to see it big; the last tile says how many more there are. */
export const ItemPhotosStrip = ({ requestId, label = "Sender's photos", empty, refreshKey, dark = false }: { requestId: string; label?: string; empty?: string; refreshKey?: unknown; dark?: boolean }) => {
  const photos = useItemPhotos(requestId, refreshKey);
  const [at, setAt] = useState<number | null>(null);
  if (photos === null) return null;
  if (!photos.length) return empty ? <p className={`font-body text-[14px] ${dark ? "text-paper/70" : "text-slate"}`}>{empty}</p> : null;
  const shown = photos.slice(0, 4);
  const more = photos.length - shown.length;
  return (
    <div>
      <p className={`font-body text-[12px] font-extrabold uppercase tracking-[0.12em] ${dark ? "text-brass" : "text-slate"}`}>{label} · {photos.length}</p>
      <div className="mt-2 flex gap-2">
        {shown.map((p, i) => {
          const last = more > 0 && i === shown.length - 1;
          return (
            <button key={p.id} type="button" onClick={() => setAt(i)} aria-label={last ? `See ${more + 1} more photos` : `See ${p.name ?? `photo ${i + 1}`} big`} className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-line bg-paper-2">
              {p.url && <img src={p.url} alt="" className="h-full w-full object-cover" />}
              {last && <span className="absolute inset-0 flex items-center justify-center bg-ink/70 font-body text-[18px] font-bold text-paper">+{more + 1}</span>}
            </button>
          );
        })}
      </div>
      <p className={`mt-1.5 font-body text-[13px] ${dark ? "text-paper/70" : "text-slate"}`}>Tap a photo to see it big.</p>
      <PhotoViewer photos={photos} at={at} onAt={setAt} />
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

/** With an EBAN agent, until the drop-off: the sender's photos, or a prompt to add some. */
export const SenderItemPhotos = ({ requestId, max = MAX_ITEM_PHOTOS, canAdd = false, askedBy }: { requestId: string; max?: number; canAdd?: boolean; askedBy?: string | null }) => {
  const [adding, setAdding] = useState(false);
  const [k, setK] = useState(0);
  const photos = useItemPhotos(requestId, k);
  if (photos === null) return null;
  if (!photos.length) {
    return (
      <div>
        {askedBy && <AskedForPhotos name={askedBy} />}
        <AddItemPhotos requestId={requestId} have={0} max={max} onDone={() => setK((x) => x + 1)} />
        <p className="mt-2 font-body text-[14px] text-slate">No photos yet? You can add them until the drop-off. They protect you if there's a disagreement.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-white p-4">
        <ItemPhotosStrip requestId={requestId} label="Your photos of the items" refreshKey={k} />
        {canAdd && !adding && photos.length < max && <button type="button" onClick={() => setAdding(true)} className="mt-2 min-h-11 font-body text-[14px] font-bold text-brass-deep underline">Add another photo</button>}
      </div>
      {adding && <AddItemPhotos requestId={requestId} have={photos.length} max={max} onDone={() => { setAdding(false); setK((x) => x + 1); }} />}
    </div>
  );
};

const AskedForPhotos = ({ name }: { name: string }) => (
  <p className="mb-3 rounded-xl bg-[#F5E3B5] p-3 font-body text-[16px] font-bold leading-snug text-ink"><span className="text-[#A33327]">{name} asked for photos.</span> Add them so {name} can decide.</p>
);

/** The stored list, one name per item. */
export const splitItems = (description?: string | null) => [...new Set((description ?? "").split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean))];

/** No agent, until the drop-off: one row for each listed item, with its photo or a button to add it. */
export const ListedItemPhotos = ({ requestId, items, askedBy, askedAt }: { requestId: string; items: string[]; askedBy?: string | null; askedAt?: string | null }) => {
  const { user } = useAuth();
  const [k, setK] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const target = useRef("");
  const photos = useItemPhotos(requestId, k);
  if (photos === null) return null;
  const missing = items.filter((n) => !photos.some((p) => p.name === n)).length;
  const asked = askedBy && (missing > 0 || !photos.some((p) => askedAt && p.at > askedAt)) ? askedBy : null;
  const send = async (f?: File) => {
    if (!f?.type.startsWith("image/") || !user) return;
    setBusy(target.current);
    const failed = await uploadItemPhotos(user.id, requestId, [f], [target.current]);
    setBusy(null);
    if (failed) toast({ title: "The photo didn't upload", description: "Try again.", variant: "destructive" });
    setK((x) => x + 1);
  };
  return (
    <div className={`rounded-2xl border-2 bg-white p-4 font-body ${asked ? "border-brass" : "border-line"}`}>
      {asked && <AskedForPhotos name={asked} />}
      <p className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">Your items · {items.length - missing} of {items.length} with a photo</p>
      {!asked && missing > 0 && <p className="mt-1 text-[14px] text-slate">Add the rest before the drop-off. Photos protect you if there's a disagreement.</p>}
      <input ref={pick} type="file" accept="image/*" className="hidden" aria-label="Photo of the item" onChange={(e) => { send(e.target.files?.[0]); e.target.value = ""; }} />
      <ul className="mt-1 divide-y divide-line">
        {items.map((n) => {
          const p = photos.filter((x) => x.name === n).pop();
          const add = () => { target.current = n; pick.current?.click(); };
          return (
            <li key={n} className="flex items-center gap-3 py-2.5">
              {p?.url ? <button type="button" onClick={() => setAt(photos.indexOf(p))} aria-label={`See ${n} big`} className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-paper-2"><img src={p.url} alt="" className="h-full w-full object-cover" /></button> : <span className="h-14 w-14 shrink-0 rounded-xl bg-paper-2" />}
              <span className="min-w-0 flex-1 break-words text-[16px] font-bold text-ink">{n}</span>
              {p ? <button type="button" disabled={!!busy} onClick={add} className="min-h-11 shrink-0 text-[14px] font-bold text-brass-deep underline underline-offset-4 disabled:opacity-60">{busy === n ? "Uploading…" : "Add another"}</button> : (
                <button type="button" disabled={!!busy} onClick={add} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-brass px-3.5 text-[14px] font-bold text-ink disabled:opacity-60"><Camera className="h-4 w-4" aria-hidden />{busy === n ? "Uploading…" : "Add photo"}</button>
              )}
            </li>
          );
        })}
      </ul>
      <PhotoViewer photos={photos} at={at} onAt={setAt} />
    </div>
  );
};

/** Traveler, before accepting: the photos there are, and the choice to ask for more or go by the list. `items` only without an agent. */
export const TravelerPhotoChoice = ({ requestId, name, items, askedAt, canAsk, refreshKey }: { requestId: string; name: string; items?: string[]; askedAt?: string | null; canAsk: boolean; refreshKey?: unknown }) => {
  const photos = useItemPhotos(requestId, refreshKey);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<string | null>(null);
  if (photos === null) return null;
  const Name = name[0].toUpperCase() + name.slice(1);
  const asked = now ?? askedAt ?? null;
  const missing = (items ?? []).filter((n) => !photos.some((p) => p.name === n));
  const waiting = !!asked && (items ? missing.length > 0 : !photos.length);
  const ask = async () => {
    setBusy(true);
    const { error } = await (supabase as any).rpc("ask_clearer_photo", { p_request: requestId });
    setBusy(false);
    if (error) return toast({ title: "Couldn't ask", description: errMsg(error), variant: "destructive" });
    setNow(new Date().toISOString());
    toast({ title: `We asked ${name}`, description: "You'll get a notification when the photos are here." });
  };
  return (
    <div className="font-body">
      <ItemPhotosStrip requestId={requestId} label={`${Name === "The sender" ? "Sender" : Name}'s photos of the items`} refreshKey={refreshKey} />
      {photos.length > 0 && missing.length > 0 && <p className="mt-3 text-[15px] text-ink"><b>No photo yet:</b> {missing.join(", ")}</p>}
      {!canAsk ? (!photos.length && <p className="text-[15px] text-slate">No photos yet. {Name} can add them until the drop-off.</p>)
        : waiting ? (
          <p role="status" className={`text-[16px] font-bold leading-snug text-forest ${photos.length ? "mt-3" : ""}`}>You asked {name} for photos. We'll tell you when they're here.<span className="mt-1 block text-[14px] font-semibold text-slate">You can still accept without them.</span></p>
        ) : photos.length && !missing.length ? (
          <button type="button" onClick={ask} disabled={busy} className="mt-3 min-h-11 text-[14px] font-bold text-brass-deep underline disabled:opacity-50">Ask for more photos</button>
        ) : (
          <div className={`text-[16px] font-bold leading-snug text-ink ${photos.length ? "mt-3" : ""}`}>
            {!photos.length && <p>{Name} hasn't added photos yet.</p>}
            <p className="mt-2"><span className="text-[#A33327]">IF you want to see the items first:</span> ask for photos.</p>
            <p className="mt-1.5"><span className="text-[#A33327]">IF the list is enough for you:</span> accept the parcel.</p>
            <button type="button" onClick={ask} disabled={busy} className="mt-3.5 flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-ink text-[15px] font-bold text-paper disabled:opacity-50">Ask {name} for photos</button>
          </div>
        )}
    </div>
  );
};

export type ListedItem = { name: string; file: File | null };
/** No agent: as many items as the parcel holds. The database stops at 200, only to block abuse. */
export const MAX_LISTED_ITEMS = 200;
const filled = (items: ListedItem[]) => items.filter((i) => i.name.trim() || i.file);

/** What's wrong with the list, or null when every item has a name. Photos can come later. */
export const itemListProblem = (items: ListedItem[]): string | null => {
  const list = filled(items);
  if (!list.length) return "List each item you're sending.";
  return list.some((x) => x.name.trim().length < 2) ? "Give each item a name." : null;
};
export const listedItems = (items: ListedItem[]) => {
  const list = filled(items);
  // The list is stored as "a, b, c", so a comma inside one name would split it in two.
  const name = (i: ListedItem) => i.name.trim().replace(/\s*,\s*/g, " / ");
  const shot = list.filter((i) => i.file);
  return { description: list.map(name).join(", "), files: shot.map((i) => i.file!), names: shot.map(name) };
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
    <p id={`${id}-l`} className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">List everything you're sending</p>
    <PhotosLater now="add a photo of each one." later="just write their names. The traveler may ask for photos later." />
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

// Photos of the items, added by the sender when booking. Travelers see them before accepting,
// and the EBAN agent compares them with what is brought to drop-off.
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { loadEvidence, uploadEvidence } from "@/lib/evidence";

export const MAX_ITEM_PHOTOS = 3;

/** Pick 1-3 photos before the booking exists. Nothing is uploaded until the booking is sent. */
export const ItemPhotoPicker = ({ files, onChange, id = "item-photos" }: { files: File[]; onChange: (f: File[]) => void; id?: string }) => {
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
    onChange([...files, ...picked].slice(0, MAX_ITEM_PHOTOS));
  };
  return (
    <div>
      <p id={`${id}-l`} className="font-body text-[12px] font-extrabold uppercase tracking-[0.12em] text-slate">Photos of the items · 1 to 3</p>
      <p className="mt-1 font-body text-[13px] text-slate">Lay everything out before you pack it. The traveler sees these before accepting, and EBAN compares them at drop-off.</p>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      <div className="mt-2 grid max-w-[420px] grid-cols-3 gap-2" role="group" aria-labelledby={`${id}-l`}>
        {urls.map((u, i) => (
          <div key={u} className="relative aspect-square overflow-hidden rounded-xl border border-line bg-white">
            <img src={u} alt={`Item photo ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-ink/80 text-paper"><X className="h-4 w-4" aria-hidden /></button>
          </div>
        ))}
        {files.length < MAX_ITEM_PHOTOS && (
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
export async function uploadItemPhotos(userId: string, requestId: string, files: File[]): Promise<number> {
  let failed = 0;
  for (const f of files.slice(0, MAX_ITEM_PHOTOS)) {
    try { await uploadEvidence(userId, requestId, "item_photo", f); } catch { failed++; }
  }
  return failed;
}

export function useItemPhotos(requestId: string | undefined, refreshKey?: unknown) {
  const [photos, setPhotos] = useState<{ id: string; url: string | null }[] | null>(null);
  useEffect(() => {
    if (!requestId) return;
    let live = true;
    loadEvidence(requestId).then((rows) => live && setPhotos(rows.filter((r) => r.kind === "item_photo").map((r) => ({ id: r.id, url: r.url }))));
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
          <a key={p.id} href={p.url ?? "#"} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-xl border border-line bg-paper-2">
            {p.url && <img src={p.url} alt={`Photo ${i + 1} of the items`} className="h-full w-full object-cover" />}
          </a>
        ))}
      </div>
    </div>
  );
};

/** Sender: add photos to a booking that has none (or fewer than 3) yet. */
export const AddItemPhotos = ({ requestId, have, onDone }: { requestId: string; have: number; onDone: () => void }) => {
  const { user } = useAuth();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const left = Math.max(0, MAX_ITEM_PHOTOS - have);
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
      <ItemPhotoPicker files={files} onChange={(f) => setFiles(f.slice(0, left))} id={`aip-${requestId}`} />
      {files.length > 0 && (
        <button type="button" disabled={busy} onClick={send} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink font-body text-[15px] font-bold text-paper disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {busy ? "Uploading…" : `Add ${files.length} photo${files.length > 1 ? "s" : ""}`}
        </button>
      )}
    </div>
  );
};

/** Sender's parcel page before paying: their photos, or a prompt to add some. */
export const SenderItemPhotos = ({ requestId }: { requestId: string }) => {
  const [k, setK] = useState(0);
  const photos = useItemPhotos(requestId, k);
  if (photos === null) return null;
  if (!photos.length) {
    return (
      <div>
        <AddItemPhotos requestId={requestId} have={0} onDone={() => setK((x) => x + 1)} />
        <p className="mt-2 font-body text-[13px] font-semibold text-[#A33327]">Travelers can't accept until there's at least one photo.</p>
      </div>
    );
  }
  return <div className="rounded-2xl border border-line bg-white p-4"><ItemPhotosStrip requestId={requestId} label="Your photos of the items" refreshKey={k} /></div>;
};

// AD5 · ID checks: one row per person, their ID and face check side by side, approve or decline both together.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ExternalLink, FileText, Play, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { AdminPage, adminCard, adminLabel } from "@/components/AdminPage";
import { AdminDeleteButton } from "@/components/AdminDeleteButton";
import { ReviewBadge, ReviewTabs, type ReviewFilter } from "@/components/ReviewStatus";
import { errMsg } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";

type Doc = {
  key: string;
  source: "id" | "legacy";
  id: string;
  docType: string;
  path: string;
  fileDeleted: boolean;
  status: string;
  note: string | null;
  createdAt: string;
  travellerId?: string;
};
type Face = { id: string; path: string; fileDeleted: boolean; challenge: string | null; status: string; note: string | null; createdAt: string };
type Person = { userId: string; name: string; role: string; email: string; joined: string | null; doc: Doc | null; face: Face | null; status: string; last: string };

const ago = (iso: string) => {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
const personStatus = (doc: Doc | null, face: Face | null) => {
  const s = [doc?.status, face?.status].filter(Boolean) as string[];
  if (s.includes("pending")) return "pending";
  if (s.includes("rejected")) return "rejected";
  return "approved";
};
const isDidit = (p?: string | null) => !!p && p.startsWith("didit:");

/** Phone face videos are WebM without a length; seeking to the end once makes the browser work it out. */
const FaceVideo = ({ src }: { src: string }) => {
  const [secs, setSecs] = useState<number | null>(null);
  return (
    <>
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        className="h-full w-full bg-black object-contain"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration)) return setSecs(v.duration);
          const fix = () => {
            v.removeEventListener("timeupdate", fix);
            if (Number.isFinite(v.duration)) setSecs(v.duration);
            v.currentTime = 0;
          };
          v.addEventListener("timeupdate", fix);
          v.currentTime = 1e101;
        }}
      />
      {secs != null && <span className="absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 font-body text-[12px] font-bold text-white">{Math.round(secs)} s</span>}
    </>
  );
};

const AdminVerifications = () => {
  const { user } = useAuth();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ReviewFilter>("pending");
  const [selId, setSelId] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [docUrl, setDocUrl] = useState<string | null>(null);
  const [faceUrl, setFaceUrl] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [declineDoc, setDeclineDoc] = useState(true);
  const [declineFace, setDeclineFace] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: idData }, { data: legacy }, { data: faces }] = await Promise.all([
      (supabase as any)
        .from("id_documents")
        .select("id, user_id, document_url, id_document_type, status, reviewer_note, created_at, file_deleted_at")
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("verifications")
        .select("id, document_url, status, id_document_type, created_at, traveller_id, file_deleted_at, traveller_profiles(name, user_id)")
        .eq("status", "pending")
        .order("created_at", { ascending: false }),
      (supabase as any).from("identity_checks").select("*").order("created_at", { ascending: false }).limit(300),
    ]);
    const docs = new Map<string, Doc>();
    const faceBy = new Map<string, Face>();
    const legacyNames = new Map<string, string>();
    // Newest first, so the first one seen for a person is their latest.
    for (const r of (idData as any[]) ?? []) {
      if (docs.has(r.user_id)) continue;
      docs.set(r.user_id, { key: `id-${r.id}`, source: "id", id: r.id, docType: r.id_document_type, path: r.document_url, fileDeleted: !!r.file_deleted_at, status: r.status, note: r.reviewer_note, createdAt: r.created_at });
    }
    for (const r of (legacy as any[]) ?? []) {
      const uid = r.traveller_profiles?.user_id;
      if (!uid || docs.has(uid)) continue;
      legacyNames.set(uid, r.traveller_profiles?.name ?? "Traveler");
      docs.set(uid, { key: `legacy-${r.id}`, source: "legacy", id: r.id, docType: r.id_document_type ?? "ID", path: r.document_url, fileDeleted: !!r.file_deleted_at, status: r.status, note: null, createdAt: r.created_at, travellerId: r.traveller_id });
    }
    for (const c of (faces as any[]) ?? []) {
      if (faceBy.has(c.user_id)) continue;
      faceBy.set(c.user_id, { id: c.id, path: c.video_path, fileDeleted: !!c.file_deleted_at, challenge: c.challenge_code, status: c.status, note: c.reviewer_note, createdAt: c.created_at });
    }
    const ids = [...new Set([...docs.keys(), ...faceBy.keys()])];
    const { data: profs } = ids.length
      ? await (supabase as any).from("profiles").select("id, full_name, email, role, created_at").in("id", ids)
      : { data: [] as any[] };
    const list: Person[] = ids.map((uid) => {
      const p = ((profs as any[]) ?? []).find((x) => x.id === uid);
      const doc = docs.get(uid) ?? null;
      const face = faceBy.get(uid) ?? null;
      const last = [doc?.createdAt, face?.createdAt].filter(Boolean).sort().pop() as string;
      return { userId: uid, name: p?.full_name || legacyNames.get(uid) || p?.email || "User", role: p?.role ?? "", email: p?.email ?? "", joined: p?.created_at ?? null, doc, face, status: personStatus(doc, face), last };
    });
    // Waiting first (oldest wait at the top), then the rest newest first.
    list.sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || (a.status === "pending" ? a.last.localeCompare(b.last) : b.last.localeCompare(a.last)));
    setPeople(list);
    setLoading(false);
  }, []);
  useLiveRefresh(load);
  useEffect(() => {
    load();
  }, [load]);

  const counts = {
    pending: people.filter((p) => p.status === "pending").length,
    approved: people.filter((p) => p.status === "approved").length,
    rejected: people.filter((p) => p.status === "rejected").length,
    all: people.length,
  };
  const shown = useMemo(() => (filter === "all" ? people : people.filter((p) => p.status === filter)), [people, filter]);
  const sel = shown.find((p) => p.userId === selId) ?? shown[0] ?? null;

  // Fresh short-lived links for the selected person's files.
  useEffect(() => {
    setDocUrl(null);
    setFaceUrl(null);
    setDeclining(false);
    setReason("");
    if (!sel) return;
    setDeclineDoc(sel.doc?.status === "pending");
    setDeclineFace(sel.face?.status === "pending");
    let alive = true;
    if (sel.doc && !sel.doc.fileDeleted && !isDidit(sel.doc.path))
      supabase.storage.from("verification-documents").createSignedUrl(sel.doc.path, 900).then(({ data }) => alive && setDocUrl(data?.signedUrl ?? null));
    if (sel.face && !sel.face.fileDeleted && !isDidit(sel.face.path))
      supabase.storage.from("kyc-videos").createSignedUrl(sel.face.path, 900).then(({ data }) => alive && setFaceUrl(data?.signedUrl ?? null));
    return () => {
      alive = false;
    };
  }, [sel?.userId, sel?.doc?.key, sel?.face?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reviewDoc = async (d: Doc, approve: boolean, note: string | null) => {
    if (d.source === "id") return (await (supabase as any).rpc("admin_review_id_document", { p_id: d.id, p_approve: approve, p_note: note })).error;
    const status = approve ? "approved" : "rejected";
    const r1 = await supabase.from("verifications").update({ status, reviewed_by: user?.id }).eq("id", d.id);
    const r2 = await supabase.from("traveller_profiles").update({ verification_status: status }).eq("id", d.travellerId!);
    return r1.error ?? r2.error;
  };
  const reviewFace = async (f: Face, approve: boolean, note: string) =>
    (await (supabase as any).rpc("admin_review_identity_check", { p_id: f.id, p_approve: approve, p_note: note })).error;

  const patch = (uid: string, fn: (p: Person) => Person) =>
    setPeople((prev) => prev.map((p) => (p.userId === uid ? (() => { const n = fn(p); return { ...n, status: personStatus(n.doc, n.face) }; })() : p)));

  const approveAll = async () => {
    if (!sel) return;
    setBusy(true);
    let err: any = null;
    if (sel.doc?.status === "pending") err = await reviewDoc(sel.doc, true, null);
    if (!err && sel.face?.status === "pending") err = await reviewFace(sel.face, true, "");
    setBusy(false);
    if (err) return toast({ title: "Couldn't save", description: errMsg(err), variant: "destructive" });
    patch(sel.userId, (p) => ({ ...p, doc: p.doc && p.doc.status === "pending" ? { ...p.doc, status: "approved" } : p.doc, face: p.face && p.face.status === "pending" ? { ...p.face, status: "approved" } : p.face }));
    toast({ title: "Approved", description: `${sel.name} is now verified for what was sent.` });
  };

  const decline = async () => {
    if (!sel) return;
    const note = reason.trim();
    if (!note) return toast({ title: "Add a short reason so they know what to fix", variant: "destructive" });
    if (!declineDoc && !declineFace) return toast({ title: "Pick the ID, the face check or both", variant: "destructive" });
    setBusy(true);
    let err: any = null;
    if (declineDoc && sel.doc?.status === "pending") err = await reviewDoc(sel.doc, false, note);
    if (!err && declineFace && sel.face?.status === "pending") err = await reviewFace(sel.face, false, note);
    setBusy(false);
    if (err) return toast({ title: "Couldn't save", description: errMsg(err), variant: "destructive" });
    patch(sel.userId, (p) => ({
      ...p,
      doc: p.doc && declineDoc && p.doc.status === "pending" ? { ...p.doc, status: "rejected", note } : p.doc,
      face: p.face && declineFace && p.face.status === "pending" ? { ...p.face, status: "rejected", note } : p.face,
    }));
    setDeclining(false);
    toast({ title: "Declined", description: `${sel.name} can send it again.` });
  };

  const removeDoc = async (p: Person, d: Doc): Promise<string | null> => {
    if (d.source === "id") {
      const { data: path, error } = await (supabase as any).rpc("admin_delete_id_document", { p_id: d.id });
      if (error) return errMsg(error);
      if (path) await supabase.storage.from("verification-documents").remove([path as string]);
    } else {
      const { data, error } = await supabase.from("verifications").delete().eq("id", d.id).select("id");
      if (error) return errMsg(error);
      if (!data || data.length === 0) return "Nothing was deleted. You may not have permission.";
      await supabase.storage.from("verification-documents").remove([d.path]);
    }
    load();
    return null;
  };
  const removeFace = async (p: Person, f: Face): Promise<string | null> => {
    const { data: path, error } = await (supabase as any).rpc("admin_delete_identity_check", { p_id: f.id });
    if (error) return errMsg(error);
    if (path) await supabase.storage.from("kyc-videos").remove([path as string]);
    load();
    return null;
  };

  const pending = !!sel && (sel.doc?.status === "pending" || sel.face?.status === "pending");
  const both = !!sel?.doc && !!sel?.face;
  const chip = !sel ? null
    : sel.status !== "pending" ? null
    : both ? { t: "Both checks in", c: "bg-[#F7E7BE] text-brass-deep" }
    : sel.doc ? { t: "Face check not sent yet", c: "bg-paper-2 text-slate" }
    : { t: "ID not sent yet", c: "bg-paper-2 text-slate" };
  const isPdf = !!sel?.doc && /\.pdf$/i.test(sel.doc.path);

  return (
    <AdminPage title="ID checks" sub="Open the document and the face check, then approve or decline.">
      <ReviewTabs value={filter} onChange={(f) => { setFilter(f); setSelId(null); setMobileOpen(false); }} counts={counts} />

      {loading ? (
        <p className="font-body text-sm text-slate">Loading…</p>
      ) : shown.length === 0 ? (
        <div className={`${adminCard} py-14 text-center font-body text-[15px] text-slate`}>{filter === "pending" ? "Nobody is waiting for a check." : "Nothing here yet."}</div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
          {/* People */}
          <div className={`${adminCard} p-2 ${mobileOpen ? "hidden lg:block" : ""}`}>
            {shown.map((p) => {
              const on = sel?.userId === p.userId;
              return (
                <button
                  key={p.userId}
                  type="button"
                  onClick={() => { setSelId(p.userId); setMobileOpen(true); }}
                  className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors ${on ? "bg-[#FFF8E6]" : "hover:bg-paper"}`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass font-body text-[14px] font-extrabold text-ink">{initials(p.name)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-body text-[15px] font-bold text-ink">{p.name}</span>
                    <span className="block truncate font-body text-[12px] text-slate">{p.role === "Traveller" ? "Traveler" : p.role || "User"} · {ago(p.last)}</span>
                  </span>
                  {p.status !== "pending" && <ReviewBadge status={p.status} />}
                </button>
              );
            })}
          </div>

          {/* Selected person */}
          {sel && (
            <div className={`${adminCard} p-5 md:p-6 ${mobileOpen ? "" : "hidden lg:block"}`}>
              <button type="button" onClick={() => setMobileOpen(false)} className="-mt-1 mb-3 inline-flex min-h-11 items-center gap-1.5 font-body text-[14px] font-bold text-ink lg:hidden">
                <ArrowLeft className="h-4 w-4" aria-hidden /> Everyone
              </button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-body text-[20px] font-extrabold text-ink">{sel.name}</p>
                  <p className="font-body text-[13px] text-slate">
                    {[sel.role === "Traveller" ? "Traveler" : sel.role, sel.email, sel.joined ? `signed up ${new Date(sel.joined).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {chip ? <span className={`rounded-full px-3 py-1.5 font-body text-[12px] font-bold ${chip.c}`}>{chip.t}</span> : <ReviewBadge status={sel.status} />}
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-[1.3fr_1fr]">
                {/* ID document */}
                <div className="min-w-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className={adminLabel}>{sel.doc ? sel.doc.docType : "ID document"}</p>
                    {sel.doc && <ReviewBadge status={sel.doc.status} />}
                  </div>
                  <div className="relative flex h-[240px] items-center justify-center overflow-hidden rounded-2xl" style={{ background: "linear-gradient(135deg,#1F5B40,#2E7D57)" }}>
                    {!sel.doc ? (
                      <p className="px-6 text-center font-body text-[14px] text-white/85">No ID sent yet.</p>
                    ) : isDidit(sel.doc.path) ? (
                      <a href="https://business.didit.me/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 font-body text-[14px] font-bold text-white hover:bg-white/25">
                        Open in Didit · {sel.doc.path.slice(6, 14)} <ExternalLink className="h-4 w-4" aria-hidden />
                      </a>
                    ) : sel.doc.fileDeleted ? (
                      <p className="px-6 text-center font-body text-[14px] text-white/85">File deleted 30 days after review.</p>
                    ) : !docUrl ? (
                      <p className="font-body text-[14px] text-white/80">Loading…</p>
                    ) : isPdf ? (
                      <a href={docUrl} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-2 font-body text-[14px] font-bold text-white">
                        <FileText className="h-12 w-12" aria-hidden /> Open the PDF
                      </a>
                    ) : (
                      <a href={docUrl} target="_blank" rel="noopener noreferrer" title="Open full size" className="block h-full w-full">
                        <img src={docUrl} alt={`${sel.name}'s ${sel.doc.docType}`} className="h-full w-full object-contain" />
                      </a>
                    )}
                  </div>
                  {sel.doc && (
                    <div className="mt-2 flex items-center justify-between gap-2 font-body text-[12px] text-slate">
                      <span>Sent {ago(sel.doc.createdAt)}{docUrl && !isPdf ? " · click to open full size" : ""}</span>
                      <AdminDeleteButton
                        title="Delete this ID?"
                        description={`${sel.name}'s ${sel.doc.docType} and its record will be permanently removed. If it was approved, they will need to upload an ID again. This can't be undone.`}
                        onConfirm={() => removeDoc(sel, sel.doc!)}
                      />
                    </div>
                  )}
                </div>

                {/* Face check */}
                <div className="min-w-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className={adminLabel}>Face check</p>
                    {sel.face && <ReviewBadge status={sel.face.status} />}
                  </div>
                  <div className="relative flex h-[240px] items-center justify-center overflow-hidden rounded-2xl bg-[#1A2230]">
                    {!sel.face ? (
                      <p className="px-6 text-center font-body text-[14px] text-white/75">No face check sent yet.</p>
                    ) : isDidit(sel.face.path) ? (
                      <a href="https://business.didit.me/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 font-body text-[14px] font-bold text-white hover:bg-white/25">
                        Open in Didit <ExternalLink className="h-4 w-4" aria-hidden />
                      </a>
                    ) : sel.face.fileDeleted ? (
                      <p className="px-6 text-center font-body text-[14px] text-white/75">Video deleted 30 days after review.</p>
                    ) : faceUrl ? (
                      <FaceVideo src={faceUrl} />
                    ) : (
                      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brass"><Play className="h-6 w-6 fill-ink text-ink" aria-hidden /></span>
                    )}
                  </div>
                  {sel.face && (
                    <div className="mt-2 flex items-center justify-between gap-2 font-body text-[12px] text-slate">
                      <span>
                        {sel.face.challenge === "still" ? <>Asked to <b className="text-ink">look at the camera</b></> : sel.face.challenge === "left-first" || sel.face.challenge === "right-first"
                          ? <>Asked to turn <b className="text-ink">{sel.face.challenge === "left-first" ? "left, then right" : "right, then left"}</b></>
                          : sel.face.challenge ? <>Asked to say <b className="tracking-widest text-ink">{sel.face.challenge.split("").join(" ")}</b></> : `Sent ${ago(sel.face.createdAt)}`}
                      </span>
                      <AdminDeleteButton
                        title="Delete this face check?"
                        description={`${sel.name}'s face check video and its record will be permanently removed. They will need to record again. This can't be undone.`}
                        onConfirm={() => removeFace(sel, sel.face!)}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-full bg-[#E3F0E8] px-3 py-1.5 font-body text-[12px] font-bold text-forest">Name on the ID is {sel.name}?</span>
                {both && <span className="rounded-full bg-paper-2 px-3 py-1.5 font-body text-[12px] font-bold text-ink">Face matches the ID photo?</span>}
                {sel.face && <span className="rounded-full bg-paper-2 px-3 py-1.5 font-body text-[12px] font-bold text-ink">One real, live person?</span>}
              </div>

              {[sel.doc, sel.face].some((x) => x?.status === "rejected" && x?.note) && (
                <p className="mt-4 rounded-xl bg-kente/10 p-3 font-body text-[14px] text-kente">Declined: {sel.doc?.note || sel.face?.note}</p>
              )}

              {pending && !declining && (
                <div className="mt-5 grid gap-3 sm:grid-cols-[2fr_1fr]">
                  <button type="button" onClick={approveAll} disabled={busy} className="flex h-[54px] items-center justify-center gap-2 rounded-2xl bg-brass font-body text-[16px] font-extrabold text-ink shadow-[0_10px_24px_-14px_rgba(212,160,23,.9)] hover:brightness-105 disabled:opacity-60">
                    <Check className="h-5 w-5" aria-hidden /> {busy ? "Saving…" : both ? "Approve both" : sel.doc ? "Approve ID" : "Approve face check"}
                  </button>
                  <button type="button" onClick={() => setDeclining(true)} disabled={busy} className="flex h-[54px] items-center justify-center gap-2 rounded-2xl border-2 border-kente font-body text-[16px] font-bold text-kente hover:bg-kente/5 disabled:opacity-60">
                    <X className="h-5 w-5" aria-hidden /> Decline
                  </button>
                </div>
              )}

              {pending && declining && (
                <div className="mt-5 rounded-2xl border-2 border-kente/40 bg-[#FBE9E4]/50 p-4">
                  <p className="font-body text-[15px] font-bold text-ink">What needs fixing?</p>
                  <div className="mt-2 flex flex-wrap gap-4">
                    {sel.doc?.status === "pending" && (
                      <label className="inline-flex min-h-11 items-center gap-2 font-body text-[14px] text-ink"><input type="checkbox" checked={declineDoc} onChange={(e) => setDeclineDoc(e.target.checked)} className="h-5 w-5 accent-[#A33327]" /> The ID</label>
                    )}
                    {sel.face?.status === "pending" && (
                      <label className="inline-flex min-h-11 items-center gap-2 font-body text-[14px] text-ink"><input type="checkbox" checked={declineFace} onChange={(e) => setDeclineFace(e.target.checked)} className="h-5 w-5 accent-[#A33327]" /> The face check</label>
                    )}
                  </div>
                  <label htmlFor="decline-reason" className={`${adminLabel} mt-2 block`}>Reason (they will see this)</label>
                  <textarea id="decline-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="e.g. The photo is blurry. Retake it in good light." className="mt-1.5 w-full rounded-xl border border-line bg-white p-3 font-body text-[14px] text-ink focus:border-ink focus:outline-none" />
                  <div className="mt-3 flex gap-3">
                    <button type="button" onClick={decline} disabled={busy} className="flex h-12 flex-1 items-center justify-center rounded-xl bg-kente font-body text-[15px] font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Decline"}</button>
                    <button type="button" onClick={() => setDeclining(false)} disabled={busy} className="flex h-12 flex-1 items-center justify-center rounded-xl border border-line bg-white font-body text-[15px] font-bold text-ink">Cancel</button>
                  </div>
                </div>
              )}

              <p className="mt-3 font-body text-[12px] text-slate">Files are deleted automatically 30 days after review, as the Privacy Policy promises.</p>
            </div>
          )}
        </div>
      )}
    </AdminPage>
  );
};

export default AdminVerifications;

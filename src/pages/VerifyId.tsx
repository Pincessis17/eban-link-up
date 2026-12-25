import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Camera, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { useLiveRefresh } from "@/lib/liveRefresh";
import { useVerification } from "@/hooks/useVerification";

const DOCUMENT_TYPES = ["Passport", "National ID"];
type Doc = { id: string; status: string; id_document_type: string; reviewer_note: string | null; created_at: string };

const VerifyId = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docType, setDocType] = useState(DOCUMENT_TYPES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const v = useVerification();
  const faceSent = v.face === "pending" || v.face === "approved";

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("id_documents")
      .select("id, status, id_document_type, reviewer_note, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false });
    setDocs((data as Doc[]) ?? []);
  }, [user]);
  useLiveRefresh(load);
  useEffect(() => { load(); }, [load]);

  const latest = docs[0];
  const blocked = latest && (latest.status === "pending" || latest.status === "approved");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: "File too big", description: "Please use a file under 10MB.", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${user.id}/id-${Date.now()}-${safe}`;
      const up = await supabase.storage.from("verification-documents").upload(path, file);
      if (up.error) throw up.error;
      const { error } = await (supabase as any).rpc("submit_id_document", { p_path: path, p_type: docType });
      if (error) throw error;
      setFile(null);
      // Go straight on to the face check, so nobody has to find it again.
      if (faceSent) {
        toast({ title: "ID sent", description: "Both checks are in. EBAN will review them, usually within a day." });
        navigate("/verify", { replace: true });
      } else {
        toast({ title: "ID sent. Now the face check", description: "Last step: an 8-second video of your face." });
        navigate("/verify-identity", { replace: true });
      }
    } catch (err) {
      toast({ title: "Could not submit", description: errMsg(err), variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) { setPreview(null); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const corner = "absolute h-[34px] w-[34px] border-brass";

  return (
    <div className="min-h-screen bg-ink text-paper">
      <div className="mx-auto max-w-md pb-10">
        <div className="flex items-center justify-between px-5 pb-1.5 pt-3">
          <button type="button" onClick={() => navigate("/verify")} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center"><ArrowLeft className="h-6 w-6" /></button>
          <span className="font-body text-[14px] font-bold">Passport or ID card</span>
          <span className="w-11" />
        </div>

        {blocked ? (
          <div className="px-[22px] pt-10 text-center">
            <p className="font-display text-[26px]">{latest.status === "approved" ? "Your ID is verified" : "Your ID is with EBAN"}</p>
            <p className="mt-2 font-body text-[14px] text-[#A9AFB8]">{latest.status === "approved" ? "Nothing more to do here." : "A person at EBAN reviews it, usually within a day."}</p>
            <Link to={faceSent ? "/verify" : "/verify-identity"} className="mt-8 flex h-[52px] items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink">
              {faceSent ? "See your status" : <>Next: face check <ArrowRight className="h-4 w-4" aria-hidden /></>}
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="px-[22px] pt-[26px] text-center">
            <p className="font-display text-[26px]">{file ? "Check your photo" : "Fit your ID in the frame"}</p>
            <p className="mb-[26px] mt-1.5 font-body text-[14px] text-[#A9AFB8]">{file ? "Can you read every word? Is the whole card in view?" : "Good light, whole card in view, no glare."}</p>
            {latest?.status === "rejected" && !file && (
              <p role="alert" className="mb-4 rounded-xl bg-red-900/40 p-3 text-left font-body text-[14px]">Your last ID wasn't accepted{latest.reviewer_note ? `: ${latest.reviewer_note}` : "."} Take a clearer photo.</p>
            )}
            <div className="relative mx-1.5 h-[220px] overflow-hidden rounded-[18px]" style={{ background: "linear-gradient(135deg,#2A3342,#1A2230)" }}>
              {preview ? (
                <img src={preview} alt="Your ID photo" className="h-full w-full object-contain" />
              ) : file ? (
                <p className="flex h-full items-center justify-center px-10 font-body text-[14px] break-all">{file.name}</p>
              ) : (
                <>
                  <span aria-hidden className="absolute left-10 top-[58px] h-[100px] w-20 rounded-[10px] border-2 border-dashed border-[#5F6672]" />
                  <span aria-hidden className="absolute left-[140px] right-10 top-[70px] grid gap-3">{[0, 1, 2, 3].map((k) => <span key={k} className="h-2.5 rounded-full bg-[#3B4252]" />)}</span>
                </>
              )}
              <span aria-hidden className={`${corner} left-3.5 top-3.5 rounded-tl-lg border-l-4 border-t-4`} />
              <span aria-hidden className={`${corner} right-3.5 top-3.5 rounded-tr-lg border-r-4 border-t-4`} />
              <span aria-hidden className={`${corner} bottom-3.5 left-3.5 rounded-bl-lg border-b-4 border-l-4`} />
              <span aria-hidden className={`${corner} bottom-3.5 right-3.5 rounded-br-lg border-b-4 border-r-4`} />
            </div>

            <div className="mt-[22px] flex justify-center gap-2.5" role="group" aria-label="Document type">
              {["Passport", "National ID"].map((t) => (
                <button key={t} type="button" aria-pressed={docType === t} onClick={() => setDocType(t)}
                  className={`min-h-11 rounded-full px-4 font-body text-[13px] font-bold ${docType === t ? "bg-brass text-ink" : "bg-[#1A2230] text-paper"}`}>{t}</button>
              ))}
            </div>

            {file ? (
              <div className="mt-8 space-y-2.5">
                <button type="submit" disabled={uploading} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brass font-body text-[16px] font-extrabold text-ink disabled:opacity-60">
                  {uploading ? "Sending…" : <>Looks good, send <ArrowRight className="h-4 w-4" aria-hidden /></>}
                </button>
                <label className="flex h-[52px] w-full cursor-pointer items-center justify-center rounded-xl border-[1.5px] border-white/25 font-body text-[15px] font-bold">
                  Retake
                  <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
              </div>
            ) : (
              <>
                <div className="mt-8 grid gap-3 sm:grid-cols-2">
                  <label className="flex h-[56px] cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-brass font-body text-[16px] font-extrabold text-ink shadow-[0_10px_24px_-12px_rgba(212,160,23,.9)] focus-within:ring-2 focus-within:ring-paper hover:brightness-105">
                    <Camera className="h-5 w-5" aria-hidden /> Take a photo
                    <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                  <label className="flex h-[56px] cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-white/25 font-body text-[16px] font-bold text-paper focus-within:ring-2 focus-within:ring-brass hover:border-brass hover:text-brass">
                    <Upload className="h-5 w-5" aria-hidden /> Upload a file
                    <input type="file" accept="image/*,.pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                </div>
                <p className="mt-3 font-body text-[13px] text-[#A9AFB8]">A photo or PDF of your {docType === "Passport" ? "passport photo page" : "ID card"}.</p>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
};

export default VerifyId;

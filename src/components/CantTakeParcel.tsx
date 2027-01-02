import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, PackageX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import { uploadEvidence } from "@/lib/evidence";
import { useAuth } from "@/hooks/useAuth";

const REASONS = [
  { id: "not_as_described", label: "It isn't what was described" },
  { id: "cant_check", label: "I couldn't check what's inside" },
  { id: "not_allowed", label: "It has something I can't carry" },
  { id: "plans_changed", label: "My travel plans changed" },
  { id: "other", label: "Something else" },
] as const;

/**
 * "Can't take this parcel": lets a traveler step back before they collect it.
 * Unpaid: the request goes back on the board. Paid: it's cancelled and EBAN refunds the sender.
 * At the drop-off with no agent (`atDropOff`), when the parcel is the problem: the traveler adds a photo of the problem and gets `tripPay` dollars for the wasted trip.
 */
const PARCEL_PROBLEMS = ["not_as_described", "cant_check", "not_allowed"];

export const CantTakeParcel = ({ requestId, paid, senderName, atDropOff = false, tripPay = 0 }: { requestId: string; paid: boolean; senderName?: string; atDropOff?: boolean; tripPay?: number }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const sent = useRef<File | null>(null);
  useEffect(() => {
    if (!photo) return setPhotoUrl(null);
    const u = URL.createObjectURL(photo);
    setPhotoUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const tripPaid = paid && atDropOff && PARCEL_PROBLEMS.includes(reason);
  const noteNeeded = reason === "other" || tripPaid;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) { toast({ title: "Choose a reason", variant: "destructive" }); return; }
    if (tripPaid && !photo) { toast({ title: "Add a photo of the problem", variant: "destructive" }); return; }
    setBusy(true);
    if (tripPaid && photo && user && sent.current !== photo) {
      try {
        await uploadEvidence(user.id, requestId, "refusal_photo", photo);
        sent.current = photo; // a second try doesn't upload it again
      } catch (err) {
        setBusy(false);
        toast({ title: "The photo didn't upload", description: errMsg(err, "Try again."), variant: "destructive" });
        return;
      }
    }
    const { data, error } = await (supabase as any).rpc("traveler_withdraw", { p_request_id: requestId, p_reason: reason, p_note: note.trim() || null });
    setBusy(false);
    if (error) { toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" }); return; }
    toast({ title: "You've stepped back from this parcel", description: data === "trip_paid" ? `$${tripPay} for your trip is on your Earnings page. EBAN will send it to you.` : `${senderName ?? "The sender"} has been told.` });
    navigate("/traveler/requests");
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-lg border border-destructive/40 text-destructive font-body text-sm font-semibold hover:bg-destructive/5"
      >
        <PackageX className="w-4 h-4" aria-hidden /> Can't take this parcel
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 space-y-3" aria-labelledby="ctp-title">
      <p id="ctp-title" className="font-display text-base font-semibold text-foreground">Can't take this parcel?</p>
      <p className="font-body text-sm text-slate">
        That's okay. Never carry something you're unsure about.{" "}
        {paid
          ? `${senderName ?? "The sender"} will be told, the request will be cancelled, and EBAN will refund them.${atDropOff ? ` If the parcel is the problem, you get $${tripPay} for your trip.` : ""}`
          : `${senderName ?? "The sender"} will be told, and their request goes back on the board for other travelers.`}{" "}
        The sender sees the reason you choose.
      </p>
      <fieldset className="space-y-2">
        <legend className="font-body text-sm font-semibold text-foreground mb-1">Why?</legend>
        {REASONS.map((r) => (
          <label key={r.id} className="flex items-center gap-3 min-h-11 rounded-lg bg-background border border-border px-3 font-body text-sm cursor-pointer">
            <input type="radio" name="ctp-reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="h-5 w-5 accent-[#B07D22]" />
            {r.label}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="ctp-note" className="block font-body text-sm font-semibold text-foreground mb-1">
          {tripPaid ? "What was wrong with it?" : reason === "other" ? "Tell us briefly why" : "Anything to add? (optional)"}
        </label>
        <textarea
          id="ctp-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          required={noteNeeded}
          minLength={noteNeeded ? 3 : undefined}
          placeholder={tripPaid ? "e.g. There were two phones that weren't on the list" : undefined}
          className="w-full bg-background border border-border rounded-lg px-3 py-2 font-body text-sm"
        />
      </div>
      {tripPaid && (
        <div>
          <p className="mb-1 font-body text-sm font-semibold text-foreground">Photo of the problem</p>
          <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Photo of the problem" onChange={(e) => { const f = e.target.files?.[0]; if (f?.type.startsWith("image/")) setPhoto(f); e.target.value = ""; }} />
          <button type="button" onClick={() => input.current?.click()} className={`flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl font-body text-[15px] font-bold text-brass-deep ${photoUrl ? "border border-line" : "min-h-[72px] border-2 border-dashed border-brass bg-white"}`}>
            {photoUrl ? <img src={photoUrl} alt="The problem. Tap to change it" className="h-44 w-full object-cover" /> : <><Camera className="h-5 w-5" aria-hidden /> Add a photo</>}
          </button>
          <p className="mt-1 font-body text-[13px] text-slate">{photoUrl ? "Tap it to change it. " : reason === "cant_check" ? "Show the parcel as it was given to you. " : ""}{senderName ?? "The sender"} and EBAN will see it.</p>
        </div>
      )}
      {tripPaid && <p role="status" className="rounded-lg bg-[#EEF5EF] px-3 py-2.5 font-body text-[15px] font-semibold text-forest">You get ${tripPay} for your trip.</p>}
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="submit" disabled={busy || !reason || (tripPaid && !photo)} className="min-h-11 flex-1 rounded-lg bg-destructive text-white font-body text-sm font-semibold disabled:opacity-50">
          {busy ? "Stepping back..." : "Step back from this parcel"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 flex-1 rounded-lg border border-border font-body text-sm font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
};

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PackageX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";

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
 */
export const CantTakeParcel = ({ requestId, paid, senderName }: { requestId: string; paid: boolean; senderName?: string }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason) { toast({ title: "Choose a reason", variant: "destructive" }); return; }
    setBusy(true);
    const { error } = await (supabase as any).rpc("traveler_withdraw", { p_request_id: requestId, p_reason: reason, p_note: note.trim() || null });
    setBusy(false);
    if (error) { toast({ title: "Couldn't do that", description: errMsg(error), variant: "destructive" }); return; }
    toast({ title: "You've stepped back from this parcel", description: `${senderName ?? "The sender"} has been told.` });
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
          ? `${senderName ?? "The sender"} will be told, the request will be cancelled, and EBAN will refund their payment.`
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
          {reason === "other" ? "Tell us briefly why" : "Anything to add? (optional)"}
        </label>
        <textarea
          id="ctp-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          required={reason === "other"}
          className="w-full bg-background border border-border rounded-lg px-3 py-2 font-body text-sm"
        />
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="submit" disabled={busy || !reason} className="min-h-11 flex-1 rounded-lg bg-destructive text-white font-body text-sm font-semibold disabled:opacity-50">
          {busy ? "Stepping back..." : "Step back from this parcel"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 flex-1 rounded-lg border border-border font-body text-sm font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
};

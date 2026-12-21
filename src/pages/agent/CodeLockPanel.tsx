import { useState } from "react";
import { Lock, RotateCcw, IdCard } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { agentInput, agentBtnGold, agentBtnLine } from "./AgentShell";

/**
 * The recipient's collection code locks after 5 wrong tries. An EBAN admin can send the sender a new
 * code, or hand the parcel over after checking the recipient's ID. Other agents are told to ask an admin.
 */
export const CodeLockPanel = ({
  requestId,
  locked,
  isAdmin,
  onDone,
}: {
  requestId: string;
  locked: boolean;
  isAdmin: boolean;
  onDone: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"reset" | "id" | null>(null);
  const [idForm, setIdForm] = useState(false);
  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [note, setNote] = useState("");

  if (!locked && !isAdmin) return null;

  const idReady = name.trim().length >= 3 && /^\d{4}$/.test(last4);

  const reset = async () => {
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("admin_reset_collection_code", { p_request: requestId });
    setBusy(false);
    setConfirm(null);
    if (error) {
      toast({ title: "Couldn't reset the code", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: `New code sent to ${typeof data === "string" ? data : "the sender"}` });
    onDone();
  };

  const handOver = async () => {
    setBusy(true);
    const { error } = await (supabase as any).rpc("admin_handover_with_id", {
      p_request: requestId,
      p_name: name.trim(),
      p_id_last4: last4,
      p_note: note.trim() || null,
    });
    setBusy(false);
    setConfirm(null);
    if (error) {
      toast({ title: "Couldn't hand it over", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: "Collected. ID check saved." });
    setIdForm(false);
    onDone();
  };

  return (
    <section
      aria-label={locked ? "Code locked" : "Code problems"}
      className={`rounded-3xl p-4 space-y-3 border-2 ${locked ? "border-[#F28B82] bg-[#B3261E]/20" : "border-line bg-white shadow-[0_8px_24px_rgba(16,40,48,0.06)]"}`}
    >
      <div className="flex items-start gap-3">
        <Lock className={`w-6 h-6 shrink-0 mt-0.5 ${locked ? "text-[#F28B82]" : "text-brass-deep"}`} aria-hidden />
        <div className="min-w-0">
          <p className="font-display text-2xl leading-tight">{locked ? "Code locked" : "Code not working?"}</p>
          <p className="font-body text-[15px] text-[#E6DFD2] mt-1">
            {locked ? "5 wrong tries. Don't hand it over." : "Admins can send a new code or check ID."}
          </p>
        </div>
      </div>

      {!isAdmin ? (
        <p className="font-body text-[15px] font-bold text-ink">Ask an EBAN admin to unlock it.</p>
      ) : idForm ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (idReady) setConfirm("id");
          }}
        >
          <div>
            <label htmlFor="id-name" className="block font-body text-[13px] font-bold tracking-[.08em] text-slate mb-1">RECIPIENT'S FULL NAME</label>
            <input id="id-name" autoComplete="off" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={agentInput} placeholder="As on the ID" />
          </div>
          <div>
            <label htmlFor="id-last4" className="block font-body text-[13px] font-bold tracking-[.08em] text-slate mb-1">LAST 4 DIGITS OF ID</label>
            <input
              id="id-last4"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={last4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
              className={`${agentInput} text-2xl tracking-[.3em] font-display`}
              placeholder="····"
            />
            <p className="font-body text-[13px] text-slate mt-1">Only the last 4. Never the full number.</p>
          </div>
          <div>
            <label htmlFor="id-note" className="block font-body text-[13px] font-bold tracking-[.08em] text-slate mb-1">NOTE (OPTIONAL)</label>
            <input id="id-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={agentInput} placeholder="e.g. Ghana card, matched photo" />
          </div>
          <button type="submit" disabled={busy || !idReady} className={agentBtnGold}>Hand over with ID check</button>
          <button type="button" disabled={busy} onClick={() => setIdForm(false)} className={agentBtnLine}>Cancel</button>
        </form>
      ) : (
        <div className="space-y-2">
          <button type="button" disabled={busy} onClick={() => setConfirm("reset")} className={`${locked ? agentBtnGold : agentBtnLine} inline-flex items-center justify-center gap-2`}>
            <RotateCcw className="w-5 h-5" aria-hidden /> Reset the code
          </button>
          <button type="button" disabled={busy} onClick={() => setIdForm(true)} className={`${agentBtnLine} inline-flex items-center justify-center gap-2`}>
            <IdCard className="w-5 h-5" aria-hidden /> Hand over with ID check
          </button>
        </div>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl">
              {confirm === "reset" ? "Send a new code?" : "Hand it over?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="font-body text-[15px]">
              {confirm === "reset"
                ? "The old code stops working. The sender gets a new 4-digit code to pass on."
                : `Give the parcel to ${name.trim() || "the recipient"} (ID ending ${last4}). This completes the delivery.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={busy} className="min-h-11">Not now</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className="min-h-11"
              onClick={(e) => {
                e.preventDefault();
                if (confirm === "reset") reset();
                else handOver();
              }}
            >
              {busy ? "Saving…" : confirm === "reset" ? "Send new code" : "Hand it over"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};

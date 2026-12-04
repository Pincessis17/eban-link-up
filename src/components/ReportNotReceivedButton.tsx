import { useState } from "react";
import { PackageX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/marketplace";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/** Sender says the traveler marked it delivered but the item never arrived. Freezes the payment in escrow. */
export const ReportNotReceivedButton = ({ requestId, onDone }: { requestId: string; onDone: () => void }) => {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("report_not_received", { p_request_id: requestId, p_details: details.trim() || undefined });
    setBusy(false);
    if (error) {
      toast({ title: "Couldn't send the report", description: errMsg(error), variant: "destructive" });
      return;
    }
    toast({ title: "Report sent", description: "Eban keeps holding your payment while we look into it." });
    setOpen(false);
    setDetails("");
    onDone();
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 border border-destructive/40 text-destructive font-body font-bold text-xs uppercase tracking-wider px-6 rounded-xl hover:bg-destructive/10 transition-all whitespace-nowrap"
        >
          <PackageX className="w-4 h-4" aria-hidden /> It hasn't arrived
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>You haven't received the item?</AlertDialogTitle>
          <AlertDialogDescription>
            Eban keeps holding your payment and the traveller is not paid for now. The Eban team reviews what happened and then either refunds you or pays the traveller.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label htmlFor="nr-details" className="font-body text-sm font-semibold text-foreground -mb-2">What happened? (optional)</label>
        <textarea
          id="nr-details"
          rows={4}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="e.g. My mother was home all day and no one came. The traveller isn't answering."
          className="w-full bg-background border border-border rounded-xl px-4 py-3 font-body text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
        />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="min-h-11">Go back</AlertDialogCancel>
          <button
            onClick={submit}
            disabled={busy}
            className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90 rounded-md px-4 text-sm font-medium disabled:opacity-50"
          >
            {busy ? "Sending..." : "Report not received"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

import { Phone } from "lucide-react";
import { useCalls } from "@/components/CallProvider";
import { CALL_OPEN_STATUSES } from "@/components/RequestMessages";

/** "Call Kofi": a free voice call inside EBAN. Shown once the payment is held. */
export const CallButton = ({ requestId, status, name }: { requestId: string; status: string; name?: string }) => {
  const { startCall, busy } = useCalls();
  if (!CALL_OPEN_STATUSES.includes(status)) return null;
  return (
    <button
      type="button"
      onClick={() => startCall(requestId, name ?? "them")}
      disabled={busy}
      className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-ink text-gold-light font-body text-sm font-semibold hover:opacity-90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Phone className="w-4 h-4" aria-hidden /> Call {name ?? ""}
    </button>
  );
};

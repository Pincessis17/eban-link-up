import { Phone } from "lucide-react";
import { useCalls } from "@/components/CallProvider";
import type { Meetings } from "@/lib/meetings";

/** "Call Kofi": a free voice call inside EBAN. Works on the days they agreed to meet; greyed out, with the reason, on other days. */
export const CallButton = ({ requestId, meetings, name }: { requestId: string; meetings: Meetings; name?: string }) => {
  const { startCall, busy } = useCalls();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={() => startCall(requestId, name ?? "them")}
        disabled={busy || !meetings.callsOpen}
        className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-forest text-white font-body text-sm font-semibold hover:opacity-90 disabled:bg-[#ECE7DB] disabled:text-[#5B6472] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Phone className="w-4 h-4" aria-hidden /> Call {name ?? ""}
      </button>
      {!meetings.callsOpen && <span className="font-body text-[13px] text-slate">{meetings.callHint}</span>}
    </span>
  );
};

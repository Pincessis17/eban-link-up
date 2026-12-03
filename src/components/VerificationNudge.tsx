import { Link } from "react-router-dom";
import { ShieldCheck, ScanFace, Check, Clock, X } from "lucide-react";
import { useVerification, type CheckStatus } from "@/hooks/useVerification";

const badge = (s: CheckStatus) =>
  s === "approved" ? { t: "Verified", c: "bg-forest/10 text-forest", I: Check }
  : s === "pending" ? { t: "In review", c: "bg-brass/15 text-brass-deep", I: Clock }
  : s === "rejected" ? { t: "Try again", c: "bg-kente/10 text-kente", I: X }
  : { t: "Not started", c: "bg-paper-2 text-slate", I: null };

/**
 * Shows where the person is with their ID and face check, with a button for the next one to do.
 * Hidden once both are verified. `why` finishes the sentence "Get verified …".
 */
export const VerificationNudge = ({ why, compact = false }: { why: string; compact?: boolean }) => {
  const v = useVerification();
  if (!v.loaded || v.verified) return null;
  const rows = [
    { key: "id", label: "ID document", s: v.id, to: "/verify-id", Icon: ShieldCheck },
    { key: "face", label: "Face check", s: v.face, to: "/verify-identity", Icon: ScanFace },
  ];
  const next = rows.find((r) => r.s === "none" || r.s === "rejected");
  const allIn = !next;
  return (
    <section
      aria-label="Verification"
      className={`rounded-2xl border ${allIn ? "border-line bg-paper-2" : "border-brass/40 bg-brass/10"} ${compact ? "p-4" : "p-5 md:p-6"} mb-6`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1 min-w-0">
          <p className="font-display text-lg text-ink">{allIn ? "Your checks are with our team" : "Get verified"}</p>
          <p className="font-body text-sm text-slate mt-0.5">
            {allIn ? "You'll get a notification when they're done." : `Get verified ${why}. It takes about 2 minutes.`}
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {rows.map((r) => {
              const b = badge(r.s);
              return (
                <li key={r.key} className="flex items-center gap-2 rounded-full bg-paper border border-line pl-2 pr-1 py-1">
                  <r.Icon className="w-4 h-4 text-brass-deep" aria-hidden />
                  <span className="font-body text-[13px] font-semibold text-ink">{r.label}</span>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${b.c}`}>
                    {b.I && <b.I className="w-3 h-3" aria-hidden />}{b.t}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        {next && (
          <Link
            to={next.to}
            className="inline-flex h-11 items-center justify-center rounded-xl bg-ink px-5 font-body text-sm font-semibold text-paper hover:bg-ink-2 shrink-0"
          >
            {next.s === "rejected" ? `Redo ${next.label.toLowerCase()}` : next.key === "id" ? "Upload your ID" : "Record face check"}
          </Link>
        )}
      </div>
    </section>
  );
};

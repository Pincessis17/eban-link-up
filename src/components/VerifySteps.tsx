import { Check } from "lucide-react";
import type { CheckStatus } from "@/hooks/useVerification";

/** "Step 1 of 2 / Step 2 of 2" bar shared by the ID upload and face check pages. */
export function VerifySteps({ current, id, face }: { current: 1 | 2; id: CheckStatus; face: CheckStatus }) {
  const sent = (s: CheckStatus) => s === "pending" || s === "approved";
  const steps = [
    { n: 1, label: "Passport or ID", done: sent(id) },
    { n: 2, label: "Face check", done: sent(face) },
  ];
  return (
    <nav aria-label={`Step ${current} of 2`} className="mb-6">
      <p className="font-body text-xs font-semibold uppercase tracking-wider text-slate mb-2">Step {current} of 2</p>
      <ol className="grid grid-cols-2 gap-2">
        {steps.map((s) => {
          const active = s.n === current;
          return (
            <li
              key={s.n}
              aria-current={active ? "step" : undefined}
              className={`flex items-center gap-2 rounded-xl border px-3 h-11 font-body text-sm ${active ? "border-ink bg-ink text-paper font-semibold" : s.done ? "border-forest/30 bg-forest/10 text-ink" : "border-line bg-paper-2 text-slate"}`}
            >
              <span className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${active ? "bg-paper text-ink" : s.done ? "bg-forest text-paper" : "bg-line text-slate"}`}>
                {s.done && !active ? <Check className="w-3.5 h-3.5" aria-hidden /> : s.n}
              </span>
              <span className="truncate">{s.label}</span>
              {s.done && !active && <span className="sr-only">(sent)</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

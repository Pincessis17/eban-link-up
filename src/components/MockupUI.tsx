// Small pieces shared by the screens built from the mockups.
import { Check, Lock } from "lucide-react";

export const card = "rounded-2xl border border-line bg-white shadow-[0_1px_0_#E4DCCB,0_12px_28px_-18px_rgba(12,17,25,.35)]";
export const smallCaps = "font-body text-[12px] font-extrabold tracking-[0.12em] uppercase text-slate";
export const eyebrow = "font-body text-[11px] font-extrabold uppercase tracking-[0.16em] text-brass-deep";
export const KENTE_BG = "repeating-linear-gradient(90deg,#A33327 0 18px,#D9A62A 18px 30px,#1F5B40 30px 44px,#0C1119 44px 50px)";
export const KenteBar = () => <div aria-hidden className="h-1.5" style={{ background: KENTE_BG }} />;
export const code3 = (city: string) => ({ Accra: "ACC", "Port Louis": "MRU", London: "LON" } as Record<string, string>)[city] ?? city.slice(0, 3).toUpperCase();
export const shortDay = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "");
export const usd0 = (n: number | null | undefined) => (n == null ? "—" : `$${Number(n) % 1 === 0 ? Number(n).toLocaleString("en-US") : Number(n).toFixed(2)}`);

export const GreenNote = ({ title, sub }: { title: string; sub: string }) => (
  <div className="flex items-center gap-4 rounded-2xl bg-[#E5F0E8] p-4">
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-forest text-paper"><Check className="h-5 w-5" aria-hidden /></span>
    <div><p className="font-body text-[16px] font-bold text-ink">{title}</p><p className="font-body text-[14px] text-slate">{sub}</p></div>
  </div>
);

/** "Your steps" list: done steps ticked, the current one gold with "YOU'RE HERE", later ones locked. */
export const StepsList = ({ steps, current }: { steps: { title: string; sub: string }[]; current: number }) => (
  <section className="mt-8">
    <p className={smallCaps}>Your steps</p>
    <ol className="mt-3">
      {steps.map((st, i) => {
        const done = i < current, here = i === current;
        return (
          <li key={st.title} className="relative flex gap-3 pb-5 last:pb-0" aria-current={here ? "step" : undefined}>
            {i < steps.length - 1 && <span className={`absolute left-[15px] top-8 h-[calc(100%-28px)] w-0.5 ${done ? "bg-forest" : "bg-line"}`} aria-hidden />}
            <span className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-body text-[13px] font-bold ${done ? "bg-forest text-paper" : here ? "bg-brass text-ink ring-4 ring-brass/25" : "bg-paper-2 text-slate"}`}>
              {done ? <Check className="h-4 w-4" aria-hidden /> : here ? i + 1 : <Lock className="h-3.5 w-3.5" aria-hidden />}
            </span>
            <span className={done || here ? "" : "opacity-60"}>
              <span className="flex flex-wrap items-center gap-2 font-body text-[16px] font-bold text-ink">{st.title}{here && <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] text-brass">YOU'RE HERE</span>}</span>
              <span className="font-body text-[13px] text-slate">{st.sub}</span>
            </span>
          </li>
        );
      })}
    </ol>
  </section>
);

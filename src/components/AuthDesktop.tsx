// Sign-up and log-in on a computer: the form on the left, a photo panel on the right
// (as in the reference the founder chose). Phones keep the mockup layout untouched.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import safePhoto from "@/assets/landing-safe.jpg";
import heroArt from "@/assets/landing-hero.jpg";
import studentsPhoto from "@/assets/hero-students.jpg";
import { KENTE_STYLE } from "@/components/AuthParts";
import { EbanWordmark } from "@/components/Brand";

const SLIDES = [
  { img: safePhoto, pos: "60% 20%", text: "Connecting people across borders, one parcel at a time.", sub: "Accra ⇄ Mauritius" },
  { img: heroArt, pos: "50% 40%", text: "Send it with someone already flying, from Accra to Mauritius.", sub: "Fixed prices, all in" },
  { img: studentsPhoto, pos: "50% 30%", text: "Travelers with spare kilos earn on a flight they're already taking.", sub: "Paid to your bank" },
] as const;

/** Right-hand photo panel with EBAN's promises. Changes every 6 seconds, or with the arrows. */
export const AuthSidePanel = () => {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setI((x) => (x + 1) % SLIDES.length), 6000);
    return () => window.clearInterval(t);
  }, []);
  const s = SLIDES[i];
  return (
    <aside className="relative hidden min-h-[540px] overflow-hidden rounded-[22px] bg-ink lg:block" aria-label="Why EBAN">
      {SLIDES.map((x, k) => (
        <img key={x.sub} src={x.img} alt="" className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${k === i ? "opacity-100" : "opacity-0"}`} style={{ objectPosition: x.pos }} />
      ))}
      <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(12,17,25,0) 35%,rgba(12,17,25,.55) 62%,rgba(12,17,25,.9) 100%)" }} />
      <div className="absolute inset-x-0 bottom-0 p-6 text-paper">
        <div className="flex flex-wrap gap-2">
          {["ID-checked travelers", "Sealed by EBAN", "Money held till it lands"].map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-3 py-1.5 font-body text-[12px] font-semibold backdrop-blur">
              <Check className="h-3.5 w-3.5 text-brass" aria-hidden /> {c}
            </span>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-white/20 bg-white/10 p-5 backdrop-blur-md" aria-live="polite">
          <p className="font-display text-[24px] leading-[1.2] xl:text-[26px]">{s.text}</p>
          <div className="mt-4 flex items-end justify-between gap-4">
            <p className="font-body text-[13px] font-bold uppercase tracking-[0.14em] text-brass">{s.sub}</p>
            <div className="flex gap-2">
              <button type="button" aria-label="Previous" onClick={() => setI((x) => (x + SLIDES.length - 1) % SLIDES.length)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/40 text-paper hover:bg-white/10"><ArrowLeft className="h-4 w-4" /></button>
              <button type="button" aria-label="Next" onClick={() => setI((x) => (x + 1) % SLIDES.length)} className="flex h-11 w-11 items-center justify-center rounded-xl bg-paper text-ink"><ArrowRight className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};

/** Desktop heading for the left side: logo, title and one line under it. */
export const AuthDesktopHead = ({ title, sub }: { title: string; sub: string }) => (
  <div className="hidden lg:block">
    <Link to="/?view=site" aria-label="EBAN homepage"><EbanWordmark className="h-10" /></Link>
    <h1 className="mt-6 font-display text-[36px] leading-[1.05] text-ink xl:text-[40px]">{title}</h1>
    <p className="mt-2 max-w-[400px] font-body text-[15px] text-slate">{sub}</p>
  </div>
);

/** Page shell. Phone: as before. Computer: warm background, one white card with the form and the photo panel. */
export const AuthShell = ({ children, bg = "bg-[#FFFDF8]" }: { children: ReactNode; bg?: string }) => (
  <div className={`min-h-screen ${bg} lg:flex lg:items-center lg:justify-center lg:px-8 lg:py-6`} style={undefined}>
    <div aria-hidden className="fixed inset-x-0 top-0 hidden h-1.5 lg:block" style={KENTE_STYLE} />
    <div aria-hidden className="fixed inset-0 -z-0 hidden lg:block" style={{ background: "radial-gradient(1200px 600px at 20% 0%,#FDEAC5 0%,transparent 60%),radial-gradient(900px 600px at 100% 100%,#F6D9A6 0%,transparent 60%),#FBF3E4" }} />
    <div className="relative mx-auto max-w-md lg:grid lg:w-full lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-6 lg:rounded-[28px] lg:bg-[#FFFDF8] lg:p-4 lg:shadow-[0_30px_80px_-30px_rgba(120,72,10,.45)]">
      {children}
      <AuthSidePanel />
    </div>
  </div>
);
